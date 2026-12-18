import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:flutter_spinkit/flutter_spinkit.dart';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';

import 'package:shared_preferences/shared_preferences.dart';

import 'config.dart';
import 'services/auth_service.dart';
import 'services/api_service.dart';
import 'services/file_service.dart';
import 'services/update_service.dart';
import 'services/notification_service.dart';
import 'services/theme_service.dart';
import 'services/security_service.dart';
import 'services/share_receiver_service.dart';
import 'services/transfer_service.dart';
import 'services/fcm_service.dart';
import 'package:permission_handler/permission_handler.dart';
import 'widgets/app_lock_screen.dart';
import 'widgets/share_upload_dialog.dart';
import 'widgets/startup_splash_screen.dart';
import 'screens/login_screen.dart';
import 'screens/pending_screen.dart';
import 'screens/dashboard_screen.dart';
import 'screens/admin_screen.dart';
import 'screens/maintenance_screen.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // 1. Initialize Firebase first (reads automatically from google-services.json)
  try {
    if (Firebase.apps.isEmpty) {
      await Firebase.initializeApp();
    }
    await FcmService().init();
  } catch (e) {
    debugPrint('[main] Firebase initialization error: $e');
  }

  // 2. Initialize Supabase Client
  await Supabase.initialize(
    url: AppConfig.supabaseUrl,
    anonKey: AppConfig.supabaseAnonKey,
    authOptions: const FlutterAuthClientOptions(
      authFlowType: AuthFlowType.pkce,
      autoRefreshToken: true,
    ),
  );

  // 3. Pre-load SharedPreferences synchronously before first frame
  final prefs = await SharedPreferences.getInstance();

  // Sync token if user already authenticated
  try {
    final uid = Supabase.instance.client.auth.currentUser?.id;
    if (uid != null) {
      unawaited(FcmService().syncUserToken(uid));
    }
  } catch (e) {
    debugPrint('[main] Post-init FCM sync error: $e');
  }

  runApp(MyApp(prefs: prefs));
}

class MyApp extends StatelessWidget {
  final SharedPreferences prefs;
  const MyApp({Key? key, required this.prefs}) : super(key: key);

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider<ThemeService>(
          create: (_) => ThemeService(),
        ),
        ChangeNotifierProvider<SecurityService>(
          create: (_) => SecurityService(prefs),
        ),
        ChangeNotifierProvider<ShareReceiverService>(
          create: (_) => ShareReceiverService(),
        ),
        ChangeNotifierProvider<AuthService>(
          create: (_) => AuthService(prefs),
        ),
        ProxyProvider<AuthService, ApiService>(
          update: (_, auth, __) => ApiService(auth),
        ),
        ChangeNotifierProxyProvider2<AuthService, ApiService, FileService>(
          create: (context) => FileService(
            Provider.of<AuthService>(context, listen: false),
            Provider.of<ApiService>(context, listen: false),
          ),
          update: (_, auth, api, fileService) {
            if (fileService == null) {
              return FileService(auth, api);
            }
            fileService.update(auth, api);
            return fileService;
          },
        ),
        ChangeNotifierProxyProvider<AuthService, NotificationService>(
          create: (context) => NotificationService(
            Provider.of<AuthService>(context, listen: false),
          ),
          update: (_, auth, notifService) {
            if (notifService == null) {
              return NotificationService(auth);
            }
            notifService.update(auth);
            return notifService;
          },
        ),
        ChangeNotifierProvider<UpdateService>(
          create: (_) => UpdateService()..initialize(),
        ),
        ChangeNotifierProxyProvider3<AuthService, ApiService, FileService, TransferService>(
          create: (context) => TransferService(
            Provider.of<AuthService>(context, listen: false),
            Provider.of<ApiService>(context, listen: false),
            Provider.of<FileService>(context, listen: false),
          ),
          update: (_, auth, api, fileService, transferService) {
            if (transferService == null) {
              return TransferService(auth, api, fileService);
            }
            transferService.update(auth, api, fileService);
            return transferService;
          },
        ),
      ],
      child: Consumer<ThemeService>(
        builder: (context, themeService, _) {
          return MaterialApp(
            title: 'Neo Files',
            navigatorKey: UpdateService.navigatorKey,
            debugShowCheckedModeBanner: false,
            themeMode: themeService.themeMode,
            theme: AppTheme.lightTheme,
            darkTheme: AppTheme.darkTheme,
            home: const HomeRouteResolver(),
          );
        },
      ),
    );
  }
}

class HomeRouteResolver extends StatefulWidget {
  const HomeRouteResolver({Key? key}) : super(key: key);

  @override
  State<HomeRouteResolver> createState() => _HomeRouteResolverState();
}

class _HomeRouteResolverState extends State<HomeRouteResolver> {
  AuthService? _authService;
  bool? _lastIsAdmin;
  bool? _lastIsPaused;
  bool? _lastIsUnderMaintenance;
  String? _lastUserId;
  bool _checkedInitialShare = false;
  bool _startupGateReady = false;
  bool _permissionsHandled = false;
  List<Permission> _missingPermissions = [];

  @override
  void initState() {
    super.initState();
    _runStartupChecks();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _initShareListener();
    });
  }

  Future<void> _runStartupChecks() async {
    final results = await Future.wait([
      Future.delayed(const Duration(milliseconds: 550)),
      AppPermissionHelper.getMissingPermissions(),
    ]);
    if (!mounted) return;
    final missing = results[1] as List<Permission>;
    setState(() {
      _missingPermissions = missing;
      _permissionsHandled = missing.isEmpty;
      _startupGateReady = true;
    });
  }

  void _initShareListener() {
    final shareReceiver = Provider.of<ShareReceiverService>(context, listen: false);
    
    // Listen for ongoing share intents
    shareReceiver.onSharedFilesReceived.listen((files) {
      if (files.isNotEmpty && mounted) {
        _checkAndShowShareDialog(files);
      }
    });

    // Check cold-start share intent once
    if (!_checkedInitialShare) {
      _checkedInitialShare = true;
      shareReceiver.checkInitialSharedFiles().then((files) {
        if (files.isNotEmpty && mounted) {
          _checkAndShowShareDialog(files);
        }
      });
    }
  }

  void _checkAndShowShareDialog(List<IncomingSharedFile> files) {
    final auth = Provider.of<AuthService>(context, listen: false);
    final security = Provider.of<SecurityService>(context, listen: false);

    if (auth.currentUser != null && !security.isLocked && !auth.isPaused && !auth.isUnderMaintenance) {
      ShareUploadDialog.show(context: context, files: files);
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final auth = Provider.of<AuthService>(context);
    if (_authService != auth) {
      _authService?.removeListener(_onAuthChanged);
      _authService = auth;
      _authService?.addListener(_onAuthChanged);
      _lastIsAdmin = auth.isAdmin;
      _lastIsPaused = auth.isPaused;
      _lastIsUnderMaintenance = auth.isUnderMaintenance;
      _lastUserId = auth.currentUser?.id;
    }
  }

  @override
  void dispose() {
    _authService?.removeListener(_onAuthChanged);
    super.dispose();
  }

  void _onAuthChanged() {
    if (!mounted || _authService == null) return;

    final newIsAdmin = _authService!.isAdmin;
    final newIsPaused = _authService!.isPaused;
    final newIsUnderMaintenance = _authService!.isUnderMaintenance;
    final newUserId = _authService!.currentUser?.id;

    final maintenanceChanged = newIsUnderMaintenance != _lastIsUnderMaintenance;
    final shouldPop = (newIsAdmin != _lastIsAdmin) ||
        (newIsPaused != _lastIsPaused) ||
        (newUserId != _lastUserId) ||
        (maintenanceChanged && !newIsAdmin);

    if (newIsAdmin != _lastIsAdmin ||
        newIsPaused != _lastIsPaused ||
        newIsUnderMaintenance != _lastIsUnderMaintenance ||
        newUserId != _lastUserId) {
      _lastIsAdmin = newIsAdmin;
      _lastIsPaused = newIsPaused;
      _lastIsUnderMaintenance = newIsUnderMaintenance;
      _lastUserId = newUserId;

      if (shouldPop) {
        final navigator = Navigator.of(context);
        if (navigator.canPop()) {
          navigator.popUntil((route) => route.isFirst);
        }
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthService>(context);
    final security = Provider.of<SecurityService>(context);

    final Widget screen;
    if (!_startupGateReady || (auth.isLoading && auth.currentUser == null)) {
      screen = StartupSplashScreen(
        key: const ValueKey('splash'),
        statusText: auth.isLoading
            ? 'Checking your session...'
            : 'Preparing workspace...',
      );
    } else if (security.isLocked && auth.currentUser != null) {
      screen = const AppLockScreen(key: ValueKey('locked'));
    } else if (!_permissionsHandled && _missingPermissions.isNotEmpty) {
      screen = PermissionsPromptScreen(
        key: const ValueKey('permissions'),
        missingPermissions: _missingPermissions,
        onComplete: () {
          if (mounted) setState(() => _permissionsHandled = true);
        },
      );
    } else if (auth.currentUser == null) {
      screen = const LoginScreen(key: ValueKey('login'));
    } else if (auth.isAdmin) {
      screen = const AdminScreen(key: ValueKey('admin'));
    } else if (auth.isUnderMaintenance) {
      screen = const MaintenanceScreen(key: ValueKey('maintenance'));
    } else if (auth.isPaused) {
      screen = const PendingScreen(key: ValueKey('pending'));
    } else {
      screen = const DashboardScreen(key: ValueKey('dashboard'));
    }

    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 360),
      switchInCurve: Curves.easeOutCubic,
      switchOutCurve: Curves.easeInCubic,
      child: screen,
    );
  }
}

class _AuthSkeletonScreen extends StatefulWidget {
  const _AuthSkeletonScreen();

  @override
  State<_AuthSkeletonScreen> createState() => _AuthSkeletonScreenState();
}

class _AuthSkeletonScreenState extends State<_AuthSkeletonScreen>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1300),
    )..repeat();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Widget _box({
    double? width,
    required double height,
    double radius = 12,
    required Color baseColor,
    required Color highlightColor,
    required double slide,
  }) {
    return Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(radius),
        gradient: LinearGradient(
          begin: Alignment(-1.0 + slide * 2.0, 0),
          end: Alignment(0.0 + slide * 2.0, 0),
          colors: [baseColor, highlightColor, baseColor],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isLight = Theme.of(context).brightness == Brightness.light;
    final bgColor = isLight ? const Color(0xFFF8FAFC) : const Color(0xFF030712);
    final baseColor = isLight ? const Color(0xFFE2E8F0) : const Color(0xFF1E293B);
    final highlightColor = isLight ? const Color(0xFFF1F5F9) : const Color(0xFF334155);
    final cardColor = isLight ? Colors.white : const Color(0xFF0B1329);

    return Scaffold(
      backgroundColor: bgColor,
      body: SafeArea(
        child: AnimatedBuilder(
          animation: _controller,
          builder: (context, _) {
            final slide = (_controller.value * 2.0) - 0.5;
            return Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      _box(width: 130, height: 26, radius: 8, baseColor: baseColor, highlightColor: highlightColor, slide: slide),
                      Row(
                        children: [
                          _box(width: 34, height: 34, radius: 10, baseColor: baseColor, highlightColor: highlightColor, slide: slide),
                          const SizedBox(width: 10),
                          _box(width: 34, height: 34, radius: 10, baseColor: baseColor, highlightColor: highlightColor, slide: slide),
                        ],
                      ),
                    ],
                  ),
                  const SizedBox(height: 18),
                  _box(height: 46, radius: 12, baseColor: baseColor, highlightColor: highlightColor, slide: slide),
                  const SizedBox(height: 14),
                  Row(
                    children: [
                      _box(width: 64, height: 30, radius: 20, baseColor: baseColor, highlightColor: highlightColor, slide: slide),
                      const SizedBox(width: 8),
                      _box(width: 82, height: 30, radius: 20, baseColor: baseColor, highlightColor: highlightColor, slide: slide),
                      const SizedBox(width: 8),
                      _box(width: 70, height: 30, radius: 20, baseColor: baseColor, highlightColor: highlightColor, slide: slide),
                    ],
                  ),
                  const SizedBox(height: 20),
                  Expanded(
                    child: ListView.separated(
                      physics: const NeverScrollableScrollPhysics(),
                      itemCount: 6,
                      separatorBuilder: (_, __) => const SizedBox(height: 12),
                      itemBuilder: (_, __) => Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: cardColor,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: baseColor.withOpacity(0.5)),
                        ),
                        child: Row(
                          children: [
                            _box(width: 44, height: 44, radius: 12, baseColor: baseColor, highlightColor: highlightColor, slide: slide),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  _box(width: 170, height: 14, radius: 6, baseColor: baseColor, highlightColor: highlightColor, slide: slide),
                                  const SizedBox(height: 8),
                                  _box(width: 95, height: 10, radius: 5, baseColor: baseColor, highlightColor: highlightColor, slide: slide),
                                ],
                              ),
                            ),
                            _box(width: 24, height: 24, radius: 8, baseColor: baseColor, highlightColor: highlightColor, slide: slide),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}

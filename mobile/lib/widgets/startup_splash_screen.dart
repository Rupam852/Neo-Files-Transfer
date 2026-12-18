import 'dart:io';
import 'package:device_info_plus/device_info_plus.dart';
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:permission_handler/permission_handler.dart';
import 'neo_logo.dart';

/// Branded loading screen shown smoothly during startup auth & permission checks.
class StartupSplashScreen extends StatefulWidget {
  final String statusText;

  const StartupSplashScreen({
    super.key,
    this.statusText = 'Checking your workspace...',
  });

  @override
  State<StartupSplashScreen> createState() => _StartupSplashScreenState();
}

class _StartupSplashScreenState extends State<StartupSplashScreen>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 2200),
    )..repeat(reverse: true);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isLight = Theme.of(context).brightness == Brightness.light;
    final bgColor = isLight ? const Color(0xFFF8FAFC) : const Color(0xFF030712);
    final titleColor = isLight ? const Color(0xFF0F172A) : Colors.white;
    final subtitleColor =
        isLight ? const Color(0xFF64748B) : const Color(0xFF94A3B8);

    return Scaffold(
      backgroundColor: bgColor,
      body: SafeArea(
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              AnimatedBuilder(
                animation: _controller,
                builder: (context, child) {
                  final t = Curves.easeInOut.transform(_controller.value);
                  return Transform.translate(
                    offset: Offset(0, -6 * t),
                    child: child,
                  );
                },
                child: Container(
                  width: 88,
                  height: 88,
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: const Color(0xFF6366F1).withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(26),
                    border: Border.all(
                      color: const Color(0xFF6366F1).withValues(alpha: 0.25),
                    ),
                  ),
                  child: const NeoLogo(size: 52),
                ),
              ),
              const SizedBox(height: 22),
              Text(
                'NeoFiles',
                style: TextStyle(
                  color: titleColor,
                  fontSize: 26,
                  fontWeight: FontWeight.w800,
                  letterSpacing: -0.5,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                widget.statusText,
                style: TextStyle(
                  color: subtitleColor,
                  fontSize: 13,
                  fontWeight: FontWeight.w500,
                ),
              ),
              const SizedBox(height: 24),
              const SizedBox(
                width: 140,
                child: LinearProgressIndicator(
                  minHeight: 3.5,
                  borderRadius: BorderRadius.all(Radius.circular(4)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Checks which required permissions are still ungranted on Android.
class AppPermissionHelper {
  static Future<int> _androidSdkInt() async {
    if (!Platform.isAndroid) return 0;
    try {
      final info = await DeviceInfoPlugin().androidInfo;
      return info.version.sdkInt;
    } catch (_) {
      return 33;
    }
  }

  static Future<List<Permission>> getMissingPermissions() async {
    if (!Platform.isAndroid) return [];
    final sdk = await _androidSdkInt();
    final List<Permission> toCheck = [];

    if (sdk >= 33) {
      toCheck.add(Permission.notification);
      toCheck.add(Permission.photos);
      toCheck.add(Permission.videos);
    } else {
      toCheck.add(Permission.storage);
    }

    final List<Permission> missing = [];
    for (final perm in toCheck) {
      final status = await perm.status;
      if (!status.isGranted && !status.isLimited) {
        missing.add(perm);
      }
    }
    return missing;
  }
}

/// Shown only when required permissions have not been granted yet.
class PermissionsPromptScreen extends StatefulWidget {
  final List<Permission> missingPermissions;
  final VoidCallback onComplete;

  const PermissionsPromptScreen({
    super.key,
    required this.missingPermissions,
    required this.onComplete,
  });

  @override
  State<PermissionsPromptScreen> createState() =>
      _PermissionsPromptScreenState();
}

class _PermissionsPromptScreenState extends State<PermissionsPromptScreen> {
  bool _requesting = false;
  bool _permanentlyDenied = false;

  Future<void> _requestAll() async {
    if (_requesting) return;
    setState(() => _requesting = true);
    try {
      final results = await widget.missingPermissions.request();
      final anyPermanent = results.values.any((s) => s.isPermanentlyDenied);
      final remaining = await AppPermissionHelper.getMissingPermissions();
      if (!mounted) return;
      if (remaining.isEmpty) {
        widget.onComplete();
      } else {
        setState(() {
          _permanentlyDenied = anyPermanent;
          _requesting = false;
        });
        if (!anyPermanent) {
          widget.onComplete();
        }
      }
    } catch (_) {
      if (mounted) widget.onComplete();
    }
  }

  @override
  Widget build(BuildContext context) {
    final isLight = Theme.of(context).brightness == Brightness.light;
    final bgColor = isLight ? const Color(0xFFF8FAFC) : const Color(0xFF030712);
    final cardColor = isLight ? Colors.white : const Color(0xFF0F172A);
    final borderColor =
        isLight ? const Color(0xFFE2E8F0) : const Color(0xFF1E293B);
    final titleColor = isLight ? const Color(0xFF0F172A) : Colors.white;
    final subColor =
        isLight ? const Color(0xFF64748B) : const Color(0xFF94A3B8);

    final needsNotif =
        widget.missingPermissions.contains(Permission.notification);
    final needsMedia = widget.missingPermissions.any((p) =>
        p == Permission.photos ||
        p == Permission.videos ||
        p == Permission.storage);

    return Scaffold(
      backgroundColor: bgColor,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Container(
                padding: const EdgeInsets.all(24),
                decoration: BoxDecoration(
                  color: cardColor,
                  borderRadius: BorderRadius.circular(24),
                  border: Border.all(color: borderColor),
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: 68,
                      height: 68,
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFF6366F1).withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(20),
                      ),
                      child: const NeoLogo(size: 40),
                    ),
                    const SizedBox(height: 18),
                    Text(
                      'App Permissions Required',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: titleColor,
                        fontSize: 20,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'Grant these permissions once so uploads, downloads, and instant alerts work smoothly.',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: subColor,
                        fontSize: 13,
                        height: 1.45,
                      ),
                    ),
                    const SizedBox(height: 20),
                    if (needsMedia)
                      _permTile(
                        icon: LucideIcons.folderOpen,
                        title: 'Files & Media Access',
                        subtitle:
                            'Required to pick files for upload and save downloads.',
                        titleColor: titleColor,
                        subColor: subColor,
                        borderColor: borderColor,
                      ),
                    if (needsNotif) ...[
                      const SizedBox(height: 10),
                      _permTile(
                        icon: LucideIcons.bellRing,
                        title: 'Notifications',
                        subtitle:
                            'Get instant upload/download progress and file alerts.',
                        titleColor: titleColor,
                        subColor: subColor,
                        borderColor: borderColor,
                      ),
                    ],
                    const SizedBox(height: 22),
                    SizedBox(
                      width: double.infinity,
                      height: 48,
                      child: ElevatedButton(
                        onPressed: _requesting
                            ? null
                            : (_permanentlyDenied
                                ? () async {
                                    await openAppSettings();
                                    if (mounted) widget.onComplete();
                                  }
                                : _requestAll),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF6366F1),
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                          ),
                        ),
                        child: _requesting
                            ? const SizedBox(
                                width: 20,
                                height: 20,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2.2,
                                  color: Colors.white,
                                ),
                              )
                            : Text(
                                _permanentlyDenied
                                    ? 'Open App Settings'
                                    : 'Allow & Continue',
                                style: const TextStyle(
                                  fontWeight: FontWeight.w600,
                                  fontSize: 15,
                                ),
                              ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    TextButton(
                      onPressed: _requesting ? null : widget.onComplete,
                      child: Text(
                        'Continue anyway',
                        style: TextStyle(color: subColor, fontSize: 13),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _permTile({
    required IconData icon,
    required String title,
    required String subtitle,
    required Color titleColor,
    required Color subColor,
    required Color borderColor,
  }) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: borderColor),
      ),
      child: Row(
        children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              color: const Color(0xFF6366F1).withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Icon(icon, size: 18, color: const Color(0xFF6366F1)),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(
                    color: titleColor,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  subtitle,
                  style: TextStyle(color: subColor, fontSize: 12),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

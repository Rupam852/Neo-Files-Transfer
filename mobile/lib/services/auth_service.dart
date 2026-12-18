import 'dart:async';
import 'dart:math';
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:dio/dio.dart';
import 'package:device_info_plus/device_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:flutter_web_auth_2/flutter_web_auth_2.dart';
import '../config.dart';
import '../models/user_profile.dart';
import 'fcm_service.dart';

class AuthService extends ChangeNotifier with WidgetsBindingObserver {
  final SupabaseClient _client = Supabase.instance.client;
  User? _user;
  UserProfile? _profile;
  bool _isAdmin = false;
  bool _isPaused = false;
  bool _isUnderMaintenance = false;
  bool _isDownloadsEnabled = true;
  bool _isSharingEnabled = true;
  bool _isLoading = true;
  String? _loginError;
  bool _isProfileLoading = false;
  bool _hasGoogleConnectionError = false;
  String? _currentSessionKey;

  User? get currentUser => _user;
  String? get currentSessionKey => _currentSessionKey;
  UserProfile? get profile => _profile;
  bool get isAdmin => _isAdmin;
  bool get isPaused => _isPaused;
  bool get isUnderMaintenance => _isUnderMaintenance;
  bool get isDownloadsEnabled => _isDownloadsEnabled;
  bool get isSharingEnabled => _isSharingEnabled;
  bool get isLoading => _isLoading;
  String? get loginError => _loginError;
  bool get hasGoogleConnectionError => _hasGoogleConnectionError;

  void setGoogleConnectionError(bool value) {
    if (_hasGoogleConnectionError != value) {
      _hasGoogleConnectionError = value;
      notifyListeners();
    }
  }

  static const String _keyCachedAdmin = 'neo_cached_is_admin';
  static const String _keyCachedPaused = 'neo_cached_is_paused';
  static const String _keyCachedMaintenance = 'neo_cached_is_maintenance';

  AuthService([SharedPreferences? prefs]) {
    WidgetsBinding.instance.addObserver(this);
    if (prefs != null) {
      _isAdmin = prefs.getBool(_keyCachedAdmin) ?? false;
      _isPaused = prefs.getBool(_keyCachedPaused) ?? false;
      _isUnderMaintenance = prefs.getBool(_keyCachedMaintenance) ?? false;
    }
    final initialSession = _client.auth.currentSession;
    if (initialSession != null) {
      _user = initialSession.user;
      _isLoading = false; // User is already logged in, do NOT block the screen!
    }
    _init();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _clearRealtimeListeners();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _handleAppResume();
    }
  }

  Future<void> _handleAppResume() async {
    try {
      var session = _client.auth.currentSession;
      if (session != null) {
        final expiresAt = session.expiresAt;
        final now = DateTime.now().millisecondsSinceEpoch ~/ 1000;
        final isNearExpiry = expiresAt != null && (expiresAt - now < 300);
        if (session.isExpired || isNearExpiry) {
          debugPrint('[Auth] Resumed from background: Session expired or near expiry, refreshing...');
          try {
            final refreshRes = await _client.auth.refreshSession();
            session = refreshRes.session ?? _client.auth.currentSession;
            if (session != null) {
              _user = session.user;
              notifyListeners();
              await loadProfile(session.user);
            }
          } catch (e) {
            debugPrint('[Auth] Error refreshing session on resume: $e');
          }
        }
      }
    } catch (e) {
      debugPrint('[Auth] Resume handler error: $e');
    }
  }

  void _init() async {
    // Restore active session with automatic refresh if expired overnight
    try {
      var session = _client.auth.currentSession;
      if (session != null && session.isExpired) {
        debugPrint('[Auth] Session expired on cold start, attempting refresh...');
        try {
          final refreshRes = await _client.auth.refreshSession();
          session = refreshRes.session ?? _client.auth.currentSession;
        } catch (refreshErr) {
          debugPrint('[Auth] Failed to refresh expired session: $refreshErr');
        }
      }

      if (session != null) {
        _user = session.user;
        _isLoading = false;
        notifyListeners();
        await loadProfile(session.user);
        _setupRealtimeListeners();
      } else {
        _isLoading = false;
        notifyListeners();
      }
    } catch (e) {
      debugPrint('[Auth] Init error: $e');
      _isLoading = false;
      notifyListeners();
    }

    // Listen for auth state changes
    _client.auth.onAuthStateChange.listen((data) async {
      final session = data.session;
      _user = session?.user;

      if (session != null) {
        final prefs = await SharedPreferences.getInstance();
        if (session.providerToken != null) {
          await prefs.setString('google_provider_token', session.providerToken!);
        }
        if (session.providerRefreshToken != null) {
          await prefs.setString('google_refresh_token', session.providerRefreshToken!);
        }
        final bool isFresh = data.event == AuthChangeEvent.signedIn;
        await loadProfile(
          session.user,
          {
            'google_access_token': session.providerToken,
            'google_refresh_token': session.providerRefreshToken,
          },
          isFresh,
        );
        _setupRealtimeListeners();
      } else {
        _clearRealtimeListeners();
        final prefs = await SharedPreferences.getInstance();
        await prefs.remove('google_provider_token');
        await prefs.remove('google_refresh_token');
        _profile = null;
        _isAdmin = false;
        _isPaused = false;
        _isLoading = false;
        notifyListeners();
      }
    });
  }

  RealtimeChannel? _adminChannel;
  RealtimeChannel? _approvedChannel;
  RealtimeChannel? _settingsChannel;
  RealtimeChannel? _sessionChannel;
  Timer? _sessionVerifyTimer;
  bool _sessionRegistered = false;

  Future<String> _getOrCreateSessionKey() async {
    if (_currentSessionKey != null) return _currentSessionKey!;
    final prefs = await SharedPreferences.getInstance();
    var key = prefs.getString('neo_device_session_key');
    if (key == null || key.isEmpty) {
      const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
      final rnd = Random.secure();
      key = 'and_${List.generate(20, (_) => chars[rnd.nextInt(chars.length)]).join()}';
      await prefs.setString('neo_device_session_key', key);
    }
    _currentSessionKey = key;
    return key;
  }

  Future<String> _getAndroidDeviceName() async {
    try {
      final info = await DeviceInfoPlugin().androidInfo;
      final brand = info.manufacturer.trim();
      final model = info.model.trim();
      final release = info.version.release.trim();
      final label = model.toLowerCase().startsWith(brand.toLowerCase()) ? model : '$brand $model';
      return '$label (Android $release)'.trim();
    } catch (_) {
      return 'Android App';
    }
  }

  Future<void> _registerAndroidSession() async {
    if (_user == null) return;
    try {
      final sessionKey = await _getOrCreateSessionKey();
      final deviceName = await _getAndroidDeviceName();
      await _client.from('user_sessions').upsert({
        'user_id': _user!.id,
        'session_key': sessionKey,
        'platform': 'android',
        'device_name': deviceName,
        'last_active_at': DateTime.now().toUtc().toIso8601String(),
      }, onConflict: 'user_id,session_key');
      _sessionRegistered = true;
    } catch (e) {
      debugPrint('[Auth] Failed to register Android session: $e');
    }
  }

  Future<void> _verifySessionStillActive() async {
    if (_user == null || !_sessionRegistered) return;
    try {
      final sessionKey = await _getOrCreateSessionKey();
      final row = await _client
          .from('user_sessions')
          .select('id')
          .eq('user_id', _user!.id)
          .eq('session_key', sessionKey)
          .maybeSingle();
      if (row == null && _user != null) {
        await signOut();
      }
    } catch (_) {}
  }

  void _setupRealtimeListeners() {
    _clearRealtimeListeners();
    if (_user == null) return;

    _sessionRegistered = false;
    _registerAndroidSession();
    _sessionVerifyTimer = Timer.periodic(const Duration(seconds: 6), (_) => _verifySessionStillActive());

    _sessionChannel = _client
        .channel('user-session-revoke-${_user!.id}')
        .onPostgresChanges(
          event: PostgresChangeEvent.delete,
          schema: 'public',
          table: 'user_sessions',
          callback: (payload) async {
            final deletedKey = payload.oldRecord['session_key']?.toString();
            final myKey = await _getOrCreateSessionKey();
            if (deletedKey != null && deletedKey == myKey) {
              await signOut();
            } else {
              await _verifySessionStillActive();
            }
          },
        );
    _sessionChannel?.subscribe();

    _adminChannel = _client
        .channel('admin-status-${_user!.id}')
        .onPostgresChanges(
            event: PostgresChangeEvent.all,
            schema: 'public',
            table: 'admins',
            filter: PostgresChangeFilter(
              type: PostgresChangeFilterType.eq,
              column: 'user_id',
              value: _user!.id,
            ),
            callback: (payload) async {
              if (_user != null) {
                await loadProfile(_user!);
              }
            });
    _adminChannel?.subscribe();

    _approvedChannel = _client
        .channel('approved-status-${_user!.id}')
        .onPostgresChanges(
            event: PostgresChangeEvent.all,
            schema: 'public',
            table: 'approved_users',
            callback: (payload) async {
              if (_user == null) return;
              final targetEmail = _user!.email?.toLowerCase();
              if (payload.eventType == PostgresChangeEvent.delete) {
                final oldEmail = payload.oldRecord['email']?.toString().toLowerCase();
                if (oldEmail == targetEmail) {
                  await signOut();
                }
              } else {
                final newEmail = payload.newRecord['email']?.toString().toLowerCase();
                if (newEmail == targetEmail) {
                  _isPaused = payload.newRecord['is_paused'] == true;
                  notifyListeners();
                }
              }
            });
    _approvedChannel?.subscribe();

    // Listen to system_settings for maintenance mode changes
    _settingsChannel = _client
        .channel('auth-settings-changes')
        .onPostgresChanges(
            event: PostgresChangeEvent.all,
            schema: 'public',
            table: 'system_settings',
            callback: (payload) async {
              try {
                final settingsRes = await _client.from('system_settings').select();
                bool maintenance = false;
                bool downloads = true;
                bool sharing = true;
                for (final s in settingsRes) {
                  if (s['key'] == 'maintenance_mode') {
                    maintenance = s['value'] == true;
                  } else if (s['key'] == 'downloads_enabled') {
                    downloads = s['value'] != false;
                  } else if (s['key'] == 'sharing_enabled') {
                    sharing = s['value'] != false;
                  }
                }
                _isUnderMaintenance = maintenance;
                _isDownloadsEnabled = downloads;
                _isSharingEnabled = sharing;
                notifyListeners();
              } catch (e) {
                debugPrint('Failed to refresh system settings: $e');
              }
            });
    _settingsChannel?.subscribe();
  }

  void _clearRealtimeListeners() {
    if (_adminChannel != null) {
      _client.removeChannel(_adminChannel!);
      _adminChannel = null;
    }
    if (_approvedChannel != null) {
      _client.removeChannel(_approvedChannel!);
      _approvedChannel = null;
    }
    if (_settingsChannel != null) {
      _client.removeChannel(_settingsChannel!);
      _settingsChannel = null;
    }
    _sessionVerifyTimer?.cancel();
    _sessionVerifyTimer = null;
    if (_sessionChannel != null) {
      _client.removeChannel(_sessionChannel!);
      _sessionChannel = null;
    }
  }

  Future<void> refreshProfile() async {
    if (_user != null) {
      await loadProfile(_user!);
    }
  }

  Future<void> loadProfile(
    User authUser, [
    Map<String, String?>? sessionTokens,
    bool isFreshSignIn = false,
  ]) async {
    if (_isProfileLoading) return;
    if (_profile == null && _user == null) {
      _isLoading = true;
      notifyListeners();
    }

    try {
      // Step 1: Fetch user profile
      final response = await _client
          .from('user_profiles')
          .select()
          .eq('id', authUser.id)
          .maybeSingle();

      UserProfile? profileData;

      if (response == null) {
        // Create new profile record
        final insertPayload = <String, dynamic>{
          'id': authUser.id,
          'email': authUser.email,
          'name': authUser.userMetadata?['full_name'] ??
              authUser.userMetadata?['name'] ??
              '',
          'avatar_url': authUser.userMetadata?['avatar_url'] ?? '',
        };

        final inserted = await _client
            .from('user_profiles')
            .insert(insertPayload)
            .select()
            .maybeSingle();

        if (inserted != null) {
          profileData = UserProfile.fromJson(inserted);
        } else {
          profileData = UserProfile(
            id: authUser.id,
            email: authUser.email ?? '',
            name: (insertPayload['name'] as String?) ?? '',
            avatarUrl: insertPayload['avatar_url'] as String?,
            isFolderVerified: false,
            createdAt: DateTime.now(),
            updatedAt: DateTime.now(),
          );
        }
      } else {
        profileData = UserProfile.fromJson(response);
      }

      _profile = profileData;

      // Sync FCM device token with authenticated user in Supabase
      FcmService().syncUserToken(authUser.id);

      // Check if user is Admin (check by user_id and fallback to email)
      Map<String, dynamic>? adminResponse;
      bool adminQuerySuccess = false;
      try {
        adminResponse = await _client
            .from('admins')
            .select()
            .eq('user_id', authUser.id)
            .maybeSingle();

        if (adminResponse == null && authUser.email != null) {
          adminResponse = await _client
              .from('admins')
              .select()
              .eq('email', authUser.email!.toLowerCase())
              .maybeSingle();
        }
        adminQuerySuccess = true;
      } catch (e) {
        debugPrint('Admin check query error: $e');
      }

      // Only update _isAdmin if the query actually succeeded.
      // If the query errored (e.g. temporary network offline), maintain previous/cached _isAdmin!
      if (adminQuerySuccess) {
        _isAdmin = adminResponse != null;
      }

      // Fetch maintenance mode setting
      try {
        final settingsRes = await _client.from('system_settings').select();
        _isUnderMaintenance = false;
        _isDownloadsEnabled = true;
        _isSharingEnabled = true;
        for (final s in settingsRes) {
          if (s['key'] == 'maintenance_mode') {
            _isUnderMaintenance = s['value'] == true;
          } else if (s['key'] == 'downloads_enabled') {
            _isDownloadsEnabled = s['value'] != false;
          } else if (s['key'] == 'sharing_enabled') {
            _isSharingEnabled = s['value'] != false;
          }
        }
      } catch (e) {
        debugPrint('Failed to fetch settings: $e');
      }

      // Check if user is Paused or Approved (if not Admin)
      if (!_isAdmin) {
        Map<String, dynamic>? approvedResponse;
        bool approvedQuerySuccess = false;
        try {
          approvedResponse = await _client
              .from('approved_users')
              .select('id, is_paused')
              .eq('email', authUser.email?.toLowerCase() ?? '')
              .maybeSingle();
          approvedQuerySuccess = true;
        } catch (e) {
          debugPrint('Approved users check query error: $e');
        }

        // Auto-register any new Google user into approved_users (instant open signup, no SMTP/approval gate)
        if (adminQuerySuccess && approvedQuerySuccess && approvedResponse == null) {
          try {
            final token = _client.auth.currentSession?.accessToken;
            if (token != null) {
              final res = await Dio().post(
                '${AppConfig.proxyUrl}/auth/ensure-user',
                data: {
                  'name': authUser.userMetadata?['full_name'] ?? authUser.userMetadata?['name'] ?? '',
                },
                options: Options(headers: {'Authorization': 'Bearer $token'}),
              );
              final data = res.data as Map<String, dynamic>?;
              if (data != null && data['approved'] == true) {
                approvedResponse = {
                  'id': 'ensured',
                  'is_paused': data['is_paused'] == true,
                };
              }
            }
          } catch (e) {
            debugPrint('Auto-signup ensure-user error: $e');
          }
        }

        if (adminQuerySuccess && approvedQuerySuccess && approvedResponse == null) {
          const errMsg = 'Unable to complete sign in. Please try again.';

          // Sign out locally but preserve error
          _clearRealtimeListeners();
          await _client.auth.signOut(scope: SignOutScope.local);
          final prefs = await SharedPreferences.getInstance();
          await prefs.remove('google_provider_token');
          await prefs.remove('google_refresh_token');
          
          _user = null;
          _profile = null;
          _isAdmin = false;
          _isPaused = false;
          _isLoading = false;
          _loginError = errMsg;
          notifyListeners();
          return;
        }

        if (approvedResponse != null) {
          _isPaused = approvedResponse['is_paused'] == true;
        }
        _loginError = null;
      } else {
        _isPaused = false;
        _loginError = null;
      }
    } catch (e) {
      debugPrint('Error loading profile: $e');
    } finally {
      try {
        final prefs = await SharedPreferences.getInstance();
        await prefs.setBool(_keyCachedAdmin, _isAdmin);
        await prefs.setBool(_keyCachedPaused, _isPaused);
        await prefs.setBool(_keyCachedMaintenance, _isUnderMaintenance);
      } catch (_) {}
      _isProfileLoading = false;
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<void> signInWithGoogle({bool forceConsent = false}) async {
    _loginError = null;
    notifyListeners();

    try {
      final queryParams = <String, String>{'access_type': 'offline'};
      if (forceConsent) {
        queryParams['prompt'] = 'consent select_account';
      }

      final res = await _client.auth.getOAuthSignInUrl(
        provider: OAuthProvider.google,
        redirectTo: 'com.neofiles.neofilestransfer://login-callback/',
        scopes: 'email profile',
        queryParams: queryParams,
      );

      final resultUrl = await FlutterWebAuth2.authenticate(
        url: res.url,
        callbackUrlScheme: 'com.neofiles.neofilestransfer',
      );

      final uri = Uri.parse(resultUrl);
      await _client.auth.getSessionFromUrl(uri);
    } catch (e) {
      debugPrint('Google Sign-In Error: $e');
      _loginError = e.toString();
      notifyListeners();
      rethrow;
    }
  }

  Future<void> signOut({bool clearError = true}) async {
    final oldUserId = _user?.id;
    _clearRealtimeListeners();
    try {
      if (oldUserId != null) {
        final key = await _getOrCreateSessionKey();
        await _client
            .from('user_sessions')
            .delete()
            .eq('user_id', oldUserId)
            .eq('session_key', key)
            .timeout(const Duration(seconds: 3));
      }
    } catch (_) {}
    try {
      await FcmService().unbindUserToken(oldUserId).timeout(const Duration(seconds: 3));
    } catch (e) {
      debugPrint('[AuthService] Error unbinding FCM token on signOut: $e');
    }
    try {
      await _client.auth.signOut(scope: SignOutScope.local).timeout(const Duration(seconds: 4));
    } catch (e) {
      debugPrint('[AuthService] Error calling Supabase signOut: $e');
    }
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove('google_provider_token');
      await prefs.remove('google_refresh_token');
    } catch (_) {}
    _user = null;
    _profile = null;
    _isAdmin = false;
    _isPaused = false;
    _isUnderMaintenance = false;
    _isDownloadsEnabled = true;
    _isSharingEnabled = true;
    _isLoading = false;
    _hasGoogleConnectionError = false;
    if (clearError) {
      _loginError = null;
    }
    notifyListeners();
  }

  Future<String?> getGoogleAccessToken() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString('google_provider_token');
  }

  Future<String?> getGoogleRefreshToken() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString('google_refresh_token');
  }

  Future<void> setGoogleAccessToken(String token) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('google_provider_token', token);
  }
}

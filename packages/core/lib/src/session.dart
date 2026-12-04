import 'package:flutter/foundation.dart';

import 'api_client.dart';
import 'storage.dart';

/// The logged-in user as returned by /auth/me.
class Profile {
  Profile(this.json);
  final Map<String, dynamic> json;

  String get id => json['id'] as String;
  String get username => json['username'] as String;
  String get fullName => json['fullName'] as String;
  String? get fullNameUr => json['fullNameUr'] as String?;
  bool get mustChangePassword => json['mustChangePassword'] == true;
  String get language => json['language'] as String? ?? 'en';
  String get roleCode => json['role']['code'] as String;
  String roleName(String lang) => (lang == 'ur' ? json['role']['nameUr'] : json['role']['nameEn']) as String;
  List<String> get permissions => (json['permissions'] as List).cast<String>();
  String? get distributorId => json['distributorId'] as String?;
  String displayName(String lang) => lang == 'ur' && (fullNameUr ?? '').isNotEmpty ? fullNameUr! : fullName;
}

/// Login state shared by every screen.
class SessionController extends ChangeNotifier {
  SessionController(this.storage, this.api) {
    api.language = storage.language;
    api.onTokens = storage.writeRefreshToken;
    api.onSessionEnded = (e) {
      lastError = e;
      _clear();
    };
  }

  final AppStorage storage;
  final ApiClient api;

  Profile? profile;
  ApiException? lastError;
  bool restoring = false;

  bool get loggedIn => profile != null;
  String get language => api.language;
  bool get isUrdu => language == 'ur';
  bool can(String permission) => profile?.permissions.contains(permission) ?? false;

  /// Try to continue the previous session using the saved refresh token.
  Future<void> restore() async {
    if (storage.serverUrl.isEmpty) return;
    final token = await storage.readRefreshToken();
    if (token == null) return;
    restoring = true;
    notifyListeners();
    try {
      api.refreshToken = token;
      await _loadProfile();
    } catch (_) {
      _clear();
    } finally {
      restoring = false;
      notifyListeners();
    }
  }

  Future<void> login(String username, String password) async {
    lastError = null;
    final body = await api.post('/auth/login', {
      'username': username.trim(),
      'password': password,
      'deviceId': storage.deviceId,
      'platform': api.platform,
      'appVersion': api.appVersion,
      'deviceName': _deviceName(),
    }) as Map<String, dynamic>;
    api.setTokens(body['accessToken'] as String, body['refreshToken'] as String);
    await storage.setLastUsername(username.trim());
    profile = Profile(body['user'] as Map<String, dynamic>);
    await setLanguage(profile!.language, persistOnServer: false);
    notifyListeners();
  }

  Future<void> _loadProfile() async {
    profile = Profile(await api.get('/auth/me') as Map<String, dynamic>);
    await setLanguage(profile!.language, persistOnServer: false);
  }

  Future<void> changePassword(String current, String next) async {
    await api.post('/auth/change-password', {'currentPassword': current, 'newPassword': next});
    await _loadProfile();
    notifyListeners();
  }

  Future<void> setLanguage(String lang, {bool persistOnServer = true}) async {
    api.language = lang;
    await storage.setLanguage(lang);
    if (persistOnServer && loggedIn) {
      profile = Profile(await api.put('/auth/language', {'language': lang}) as Map<String, dynamic>);
    }
    notifyListeners();
  }

  Future<void> logout() async {
    try {
      if (api.accessToken != null) await api.post('/auth/logout');
    } catch (_) {}
    _clear();
  }

  void _clear() {
    profile = null;
    api.setTokens(null, null);
    notifyListeners();
  }

  String _deviceName() {
    if (kIsWeb) return 'Web browser';
    return defaultTargetPlatform.name;
  }
}

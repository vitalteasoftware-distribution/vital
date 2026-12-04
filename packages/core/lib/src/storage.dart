import 'dart:math';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Local storage. The refresh token goes to the OS secure store
/// (Windows Credential Manager / Android Keystore); plain settings to preferences.
class AppStorage {
  AppStorage(this._prefs, [FlutterSecureStorage? secure]) : _secure = secure ?? const FlutterSecureStorage();

  final SharedPreferences _prefs;
  final FlutterSecureStorage _secure;

  static Future<AppStorage> open() async => AppStorage(await SharedPreferences.getInstance());

  static const _kServer = 'server_url';
  static const _kDevice = 'device_id';
  static const _kLang = 'language';
  static const _kUser = 'last_username';
  static const _kRefresh = 'refresh_token';

  String get serverUrl => _prefs.getString(_kServer) ?? '';
  Future<void> setServerUrl(String v) => _prefs.setString(_kServer, v.trim().replaceAll(RegExp(r'/+$'), ''));

  String get language => _prefs.getString(_kLang) ?? 'en';
  Future<void> setLanguage(String v) => _prefs.setString(_kLang, v);

  String get lastUsername => _prefs.getString(_kUser) ?? '';
  Future<void> setLastUsername(String v) => _prefs.setString(_kUser, v);

  /// A random id created once per installation; used for device binding.
  String get deviceId {
    var id = _prefs.getString(_kDevice);
    if (id == null) {
      final r = Random.secure();
      id = List.generate(16, (_) => r.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
      _prefs.setString(_kDevice, id);
    }
    return id;
  }

  Future<String?> readRefreshToken() async {
    try {
      return await _secure.read(key: _kRefresh);
    } catch (_) {
      return null;
    }
  }

  Future<void> writeRefreshToken(String? token) async {
    try {
      if (token == null) {
        await _secure.delete(key: _kRefresh);
      } else {
        await _secure.write(key: _kRefresh, value: token);
      }
    } catch (_) {
      // Secure storage unavailable: the user simply logs in again next time.
    }
  }
}

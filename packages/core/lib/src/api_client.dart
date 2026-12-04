import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

/// An error returned by the API, already translated by the server.
class ApiException implements Exception {
  ApiException(this.status, this.code, this.message, [this.details]);

  final int status;
  final String code;
  final String message;
  final Object? details;

  /// The phone/PC must log in again (session ended, account disabled).
  bool get needsLogin => status == 401;
  bool get accountDisabled => code == 'ACCOUNT_DISABLED';
  bool get updateRequired => status == 426;

  @override
  String toString() => message;
}

/// Thin HTTP client for /api/v1 with automatic token refresh.
class ApiClient {
  ApiClient({
    required this.baseUrl,
    required this.platform,
    required this.appVersion,
    http.Client? client,
  }) : _http = client ?? http.Client();

  String baseUrl;
  final String platform;
  final String appVersion;
  final http.Client _http;

  String? accessToken;
  String? refreshToken;
  String language = 'en';

  /// Called when tokens change (to persist the refresh token).
  void Function(String? refreshToken)? onTokens;

  /// Called when the server says the session is over.
  void Function(ApiException e)? onSessionEnded;

  Uri _uri(String path, [Map<String, dynamic>? query]) {
    final q = <String, String>{};
    query?.forEach((k, v) {
      if (v != null && '$v'.isNotEmpty) q[k] = '$v';
    });
    return Uri.parse('$baseUrl/api/v1$path').replace(queryParameters: q.isEmpty ? null : q);
  }

  Map<String, String> _headers({bool json = true}) => {
        if (json) 'Content-Type': 'application/json',
        'Accept-Language': language,
        'X-Platform': platform,
        'X-App-Version': appVersion,
        if (accessToken != null) 'Authorization': 'Bearer $accessToken',
      };

  Future<dynamic> get(String path, [Map<String, dynamic>? query]) =>
      _send(() => _http.get(_uri(path, query), headers: _headers()));
  Future<dynamic> post(String path, [Object? body]) =>
      _send(() => _http.post(_uri(path), headers: _headers(), body: jsonEncode(body ?? {})));
  Future<dynamic> patch(String path, Object body) =>
      _send(() => _http.patch(_uri(path), headers: _headers(), body: jsonEncode(body)));
  Future<dynamic> put(String path, Object body) =>
      _send(() => _http.put(_uri(path), headers: _headers(), body: jsonEncode(body)));

  /// Downloads a file (e.g. an Excel template).
  Future<Uint8List> getBytes(String path) async {
    final res = await _withRefresh(() => _http.get(_uri(path), headers: _headers(json: false)));
    if (res.statusCode >= 400) throw _error(res);
    return res.bodyBytes;
  }

  /// Multipart upload of one file plus form fields.
  Future<dynamic> upload(String path, String fileName, List<int> bytes, Map<String, String> fields) {
    return _send(() async {
      final req = http.MultipartRequest('POST', _uri(path))
        ..headers.addAll(_headers(json: false))
        ..fields.addAll(fields)
        ..files.add(http.MultipartFile.fromBytes('file', bytes, filename: fileName));
      return http.Response.fromStream(await _http.send(req));
    });
  }

  Future<dynamic> _send(Future<http.Response> Function() call) async {
    final res = await _withRefresh(call);
    if (res.statusCode >= 400) throw _error(res);
    if (res.body.isEmpty) return null;
    return jsonDecode(utf8.decode(res.bodyBytes));
  }

  Future<http.Response> _withRefresh(Future<http.Response> Function() call) async {
    http.Response res;
    try {
      res = await call();
    } catch (_) {
      throw ApiException(0, 'NETWORK', language == 'ur' ? 'سرور سے رابطہ نہیں ہو سکا۔ انٹرنیٹ چیک کریں۔' : 'Cannot reach the server. Check the internet connection.');
    }
    if (res.statusCode == 401 && refreshToken != null && _code(res) == 'UNAUTHORIZED') {
      if (await _refresh()) res = await call();
    }
    if (res.statusCode == 401 || res.statusCode == 426) onSessionEnded?.call(_error(res));
    return res;
  }

  Future<bool> _refresh() async {
    final res = await _http.post(_uri('/auth/refresh'), headers: _headers(), body: jsonEncode({'refreshToken': refreshToken}));
    if (res.statusCode != 200) {
      accessToken = null;
      refreshToken = null;
      onTokens?.call(null);
      return false;
    }
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    setTokens(body['accessToken'] as String, body['refreshToken'] as String);
    return true;
  }

  void setTokens(String? access, String? refresh) {
    accessToken = access;
    refreshToken = refresh;
    onTokens?.call(refresh);
  }

  String? _code(http.Response res) {
    try {
      return (jsonDecode(res.body) as Map)['error']['code'] as String?;
    } catch (_) {
      return null;
    }
  }

  ApiException _error(http.Response res) {
    try {
      final e = (jsonDecode(utf8.decode(res.bodyBytes)) as Map)['error'] as Map;
      return ApiException(res.statusCode, e['code'] as String, e['message'] as String, e['details']);
    } catch (_) {
      return ApiException(res.statusCode, 'HTTP_${res.statusCode}', 'Server error ${res.statusCode}');
    }
  }
}

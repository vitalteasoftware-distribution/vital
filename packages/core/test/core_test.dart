import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:vital_core/vital_core.dart';

void main() {
  group('Fmt', () {
    test('money groups thousands and keeps paisa', () {
      expect(Fmt.money(125000.5), 'Rs 125,000.50');
      expect(Fmt.money(-200), '-Rs 200');
      expect(Fmt.money(1000000, symbol: false), '1,000,000');
      expect(Fmt.money(0), 'Rs 0');
    });
    test('dates', () {
      expect(Fmt.apiDate(DateTime(2026, 3, 7)), '2026-03-07');
      expect(Fmt.date('2026-11-30'), '30-11-2026');
    });
  });

  group('S', () {
    test('English and Urdu with parameters', () {
      expect(S.of('en').t('home.welcome', {'name': 'Asim'}), 'Welcome, Asim');
      expect(S.of('ur').t('home.welcome', {'name': 'Asim'}), 'خوش آمدید، Asim');
      expect(S.of('ur').t('missing.key'), 'missing.key');
    });
  });

  group('ApiClient', () {
    test('sends language, platform and version headers; returns translated errors', () async {
      late http.Request seen;
      final client = MockClient((req) async {
        seen = req;
        return http.Response(jsonEncode({'error': {'code': 'FORBIDDEN', 'message': 'اجازت نہیں'}}), 403,
            headers: {'content-type': 'application/json; charset=utf-8'});
      });
      final api = ApiClient(baseUrl: 'http://x', platform: 'windows', appVersion: '1.0.0', client: client)..language = 'ur';
      await expectLater(api.get('/users'), throwsA(isA<ApiException>().having((e) => e.message, 'message', 'اجازت نہیں')));
      expect(seen.headers['Accept-Language'], 'ur');
      expect(seen.headers['X-Platform'], 'windows');
      expect(seen.headers['X-App-Version'], '1.0.0');
    });

    test('refreshes an expired access token once and retries', () async {
      var calls = 0;
      final client = MockClient((req) async {
        if (req.url.path.endsWith('/auth/refresh')) {
          return http.Response(jsonEncode({'accessToken': 'new-a', 'refreshToken': 'new-r'}), 200);
        }
        calls++;
        if (req.headers['Authorization'] == 'Bearer old-a') {
          return http.Response(jsonEncode({'error': {'code': 'UNAUTHORIZED', 'message': 'x'}}), 401);
        }
        return http.Response(jsonEncode({'ok': true}), 200);
      });
      String? saved;
      final api = ApiClient(baseUrl: 'http://x', platform: 'windows', appVersion: '1', client: client)
        ..accessToken = 'old-a'
        ..refreshToken = 'old-r'
        ..onTokens = (r) => saved = r;
      expect(await api.get('/auth/me'), {'ok': true});
      expect(calls, 2);
      expect(saved, 'new-r');
    });

    test('account disabled ends the session without refreshing', () async {
      final client = MockClient((req) async {
        if (req.url.path.endsWith('/auth/refresh')) fail('must not refresh');
        return http.Response(jsonEncode({'error': {'code': 'ACCOUNT_DISABLED', 'message': 'disabled'}}), 401);
      });
      ApiException? ended;
      final api = ApiClient(baseUrl: 'http://x', platform: 'android', appVersion: '1', client: client)
        ..accessToken = 'a'
        ..refreshToken = 'r'
        ..onSessionEnded = (e) => ended = e;
      await expectLater(api.get('/auth/me'), throwsA(isA<ApiException>()));
      expect(ended?.accountDisabled, isTrue);
    });
  });
}

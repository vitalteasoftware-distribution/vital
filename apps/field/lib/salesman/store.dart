import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:cryptography/cryptography.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:geolocator/geolocator.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:uuid/uuid.dart';
import 'package:vital_core/vital_core.dart';

import 'images.dart';
import 'pricing.dart';

const _uuid = Uuid();

/// Everything the salesman needs offline: the morning download, the records made today, and the
/// outbox of records not yet sent. Saved encrypted on the phone (AES-GCM, key in the phone's
/// secure store) and wiped when the account is blocked or the user signs out.
class SalesmanStore extends ChangeNotifier {
  SalesmanStore(this.api, this.userId);
  final ApiClient api;
  final String userId;

  static const _kData = 'field_data_v1';
  static const _kKey = 'field_key_v1';
  final _secure = const FlutterSecureStorage();
  final _aes = AesGcm.with256bits();

  Map<String, dynamic>? snap; // last morning download
  String? pulledAt; // ISO time of that download
  final List<Map<String, dynamic>> outbox = []; // {id,type,payload,status,error,createdAt}
  final List<Map<String, dynamic>> records = []; // today's records for display and local balances
  Map<String, int> counters = {'bill': 0, 'receipt': 0, 'return': 0};
  Map<String, dynamic> printer = {};
  bool syncing = false;
  String? lastError;
  DateTime? lastSync;
  Timer? _timer;

  // ---------------------------------------------------------------- persistence
  Future<SecretKey> _key() async {
    var k = await _secure.read(key: '${_kKey}_$userId');
    if (k == null) {
      final r = Random.secure();
      k = base64Encode(List<int>.generate(32, (_) => r.nextInt(256)));
      await _secure.write(key: '${_kKey}_$userId', value: k);
    }
    return SecretKey(base64Decode(k));
  }

  Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString('${_kData}_$userId');
    if (raw != null) {
      try {
        final bytes = base64Decode(raw);
        final box = SecretBox.fromConcatenation(bytes, nonceLength: 12, macLength: 16);
        final clear = await _aes.decrypt(box, secretKey: await _key());
        final j = jsonDecode(utf8.decode(clear)) as Map<String, dynamic>;
        snap = (j['snap'] as Map?)?.cast<String, dynamic>();
        pulledAt = j['pulledAt'];
        outbox..clear()..addAll((j['outbox'] as List).cast<Map<String, dynamic>>());
        records..clear()..addAll((j['records'] as List).cast<Map<String, dynamic>>());
        counters = (j['counters'] as Map).cast<String, int>();
        printer = (j['printer'] as Map? ?? {}).cast<String, dynamic>();
      } catch (_) {
        // Unreadable (key lost): start clean; the server has everything that was synced.
      }
    }
    _timer = Timer.periodic(const Duration(minutes: 3), (_) => sync(quiet: true));
    notifyListeners();
    unawaited(ProductImages.instance.ensure(api, products.map((x) => x['imageFileId'] as String?)));
  }

  Future<void> save() async {
    final clear = utf8.encode(jsonEncode({'snap': snap, 'pulledAt': pulledAt, 'outbox': outbox, 'records': records, 'counters': counters, 'printer': printer}));
    final box = await _aes.encrypt(clear, secretKey: await _key());
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('${_kData}_$userId', base64Encode(box.concatenation()));
  }

  /// Removes all business data from the phone (account blocked or signed out).
  static Future<void> wipe(String userId) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('${_kData}_$userId');
    await const FlutterSecureStorage().delete(key: '${_kKey}_$userId');
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  // ---------------------------------------------------------------- sync
  bool disabled = false;
  int get pending => outbox.where((e) => e['status'] == 'pending').length;
  int get failed => outbox.where((e) => e['status'] == 'error').length;

  /// Sends the outbox, then downloads fresh data. Safe to call any time; works again later if offline.
  Future<bool> sync({bool quiet = false}) async {
    if (syncing) return false;
    syncing = true;
    if (!quiet) notifyListeners();
    try {
      await _push();
      final p = (await api.get('/field/pull') as Map).cast<String, dynamic>();
      snap = p;
      pulledAt = p['serverTime'];
      // Records already on the server are inside the new download; keep only today's for the list.
      final n = p['numbering'] as Map;
      for (final k in ['bill', 'receipt', 'return']) {
        counters[k] = max(counters[k] ?? 0, (n[k] as num).toInt());
      }
      final today = p['date'] as String;
      records.removeWhere((r) => !(r['at'] as String).startsWith(today) && r['synced'] == true);
      lastError = null;
      lastSync = DateTime.now();
      // Product photos for the order screen, kept on the phone.
      unawaited(ProductImages.instance.ensure(api, products.map((x) => x['imageFileId'] as String?)));
      await save();
      return true;
    } on ApiException catch (e) {
      lastError = e.message;
      // A blocked salesman's phone must not keep shop and money data (SRS 10.3).
      if (e.accountDisabled) {
        disabled = true;
        await wipe(userId);
      }
      return false;
    } finally {
      syncing = false;
      notifyListeners();
    }
  }

  Future<void> _push() async {
    final batch = outbox.where((e) => e['status'] == 'pending').take(200).toList();
    if (batch.isEmpty) return;
    final res = await api.post('/field/push', {
      'events': [for (final e in batch) {'id': e['id'], 'type': e['type'], 'payload': e['payload']}],
    });
    for (final r in (res['results'] as List).cast<Map>()) {
      final e = outbox.firstWhere((x) => x['id'] == r['id']);
      if (r['status'] == 'error') {
        e['status'] = 'error';
        e['error'] = r['message'];
      } else {
        outbox.remove(e);
        for (final rec in records.where((x) => x['eventId'] == r['id'])) {
          rec['synced'] = true;
        }
      }
    }
    await save();
    if (outbox.any((e) => e['status'] == 'pending')) await _push();
  }

  /// Sends failed records again (e.g. after the office fixed a shop).
  Future<void> retryFailed() async {
    for (final e in outbox.where((e) => e['status'] == 'error')) {
      e['status'] = 'pending';
    }
    await sync();
  }

  // ---------------------------------------------------------------- day
  Map<String, dynamic>? get day => snap?['day'] as Map<String, dynamic>?;
  bool get dayStarted => day != null && day!['date'] == snap?['date'];

  Future<void> startDay(String? remarks) async {
    final d = await api.post('/field/days/start', {'remarks': ?remarks});
    snap?['day'] = {'id': d['id'], 'date': d['dayDate'], 'status': d['status']};
    await sync();
  }

  // ---------------------------------------------------------------- lookups
  List<Map<String, dynamic>> get products => ((snap?['products'] as List?) ?? []).cast();
  List<Map<String, dynamic>> get shops => ((snap?['shops'] as List?) ?? []).cast();
  List<Map<String, dynamic>> get routes => ((snap?['routes'] as List?) ?? []).cast();
  List<String> get todayRouteIds => ((snap?['todayRouteIds'] as List?) ?? []).cast();
  List<Map<String, dynamic>> get approvers => ((snap?['approvers'] as List?) ?? []).cast();
  List<SchemeDef> get schemes => ((snap?['schemes'] as List?) ?? []).map((s) => SchemeDef.fromJson(s)).toList();
  Map<String, dynamic>? product(String id) => products.where((p) => p['id'] == id).firstOrNull;
  Map<String, dynamic>? shop(String id) => [...shops, ...records.where((r) => r['type'] == 'shop').map((r) => r['shop'] as Map<String, dynamic>)].where((s) => s['id'] == id).firstOrNull;

  Map<String, PriceInfo> get prices => {
        for (final p in products) p['id'] as String: PriceInfo(p['innerPerOuter'], toPaisaD(p['priceOuter']), toPaisaD(p['priceInner'])),
      };

  bool _afterPull(Map r) => pulledAt == null || (r['at'] as String).compareTo(pulledAt!) > 0;

  /// Shop balance: last download plus today's unsent changes (paisa).
  int balance(String shopId) {
    final base = toPaisaD(shop(shopId)?['balance'] ?? 0);
    var delta = 0;
    for (final r in records.where((r) => r['shopId'] == shopId && _afterPull(r))) {
      delta += (r['balanceDelta'] as num?)?.toInt() ?? 0;
    }
    return base + delta;
  }

  /// Packs/sachets on the vehicle: last download minus today's unsent sales.
  int vehicleQty(String productId) {
    final base = ((snap?['vehicleStock'] as List?) ?? []).cast<Map>().where((v) => v['productId'] == productId).map((v) => (v['qtyInner'] as num).toInt()).firstOrNull ?? 0;
    var out = 0;
    for (final r in records.where(_afterPull)) {
      final s = (r['stockOut'] as Map?)?.cast<String, dynamic>();
      out += (s?[productId] as num?)?.toInt() ?? 0;
    }
    return base - out;
  }

  /// Today's total: server figure at the last download plus records made since (paisa).
  int todayTotal(String serverKey, bool Function(Map r) match, String field) {
    final base = toPaisaD(((snap?['todayTotals'] as Map?)?[serverKey]) ?? 0);
    return base + records.where((r) => _afterPull(r) && match(r)).fold<int>(0, (a, r) => a + ((r[field] as num?)?.toInt() ?? 0));
  }

  /// Bookings waiting for delivery (downloaded), minus those delivered today.
  List<Map<String, dynamic>> get deliveries {
    final done = records.where((r) => r['type'] == 'delivery').map((r) => r['billId']).toSet();
    return ((snap?['deliveries'] as List?) ?? []).cast<Map<String, dynamic>>().where((d) => !done.contains(d['id'])).toList();
  }

  Set<String> visitedShops() => records.where((r) => r['shopId'] != null && (r['at'] as String).startsWith(snap?['date'] ?? '~')).map((r) => r['shopId'] as String).toSet();

  // ---------------------------------------------------------------- recording
  String nextNo(String kind) {
    counters[kind] = (counters[kind] ?? 0) + 1;
    return '${(snap!['numbering'] as Map)['prefix']}-${counters[kind].toString().padLeft(6, '0')}';
  }

  /// Saves a record locally and queues it for the server.
  Future<void> add(String type, Map<String, dynamic> payload, Map<String, dynamic> record, {String? id}) async {
    final eventId = id ?? _uuid.v4();
    final at = DateTime.now().toUtc().toIso8601String();
    payload['at'] ??= at;
    payload['dayId'] ??= day?['id'];
    outbox.add({'id': eventId, 'type': type, 'payload': payload, 'status': 'pending', 'createdAt': at});
    records.add({...record, 'eventId': eventId, 'type': type, 'at': at, 'synced': false});
    await save();
    notifyListeners();
    unawaited(sync(quiet: true)); // send now if there is signal
  }

  String newId() => _uuid.v4();

  Future<void> setPrinter(Map<String, dynamic> p) async {
    printer = p;
    await save();
    notifyListeners();
  }
}

int toPaisaD(dynamic rupees) => jsRound((rupees as num) * 100);
double toRupeesD(int paisa) => paisa / 100;

/// GPS position with a short timeout; null when not allowed or not available.
Future<({double lat, double lng})?> currentPosition() async {
  try {
    if (!await Geolocator.isLocationServiceEnabled()) return null;
    var perm = await Geolocator.checkPermission();
    if (perm == LocationPermission.denied) perm = await Geolocator.requestPermission();
    if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) return null;
    final p = await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 8)));
    return (lat: double.parse(p.latitude.toStringAsFixed(6)), lng: double.parse(p.longitude.toStringAsFixed(6)));
  } catch (_) {
    return null;
  }
}

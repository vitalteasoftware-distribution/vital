import 'package:vital_core/vital_core.dart';

/// Small cached lists used by dropdowns (zones, depots, roles, SOs, ZMs, distributors).
class Lookups {
  Lookups(this.api);
  final ApiClient api;

  List<Map<String, dynamic>> zones = [];
  List<Map<String, dynamic>> depots = [];
  List<Map<String, dynamic>> roles = [];

  Future<void> loadBasics() async {
    final r = await Future.wait([api.get('/zones'), api.get('/depots'), api.get('/roles')]);
    zones = (r[0] as List).cast();
    depots = (r[1] as List).cast();
    roles = (r[2] as List).cast();
  }

  Future<List<Map<String, dynamic>>> usersByRole(String role, {String? zoneId, String? distributorId}) async {
    final res = await api.get('/users', {'roleCode': role, 'zoneId': zoneId, 'distributorId': distributorId, 'status': 'active', 'pageSize': 500});
    return (res['items'] as List).cast();
  }

  List<Map<String, dynamic>>? _products;
  Map<String, dynamic>? _company;

  /// Active products with today's price (cached for the session).
  Future<List<Map<String, dynamic>>> products({bool refresh = false}) async {
    if (_products == null || refresh) {
      final res = await api.get('/products', {'pageSize': 500, 'active': 'true'});
      _products = (res['items'] as List).cast();
    }
    return _products!;
  }

  Future<Map<String, dynamic>> company() async => _company ??= (await api.get('/settings/company') as Map).cast<String, dynamic>();

  Future<List<Map<String, dynamic>>> distributors({String? q}) async {
    final res = await api.get('/distributors', {'pageSize': 500, 'q': q});
    return (res['items'] as List).cast();
  }

  String zoneName(String? id, String lang) => _name(zones, id, lang);
  String depotName(String? id, String lang) => _name(depots, id, lang);
  String roleName(String code, String lang) {
    final r = roles.where((x) => x['code'] == code).firstOrNull;
    return r == null ? code : (lang == 'ur' ? r['nameUr'] : r['nameEn']) as String;
  }

  String _name(List<Map<String, dynamic>> list, String? id, String lang) {
    final r = list.where((x) => x['id'] == id).firstOrNull;
    if (r == null) return '';
    final ur = r['nameUr'];
    return lang == 'ur' && ur is String && ur.isNotEmpty ? ur : r['nameEn'] as String;
  }
}

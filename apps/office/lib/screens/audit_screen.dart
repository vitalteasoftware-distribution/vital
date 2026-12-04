import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';

class AuditScreen extends StatefulWidget {
  const AuditScreen({super.key});
  @override
  State<AuditScreen> createState() => _AuditScreenState();
}

class _AuditScreenState extends State<AuditScreen> {
  final _table = GlobalKey<PagedTableState>();
  final Map<String, String> _names = {};
  String? _entity;
  String? _from;
  String? _to;

  Future<dynamic> _load(int p, int ps, String q) async {
    final api = context.api;
    final res = await api.get('/audit', {'page': p, 'pageSize': ps, 'q': q, 'entity': _entity, 'from': _from, 'to': _to});
    final ids = (res['items'] as List).map((x) => x['userId']).whereType<String>().where((id) => !_names.containsKey(id)).toSet();
    for (final id in ids) {
      try {
        final u = await api.get('/users/$id');
        _names[id] = u['username'];
      } catch (_) {
        _names[id] = id.substring(0, 8);
      }
    }
    return res;
  }

  String _change(Map r) {
    final b = r['before'] as Map?;
    final a = r['after'] as Map?;
    if (a == null) return '';
    final keys = a.keys.where((k) => k != 'id' && k != 'createdAt' && k != 'updatedAt');
    return keys.map((k) => b != null && b.containsKey(k) ? '$k: ${jsonEncode(b[k])} → ${jsonEncode(a[k])}' : '$k: ${jsonEncode(a[k])}').join('; ');
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    context.watch<SessionController>();
    const entities = ['user', 'distributor', 'shop', 'route', 'zone', 'depot', 'product', 'product_price', 'ledger_entry', 'setting', 'role', 'import'];
    void reload() => _table.currentState?.reload(page: 1);
    return Column(children: [
      PageHeader(title: s.t('nav.audit')),
      Expanded(
        child: PagedTable(
          key: _table,
          load: _load,
          filters: [
            SizedBox(
              width: 180,
              child: dropdown<String>(s.t('audit.record'), _entity, {for (final e in entities) e: e}, (v) {
                setState(() => _entity = v);
                reload();
              }, allowEmpty: true, emptyLabel: s.t('common.all')),
            ),
            SizedBox(width: 170, child: DateField(label: s.t('common.from'), value: _from, onChanged: (v) => setState(() { _from = v; reload(); }))),
            SizedBox(width: 170, child: DateField(label: s.t('common.to'), value: _to, onChanged: (v) => setState(() { _to = v; reload(); }))),
          ],
          columns: [
            Col(s.t('audit.when'), (r) => Ltr(Fmt.dateTime(r['at']))),
            Col(s.t('audit.who'), (r) => Ltr(_names[r['userId']] ?? '—')),
            Col(s.t('audit.action'), (r) => Ltr(r['action'])),
            Col(s.t('audit.record'), (r) => Ltr(r['entity'])),
            Col(s.t('audit.change'), (r) => SizedBox(width: 520, child: Ltr(_change(r)))),
          ],
        ),
      ),
    ]);
  }
}

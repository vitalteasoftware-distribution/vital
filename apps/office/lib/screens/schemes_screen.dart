import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../lookups.dart';
import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';

const _types = ['free_goods', 'percent', 'flat_per_outer', 'order_percent'];

class SchemesScreen extends StatefulWidget {
  const SchemesScreen({super.key});
  @override
  State<SchemesScreen> createState() => _SchemesScreenState();
}

class _SchemesScreenState extends State<SchemesScreen> {
  final _table = GlobalKey<PagedTableState>();

  String _ruleText(S s, Map r, List<Map<String, dynamic>> products, String lang) {
    final rule = r['rule'] as Map;
    String pname(String? id) => products.where((p) => p['id'] == id).map((p) => nameOf(p, lang)).firstOrNull ?? '';
    return switch (r['type']) {
      'free_goods' => '${rule['buyQty']} + ${rule['freeQty']} ${rule['freeProductId'] != null ? pname(rule['freeProductId']) : ''}',
      'percent' => '${rule['percent']}%',
      'flat_per_outer' => 'Rs ${rule['amount']} / ${s.t('unit.carton')}',
      _ => '${rule['percent']}% ≥ ${Fmt.money(rule['minOrderValue'])}',
    };
  }

  Future<void> _edit([Map<String, dynamic>? row]) async {
    final s = context.sRead;
    final lang = context.session.language;
    final l = context.read<Lookups>();
    final products = await l.products();
    if (!mounted) return;
    final rule = (row?['rule'] as Map?) ?? {};
    final code = TextEditingController(text: row?['code']);
    final en = TextEditingController(text: row?['nameEn']);
    final ur = TextEditingController(text: row?['nameUr']);
    final buy = TextEditingController(text: rule['buyQty']?.toString());
    final free = TextEditingController(text: rule['freeQty']?.toString());
    final pct = TextEditingController(text: rule['percent']?.toString());
    final amount = TextEditingController(text: rule['amount']?.toString());
    final minOrder = TextEditingController(text: rule['minOrderValue']?.toString());
    String type = row?['type'] ?? 'free_goods';
    String? freeProduct = rule['freeProductId'];
    String? start = row?['startDate'];
    String? end = row?['endDate'];
    var combinable = row?['combinable'] as bool? ?? true;
    var active = row?['active'] as bool? ?? true;
    final selProducts = <String>{...((row?['productIds'] as List?)?.cast<String>() ?? [])};
    final selZones = <String>{...((row?['zoneIds'] as List?)?.cast<String>() ?? [])};
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t(row == null ? 'scheme.add' : 'scheme.edit'),
        width: 720,
        fields: (c, set) => [
          pair(textField(c, code, s.t('common.code'), required: true, ltr: true), dropdown<String>(s.t('scheme.type'), type, {for (final t in _types) t: s.t('scheme.type.$t')}, (v) => set(() => type = v!))),
          pair(textField(c, en, s.t('common.nameEn'), required: true), textField(c, ur, s.t('common.nameUr'))),
          if (type == 'free_goods') ...[
            pair(textField(c, buy, s.t('scheme.buyQty'), required: true, number: true, integer: true), textField(c, free, s.t('scheme.freeQty'), required: true, number: true, integer: true)),
            dropdown<String>(s.t('scheme.freeProduct'), freeProduct, {for (final p in products) p['id'] as String: '${p['code']} · ${nameOf(p, lang)}'}, (v) => freeProduct = v, allowEmpty: true),
          ],
          if (type == 'percent') textField(c, pct, s.t('scheme.percent'), required: true, number: true),
          if (type == 'flat_per_outer') textField(c, amount, s.t('scheme.amount'), required: true, number: true),
          if (type == 'order_percent') pair(textField(c, minOrder, s.t('scheme.minOrder'), required: true, number: true), textField(c, pct, s.t('scheme.percent'), required: true, number: true)),
          pair(
            DateField(label: s.t('scheme.start'), value: start, required: true, onChanged: (v) => set(() => start = v)),
            DateField(label: s.t('scheme.end'), value: end, required: true, onChanged: (v) => set(() => end = v)),
          ),
          if (type != 'order_percent')
            InputDecorator(
              decoration: InputDecoration(labelText: s.t('scheme.products'), border: const OutlineInputBorder()),
              child: Wrap(spacing: 6, runSpacing: 4, children: [
                for (final p in products)
                  FilterChip(label: Text(p['code']), selected: selProducts.contains(p['id']), onSelected: (v) => set(() => v ? selProducts.add(p['id']) : selProducts.remove(p['id']))),
              ]),
            ),
          InputDecorator(
            decoration: InputDecoration(labelText: s.t('scheme.zones'), border: const OutlineInputBorder()),
            child: Wrap(spacing: 6, runSpacing: 4, children: [
              for (final z in l.zones)
                FilterChip(label: Text(nameOf(z, lang)), selected: selZones.contains(z['id']), onSelected: (v) => set(() => v ? selZones.add(z['id']) : selZones.remove(z['id']))),
            ]),
          ),
          SwitchListTile(title: Text(s.t('scheme.combinable')), value: combinable, onChanged: (v) => set(() => combinable = v)),
          SwitchListTile(title: Text(s.t('common.active')), value: active, onChanged: (v) => set(() => active = v)),
        ],
        save: () async {
          final rule = switch (type) {
            'free_goods' => {'buyQty': int.parse(buy.text), 'freeQty': int.parse(free.text), 'freeProductId': ?freeProduct},
            'percent' => {'percent': num.parse(pct.text)},
            'flat_per_outer' => {'amount': num.parse(amount.text)},
            _ => {'minOrderValue': num.parse(minOrder.text), 'percent': num.parse(pct.text)},
          };
          final body = {
            'code': code.text.trim(),
            'nameEn': en.text.trim(),
            'nameUr': textOrNull(ur),
            'type': type,
            'rule': rule,
            'startDate': start,
            'endDate': end,
            'combinable': combinable,
            'active': active,
            'productIds': type == 'order_percent' ? <String>[] : selProducts.toList(),
            'zoneIds': selZones.toList(),
          };
          return await context.guard(() => row == null ? context.api.post('/schemes', body) : context.api.patch('/schemes/${row['id']}', body)) != null;
        },
      ),
    );
    if (ok == true) _table.currentState?.reload();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final canManage = context.session.can('schemes.manage');
    return Column(children: [
      PageHeader(title: s.t('nav.schemes'), actions: [
        if (canManage) FilledButton.icon(onPressed: () => _edit(), icon: const Icon(Icons.add), label: Text(s.t('scheme.add'))),
      ]),
      Expanded(
        child: FutureBuilder(
          future: context.read<Lookups>().products(),
          builder: (context, snap) => !snap.hasData
              ? const Center(child: CircularProgressIndicator())
              : PagedTable(
                  key: _table,
                  load: (p, ps, q) => context.api.get('/schemes', {'page': p, 'pageSize': ps, 'q': q}),
                  onTap: canManage ? _edit : null,
                  columns: [
                    Col(s.t('common.code'), (r) => Ltr(r['code'])),
                    Col(s.t('common.name'), (r) => Text(nameOf(r, lang))),
                    Col(s.t('scheme.type'), (r) => Text(s.t('scheme.type.${r['type']}'))),
                    Col(s.t('scheme.rule'), (r) => Ltr(_ruleText(s, r, snap.data!, lang))),
                    Col(s.t('scheme.start'), (r) => Ltr(Fmt.date(r['startDate']))),
                    Col(s.t('scheme.end'), (r) => Ltr(Fmt.date(r['endDate']))),
                    Col(s.t('scheme.combinable'), (r) => Icon(r['combinable'] == true ? Icons.check : Icons.close, size: 18)),
                    Col(s.t('common.status'), (r) => StatusChip(s.t(r['active'] == true ? 'common.active' : 'common.inactive'), color: r['active'] == true ? Colors.green : Colors.grey)),
                  ],
                ),
        ),
      ),
    ]);
  }
}

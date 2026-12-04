import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../lookups.dart';
import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';

/// Office view of the morning deposit plans: what money and orders to expect today, by depot.
class PlansScreen extends StatefulWidget {
  const PlansScreen({super.key});
  @override
  State<PlansScreen> createState() => _PlansScreenState();
}

class _PlansScreenState extends State<PlansScreen> {
  final _table = GlobalKey<PagedTableState>();
  String? _date = Fmt.apiDate(DateTime.now());
  String? _depot;
  Map<String, dynamic>? _totals;

  Color _color(String st) => switch (st) {
        'verified' => Colors.green,
        'deposited' || 'planned' => Colors.blue,
        'short' => Colors.orange,
        'missed' => Colors.red,
        _ => Colors.grey,
      };

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final l = context.read<Lookups>();
    final t = _totals;
    return Column(children: [
      PageHeader(title: s.t('plan.title')),
      if (t != null)
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 12),
          child: Wrap(spacing: 16, runSpacing: 8, children: [
            for (final (k, v) in [
              ('plan.totals', s.t('plan.totals', {'planned': t['planned'], 'total': t['distributors']})),
              ('plan.planned', Fmt.money(t['plannedAmount'])),
              ('plan.deposited', Fmt.money(t['deposited'])),
              ('plan.verified', Fmt.money(t['verified'])),
              ('plan.demand', '${t['demandOuter']} ${s.t('qty.outer')}'),
            ])
              Card(child: Padding(padding: const EdgeInsets.all(12), child: k == 'plan.totals' ? Text(v) : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(s.t(k), style: Theme.of(context).textTheme.labelSmall), Ltr(v, style: Theme.of(context).textTheme.titleMedium)]))),
          ]),
        ),
      Expanded(
        child: PagedTable(
          key: _table,
          load: (_, _, q) async {
            final r = await context.api.get('/deposit-plans', {'date': _date});
            if (mounted) setState(() => _totals = (r['totals'] as Map).cast());
            final lines = (r['lines'] as List).cast<Map<String, dynamic>>();
            return lines
                .where((x) => _depot == null || x['depotId'] == _depot)
                .where((x) => q.isEmpty || '${x['code']} ${x['name']} ${x['soName']}'.toLowerCase().contains(q.toLowerCase()))
                .toList();
          },
          filters: [
            SizedBox(width: 180, child: DateField(label: s.t('plan.date'), value: _date, onChanged: (v) {
              setState(() => _date = v);
              _table.currentState?.reload();
            })),
            SizedBox(
              width: 220,
              child: dropdown<String>(s.t('common.depot'), _depot, {for (final d in l.depots) d['id'] as String: nameOf(d, lang)}, (v) {
                setState(() => _depot = v);
                _table.currentState?.reload();
              }, allowEmpty: true, emptyLabel: s.t('common.all')),
            ),
          ],
          columns: [
            Col(s.t('shop.distributor'), (r) => Text('${r['code']} · ${lang == 'ur' && r['nameUr'] != null ? r['nameUr'] : r['name']}')),
            Col(s.t('dist.so'), (r) => Text(r['soName'] ?? '—')),
            Col(s.t('common.depot'), (r) => Text(l.depotName(r['depotId'], lang))),
            Col(s.t('plan.planned'), (r) => Ltr(r['lineId'] == null ? '—' : Fmt.money(r['plannedAmount'])), numeric: true),
            Col(s.t('plan.deposited'), (r) => Ltr(Fmt.money(r['deposited'])), numeric: true),
            Col(s.t('plan.verified'), (r) => Ltr(Fmt.money(r['verified'])), numeric: true),
            Col(s.t('plan.demand'), (r) => Ltr('${(r['demand'] as List).fold<num>(0, (a, x) => a + x['qtyOuter'])}'), numeric: true),
            Col(s.t('order.no'), (r) => Ltr(r['orderNo'] ?? '')),
            Col(s.t('common.status'), (r) => StatusChip(s.t('plan.status.${r['status']}'), color: _color(r['status']))),
            Col(s.t('plan.missedReason'), (r) => SizedBox(width: 200, child: Text(r['missedReason'] ?? ''))),
          ],
        ),
      ),
    ]);
  }
}

import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../widgets/common.dart';
import '../widgets/form_dialog.dart';

const _reports = [
  'primary-sales', 'secondary-sales', 'receivables', 'collections', 'deposit-plan', 'in-transit', 'shop-ageing',
  'field-activity', 'booked-delivered', 'day-closing', 'discounts', 'shop-returns', 'targets',
];
const _ranged = {'primary-sales', 'secondary-sales', 'collections', 'deposit-plan', 'field-activity', 'booked-delivered', 'day-closing', 'discounts', 'shop-returns'};
const _secondaryGroups = ['distributor', 'salesman', 'route', 'shop', 'zone', 'day'];
/// Reports served outside /reports.
String _path(String r) => r == 'deposit-plan' ? '/deposit-plans/report' : '/reports/$r';
const _groups = ['distributor', 'product', 'zone', 'so', 'depot', 'day', 'month'];

class ReportsScreen extends StatefulWidget {
  const ReportsScreen({super.key});
  @override
  State<ReportsScreen> createState() => _ReportsScreenState();
}

class _ReportsScreenState extends State<ReportsScreen> {
  String _report = 'primary-sales';
  String _group = 'distributor';
  String? _from = Fmt.apiDate(DateTime(DateTime.now().year, DateTime.now().month, 1));
  String? _to = Fmt.apiDate(DateTime.now());
  Map<String, dynamic>? _data;
  bool _busy = false;

  String _by = 'distributor';
  String _level = 'distributor';
  Map<String, dynamic> get _query => {
        if (_ranged.contains(_report)) ...{'from': _from, 'to': _to},
        if (_report == 'primary-sales') 'groupBy': _group,
        if (_report == 'secondary-sales') 'by': _by,
        if (_report == 'targets') ...{'month': (_to ?? Fmt.apiDate(DateTime.now())).substring(0, 7), 'level': _level},
      };

  Future<void> _run() async {
    setState(() => _busy = true);
    final r = await context.guard(() => context.api.get(_path(_report), _query));
    if (mounted) {
      setState(() {
        _busy = false;
        _data = r;
      });
    }
  }

  Future<void> _excel() async {
    final lang = context.session.language;
    final bytes = await context.guard(() => context.api.getBytes(Uri(path: _path(_report), queryParameters: {..._query.map((k, v) => MapEntry(k, '$v')), 'format': 'xlsx', 'lang': lang}).toString()));
    if (bytes == null || !mounted || kIsWeb) return;
    final name = 'vital-tea-$_report.xlsx';
    final loc = await getSaveLocation(suggestedName: name, acceptedTypeGroups: const [XTypeGroup(label: 'Excel', extensions: ['xlsx'])]);
    if (loc == null) return;
    await XFile.fromData(bytes, name: name).saveTo(loc.path);
    if (mounted) context.toast(context.tr('report.saved'));
  }

  String _cell(dynamic v, String? type, S s) => switch (type) {
        _ when v == null => '—',
        'money' => Fmt.money(v as num, symbol: false),
        'kg' => (v as num).toStringAsFixed(2),
        'date' => Fmt.date('$v'),
        _ => '$v',
      };

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final d = _data;
    final cols = (d?['columns'] as List?)?.cast<Map>() ?? [];
    String label(Map c) => c['key'] == 'label' && _report == 'primary-sales'
        ? s.t('group.$_group')
        : c['key'] == 'label' && _report == 'secondary-sales'
            ? s.t('group.$_by')
            : c['key'] == 'label' && _report == 'targets'
                ? s.t('tg.level.$_level')
                : (lang == 'ur' ? c['ur'] : c['en']) as String;
    String rowLabel(Map r, Map c) {
      if (c['key'] == 'label') return lang == 'ur' ? (r['labelUr'] ?? r['label']) : r['label'];
      if (c['key'] == 'name') return lang == 'ur' ? (r['nameUr'] ?? r['name']) : r['name'];
      if (c['key'] == 'method') return s.t('method.${r['method']}');
      if (c['key'] == 'kind') return s.t('nav.${r['kind'] == 'transfer' ? 'transfers' : 'dispatches'}');
      return _cell(r[c['key']], c['type'], s);
    }

    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      PageHeader(title: s.t('nav.reports'), actions: [
        if (d != null) OutlinedButton.icon(onPressed: _excel, icon: const Icon(Icons.table_view), label: Text(s.t('common.excel'))),
      ]),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 24),
        child: Wrap(spacing: 12, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
          SizedBox(width: 280, child: dropdown<String>(s.t('report.pick'), _report, {for (final r in _reports) r: s.t('report.$r')}, (v) => setState(() {
                _report = v!;
                _data = null;
              }))),
          if (_report == 'primary-sales')
            SizedBox(width: 200, child: dropdown<String>(s.t('report.groupBy'), _group, {for (final g in _groups) g: s.t('group.$g')}, (v) => setState(() => _group = v!))),
          if (_report == 'secondary-sales')
            SizedBox(width: 200, child: dropdown<String>(s.t('report.groupBy'), _by, {for (final g in _secondaryGroups) g: s.t('group.$g')}, (v) => setState(() => _by = v!))),
          if (_report == 'targets') ...[
            SizedBox(width: 200, child: dropdown<String>(s.t('tg.level'), _level, {for (final l in ['company', 'zone', 'so', 'distributor', 'salesman']) l: s.t('tg.level.$l')}, (v) => setState(() => _level = v!))),
            SizedBox(width: 170, child: DateField(label: s.t('tg.month'), value: _to, onChanged: (v) => setState(() => _to = v))),
          ],
          if (_ranged.contains(_report)) ...[
            SizedBox(width: 170, child: DateField(label: s.t('common.from'), value: _from, onChanged: (v) => setState(() => _from = v))),
            SizedBox(width: 170, child: DateField(label: s.t('common.to'), value: _to, onChanged: (v) => setState(() => _to = v))),
          ],
          FilledButton.icon(onPressed: _busy ? null : _run, icon: const Icon(Icons.play_arrow), label: Text(s.t('report.run'))),
        ]),
      ),
      const SizedBox(height: 12),
      if (_busy) const LinearProgressIndicator(),
      if (d != null)
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(lang == 'ur' ? d['title']['ur'] : d['title']['en'], style: Theme.of(context).textTheme.titleMedium),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: DataTable(
                  headingTextStyle: const TextStyle(fontWeight: FontWeight.w600),
                  columns: [for (final c in cols) DataColumn(label: Text(label(c)), numeric: c['type'] != null && c['type'] != 'date')],
                  rows: [
                    for (final r in (d['rows'] as List).cast<Map>()) DataRow(cells: [for (final c in cols) DataCell(Ltr(rowLabel(r, c)))]),
                    if (d['totals'] != null)
                      DataRow(color: WidgetStatePropertyAll(Theme.of(context).colorScheme.surfaceContainerHighest), cells: [
                        for (final (i, c) in cols.indexed)
                          DataCell(Ltr(i == 0 ? s.t('common.total') : (d['totals'] as Map).containsKey(c['key']) ? _cell(d['totals'][c['key']], c['type'], s) : '',
                              style: const TextStyle(fontWeight: FontWeight.bold))),
                      ]),
                  ],
                ),
              ),
            ]),
          ),
        ),
    ]);
  }
}

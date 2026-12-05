import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../lookups.dart';
import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/phase2.dart';

String _kg(num? v) => '${(v ?? 0).toStringAsFixed(1)} kg';
String _rs(num? v) => Fmt.money(v ?? 0, symbol: false);
String _pct(num? v) => v == null ? '—' : '${v.toStringAsFixed(1)}%';
String _who(Map? u, String lang) => u == null ? '' : nameOf(u, lang, en: 'fullName', ur: 'fullNameUr');
String monthOf(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}';

/// Loads data once; [reload] runs it again.
class Load<T> extends StatefulWidget {
  const Load({super.key, required this.load, required this.builder});
  final Future<T> Function() load;
  final Widget Function(BuildContext context, T data, VoidCallback reload) builder;
  @override
  State<Load<T>> createState() => _LoadState<T>();
}

class _LoadState<T> extends State<Load<T>> {
  late Future<T> _f = widget.load();
  @override
  void didUpdateWidget(covariant Load<T> old) {
    super.didUpdateWidget(old);
    if (old.key != widget.key) _f = widget.load();
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<T>(
        future: _f,
        builder: (context, snap) {
          if (snap.hasError) return Center(child: Text(snap.error is ApiException ? (snap.error as ApiException).message : '${snap.error}'));
          if (!snap.hasData) return const Center(child: CircularProgressIndicator());
          return widget.builder(context, snap.data as T, () => setState(() => _f = widget.load()));
        },
      );
}

Widget _card(BuildContext context, String title, Widget child, {double? width}) => SizedBox(
      width: width,
      child: Card(
        margin: EdgeInsets.zero,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: Theme.of(context).textTheme.titleSmall?.copyWith(color: Theme.of(context).colorScheme.primary)),
            const SizedBox(height: 8),
            child,
          ]),
        ),
      ),
    );

Widget _stat(BuildContext context, String label, String value, {String? sub, Color? color}) => Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label, style: Theme.of(context).textTheme.labelMedium),
        Ltr(value, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700, color: color)),
        if (sub != null) Text(sub, style: Theme.of(context).textTheme.bodySmall),
      ]),
    );

/// A bar showing % of target (capped at the card width; over 100% is green).
Widget pctBar(BuildContext context, num? pct) {
  final p = ((pct ?? 0) / 100).clamp(0.0, 1.0).toDouble();
  final color = pct == null ? Colors.grey : pct >= 100 ? Colors.green : pct >= 70 ? Colors.orange : Colors.red;
  return ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: p, minHeight: 8, color: color, backgroundColor: color.withValues(alpha: 0.15)));
}

// =================================================================== Dashboard
class DashboardScreen extends StatelessWidget {
  const DashboardScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    return Load<Map>(
      load: () async => await context.api.get('/dashboard') as Map,
      builder: (context, d, reload) {
        final al = d['alerts'] as Map;
        Widget period(String key, Map p) => _card(
              context,
              s.t(key),
              Wrap(spacing: 32, runSpacing: 8, children: [
                _stat(context, s.t('dash.primary'), _kg(p['primary']['kg']), sub: 'Rs ${_rs(p['primary']['amount'])}'),
                _stat(context, s.t('dash.secondary'), _kg(p['secondary']['kg']), sub: 'Rs ${_rs(p['secondary']['amount'])}'),
                _stat(context, s.t('dash.received'), 'Rs ${_rs(p['received'])}'),
              ]),
              width: 520,
            );
        Widget distList(String key, List rows) => _card(
              context,
              s.t(key),
              Column(children: [
                for (final r in rows.cast<Map>())
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 3),
                    child: Row(children: [
                      SizedBox(width: 220, child: Text('${r['code']} · ${lang == 'ur' ? (r['nameUr'] ?? r['name']) : r['name']}', overflow: TextOverflow.ellipsis)),
                      Expanded(child: pctBar(context, r['pctKg'])),
                      SizedBox(width: 150, child: Ltr('${_kg(r['achievedKg'])}  ${_pct(r['pctKg'])}', align: TextAlign.end)),
                    ]),
                  ),
                if (rows.isEmpty) Text(s.t('common.noData')),
              ]),
              width: 640,
            );
        final alerts = <Widget>[
          if ((al['bouncedCheques'] as List).isNotEmpty)
            ExpansionTile(
              leading: const Icon(Icons.money_off, color: Colors.red),
              title: Text('${s.t('alert.bounced')} (${(al['bouncedCheques'] as List).length})'),
              children: [for (final b in (al['bouncedCheques'] as List).cast<Map>()) ListTile(dense: true, title: Text('${b['code']} · ${b['name']}'), subtitle: Ltr('${b['ref']}'), trailing: Ltr(_rs(b['amount'])))],
            ),
          if ((al['overLimit'] as List).isNotEmpty)
            ExpansionTile(
              leading: const Icon(Icons.warning_amber, color: Colors.orange),
              title: Text('${s.t('alert.overLimit')} (${(al['overLimit'] as List).length})'),
              children: [for (final b in (al['overLimit'] as List).cast<Map>()) ListTile(dense: true, title: Text('${b['code']} · ${b['name']}'), trailing: Ltr('${_rs(b['balance'])} / ${_rs(b['limit'])}'))],
            ),
          if ((al['largeShortages'] as List).isNotEmpty)
            ExpansionTile(
              leading: const Icon(Icons.report, color: Colors.red),
              title: Text('${s.t('alert.shortages')} (${(al['largeShortages'] as List).length})'),
              children: [for (final b in (al['largeShortages'] as List).cast<Map>()) ListTile(dense: true, title: Text('${b['salesman']} · ${Fmt.date(b['date'])}'), trailing: Ltr('${_rs(b['cashDiff'])} / ${_rs(b['stockValue'])}'))],
            ),
          if ((al['unsyncedPhones'] as List).isNotEmpty)
            ExpansionTile(
              leading: const Icon(Icons.sync_problem, color: Colors.orange),
              title: Text('${s.t('alert.unsynced')} (${(al['unsyncedPhones'] as List).length})'),
              children: [for (final b in (al['unsyncedPhones'] as List).cast<Map>()) ListTile(dense: true, title: Text('${b['name']}'), trailing: Ltr(b['lastSync'] == null ? s.t('mon.never') : Fmt.dateTime(b['lastSync'])))],
            ),
          if ((al['overdueTickets'] as num) > 0) ListTile(leading: const Icon(Icons.support_agent, color: Colors.orange), title: Text(s.t('alert.tickets', {'n': al['overdueTickets']}))),
          if ((al['missingReports'] as num) > 0) ListTile(leading: const Icon(Icons.assignment_late, color: Colors.orange), title: Text(s.t('alert.reports', {'n': al['missingReports']}))),
        ];
        final zones = d['zones'] as Map;
        final st = d['stockKg'] as Map;
        return ListView(padding: const EdgeInsets.fromLTRB(24, 0, 24, 24), children: [
          PageHeader(title: s.t('nav.dashboard'), actions: [IconButton(tooltip: s.t('common.refresh'), onPressed: reload, icon: const Icon(Icons.refresh))]),
          Wrap(spacing: 16, runSpacing: 16, children: [
            period('dash.today', d['today'] as Map),
            period('dash.mtd', d['mtd'] as Map),
            _card(
              context,
              s.t('dash.outstanding'),
              _stat(context, '', 'Rs ${_rs(d['outstanding'])}', sub: s.t('dash.overLimit', {'n': d['overLimit']}), color: (d['overLimit'] as num) > 0 ? Colors.red.shade700 : null),
              width: 260,
            ),
            _card(
              context,
              s.t('dash.stock'),
              Wrap(spacing: 24, children: [
                for (final k in ['central', 'depots', 'transit', 'distributors', 'vehicles']) _stat(context, s.t('dash.$k'), _kg(st[k])),
              ]),
              width: 520,
            ),
            _card(
              context,
              '${s.t('dash.zones')} · ${s.t('tg.daysLeft', {'n': zones['daysLeft']})}',
              Column(children: [
                for (final z in (zones['rows'] as List).cast<Map>())
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(children: [
                      SizedBox(width: 140, child: Text(lang == 'ur' ? (z['nameUr'] ?? z['name']) : z['name'])),
                      Expanded(child: pctBar(context, z['pctKg'])),
                      SizedBox(width: 230, child: Ltr('${_kg(z['achievedKg'])} / ${_kg(z['targetKg'])}  ${_pct(z['pctKg'])}', align: TextAlign.end)),
                    ]),
                  ),
              ]),
              width: 640,
            ),
            _card(context, s.t('dash.alerts'), alerts.isEmpty ? Text(s.t('alert.none')) : Column(children: alerts), width: 640),
            distList('dash.top', d['top'] as List),
            if ((d['bottom'] as List).isNotEmpty) distList('dash.bottom', d['bottom'] as List),
          ]),
        ]);
      },
    );
  }
}

// =================================================================== Targets
class TargetsScreen extends StatefulWidget {
  const TargetsScreen({super.key});
  @override
  State<TargetsScreen> createState() => _TargetsScreenState();
}

class _TargetsScreenState extends State<TargetsScreen> {
  String _month = monthOf(DateTime.now());
  String _level = 'distributor';
  int _v = 0;

  List<String> get _months {
    final n = DateTime.now();
    return [for (var i = -6; i <= 2; i++) monthOf(DateTime(n.year, n.month + i))];
  }

  Future<void> _edit(Map data) async {
    final s = context.sRead;
    final lang = context.session.language;
    final rows = (data['rows'] as List).cast<Map>();
    final kg = {for (final r in rows) r['refId']: TextEditingController(text: r['derived'] == true ? '0' : '${r['targetKg']}')};
    final rs = {for (final r in rows) r['refId']: TextEditingController(text: r['derived'] == true ? '0' : '${r['targetAmount']}')};
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: '${s.t('tg.edit')} · ${s.t('tg.level.$_level')} · $_month',
        width: 720,
        fields: (c, set) => [
          if (_level != 'distributor' && _level != 'salesman') Text(s.t('tg.clearHint'), style: Theme.of(c).textTheme.bodySmall),
          for (final r in rows)
            Row(children: [
              Expanded(flex: 3, child: Text('${r['code']} · ${lang == 'ur' ? (r['nameUr'] ?? r['name']) : r['name']}')),
              const SizedBox(width: 8),
              Expanded(flex: 2, child: textField(c, kg[r['refId']]!, s.t('tg.targetKg'), number: true)),
              const SizedBox(width: 8),
              Expanded(flex: 2, child: textField(c, rs[r['refId']]!, s.t('tg.targetRs'), number: true)),
            ]),
        ],
        save: () async =>
            await context.guard(() => context.api.put('/targets', {
                  'month': _month,
                  'level': _level,
                  'lines': [for (final r in rows) {'refId': r['refId'], 'kg': num.tryParse(kg[r['refId']]!.text) ?? 0, 'amount': num.tryParse(rs[r['refId']]!.text) ?? 0}],
                })) !=
            null,
      ),
    );
    if (ok == true) setState(() => _v++);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final canEdit = context.session.can('targets.manage');
    return Load<Map>(
      key: ValueKey('$_month$_level$_v'),
      load: () async => await context.api.get('/targets', {'month': _month, 'level': _level}) as Map,
      builder: (context, d, reload) {
        final rows = [...(d['rows'] as List).cast<Map>()]..sort((a, b) => (a['rank'] as num).compareTo(b['rank'] as num));
        final t = d['totals'] as Map;
        return ListView(padding: const EdgeInsets.fromLTRB(24, 0, 24, 24), children: [
          PageHeader(title: s.t('nav.targets'), actions: [
            if (canEdit && rows.isNotEmpty) FilledButton.icon(onPressed: () => _edit(d), icon: const Icon(Icons.edit), label: Text(s.t('tg.edit'))),
          ]),
          Wrap(spacing: 12, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
            SizedBox(width: 160, child: dropdown<String>(s.t('tg.month'), _month, {for (final m in _months) m: m}, (v) => setState(() => _month = v!))),
            SegmentedButton<String>(
              segments: [for (final l in ['company', 'zone', 'so', 'distributor', 'salesman']) ButtonSegment(value: l, label: Text(s.t('tg.level.$l')))],
              selected: {_level},
              onSelectionChanged: (v) => setState(() => _level = v.first),
            ),
            Text(s.t('tg.daysLeft', {'n': d['daysLeft']})),
          ]),
          const SizedBox(height: 12),
          _card(
            context,
            s.t('common.total'),
            Row(children: [
              Expanded(child: pctBar(context, t['pctKg'])),
              const SizedBox(width: 16),
              Ltr('${_kg(t['achievedKg'])} / ${_kg(t['targetKg'])}  ${_pct(t['pctKg'])}   ·   Rs ${_rs(t['achievedAmount'])} / ${_rs(t['targetAmount'])}'),
            ]),
          ),
          const SizedBox(height: 12),
          simpleTable(
            [s.t('tg.rank'), s.t('common.name'), s.t('tg.targetKg'), s.t('tg.achievedKg'), s.t('tg.pct'), '', s.t('tg.targetRs'), s.t('tg.achievedRs'), s.t('tg.perDay')],
            [
              for (final r in rows)
                [
                  Ltr('${r['rank']}'),
                  Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.center, children: [
                    Text('${r['code']} · ${lang == 'ur' ? (r['nameUr'] ?? r['name']) : r['name']}'),
                    if (r['derived'] == true) Text(s.t('tg.derived'), style: Theme.of(context).textTheme.bodySmall),
                  ]),
                  Ltr((r['targetKg'] as num).toStringAsFixed(1)),
                  Ltr((r['achievedKg'] as num).toStringAsFixed(1)),
                  Ltr(_pct(r['pctKg'])),
                  SizedBox(width: 120, child: pctBar(context, r['pctKg'])),
                  Ltr(_rs(r['targetAmount'])),
                  Ltr(_rs(r['achievedAmount'])),
                  Ltr((r['requiredKgPerDay'] as num).toStringAsFixed(1)),
                ],
            ],
            numeric: {0, 2, 3, 4, 6, 7, 8},
          ),
        ]);
      },
    );
  }
}

// =================================================================== Daily reports (ZM / Owner)
class DailyReportsScreen extends StatefulWidget {
  const DailyReportsScreen({super.key});
  @override
  State<DailyReportsScreen> createState() => _DailyReportsScreenState();
}

class _DailyReportsScreenState extends State<DailyReportsScreen> {
  String? _date = Fmt.apiDate(DateTime.now());
  int _v = 0;

  Color _color(String st) => st == 'submitted' ? Colors.green : st == 'missing' ? Colors.red : Colors.grey;

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    return Load<Map>(
      key: ValueKey('$_date$_v'),
      load: () async => await context.api.get('/daily-reports', {'date': _date}) as Map,
      builder: (context, d, reload) {
        final rows = (d['rows'] as List).cast<Map>();
        final t = d['totals'] as Map;
        return ListView(padding: const EdgeInsets.fromLTRB(24, 0, 24, 24), children: [
          PageHeader(title: s.t('nav.dailyReports'), actions: [IconButton(onPressed: reload, icon: const Icon(Icons.refresh))]),
          Wrap(spacing: 16, crossAxisAlignment: WrapCrossAlignment.center, children: [
            SizedBox(width: 180, child: DateField(label: s.t('common.date'), value: _date, onChanged: (v) => setState(() => _date = v))),
            Text(s.t('dr.sent', {'n': d['submitted'], 't': rows.length})),
            Ltr('${_kg(t['kg'])} · Rs ${_rs(t['sold'])} · ${s.t('dr.collected')} ${_rs(t['collected'])}'),
          ]),
          const SizedBox(height: 12),
          simpleTable(
            ['SO', s.t('user.zone'), s.t('common.status'), s.t('dr.kg'), s.t('dr.sold'), s.t('dr.collected'), s.t('dr.visited'), s.t('dr.productive'), s.t('dr.missed'), s.t('dr.remarks'), ''],
            [
              for (final r in rows)
                [
                  Text(_who(r['so'], lang)),
                  Text(r['zone'] == null ? '' : nameOf(r['zone'], lang)),
                  StatusChip(s.t('dr.status.${r['status']}'), color: _color(r['status'])),
                  Ltr((r['totals']['kg'] as num).toStringAsFixed(1)),
                  Ltr(_rs(r['totals']['sold'])),
                  Ltr(_rs(r['totals']['collected'])),
                  Ltr('${r['totals']['visited']}'),
                  Ltr('${r['totals']['productive']}'),
                  Ltr('${r['totals']['missed']}'),
                  SizedBox(width: 260, child: Text(r['remarks'] ?? '', maxLines: 2, overflow: TextOverflow.ellipsis)),
                  TextButton(
                    onPressed: () async {
                      await Navigator.push(context, MaterialPageRoute(builder: (_) => Provider.value(value: context.read<Lookups>(), child: SoReportScreen(date: _date!, soUserId: r['so']['id']))));
                      setState(() => _v++);
                    },
                    child: Text(s.t('common.view')),
                  ),
                ],
            ],
            numeric: {3, 4, 5, 6, 7, 8},
          ),
        ]);
      },
    );
  }
}

/// One SO's report with per-distributor and per-salesman detail; the ZM comments here.
class SoReportScreen extends StatefulWidget {
  const SoReportScreen({super.key, required this.date, required this.soUserId});
  final String date;
  final String soUserId;
  @override
  State<SoReportScreen> createState() => _SoReportScreenState();
}

class _SoReportScreenState extends State<SoReportScreen> {
  int _v = 0;
  final _comment = TextEditingController();

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final canComment = context.session.can('dailyreports.comment');
    return Scaffold(
      appBar: AppBar(title: Text('${s.t('dr.title')} · ${Fmt.date(widget.date)}')),
      body: Load<Map>(
        key: ValueKey(_v),
        load: () async => await context.api.get('/daily-reports/detail', {'date': widget.date, 'soUserId': widget.soUserId}) as Map,
        builder: (context, d, reload) {
          final rep = d['report'] as Map?;
          final f = d['figures'] as Map;
          final t = f['totals'] as Map;
          final cols = ['kg', 'sold', 'cashSale', 'recovery', 'collected', 'credit', 'visited', 'productive', 'missed', 'offRoute', 'newShops', 'returns', 'bookings'];
          String v(Map m, String k) => switch (k) {
                'kg' => (m['kg'] as num).toStringAsFixed(1),
                'credit' => _rs(m['creditGiven']),
                'visited' || 'productive' || 'missed' || 'offRoute' || 'newShops' || 'bookings' => '${m[k]}',
                _ => _rs(m[k]),
              };
          return ListView(padding: const EdgeInsets.all(24), children: [
            Wrap(spacing: 32, runSpacing: 12, children: [
              kv(context, 'SO', _who(d['so'], lang)),
              kv(context, s.t('common.status'), rep == null ? s.t('dr.status.missing') : s.t('dr.sentAt', {'t': Fmt.dateTime(rep['submittedAt'])})),
              kv(context, s.t('dr.kg'), _kg(t['kg']), ltr: true, bold: true),
              kv(context, s.t('dr.sold'), _rs(t['sold']), ltr: true, bold: true),
              kv(context, s.t('dr.collected'), _rs(t['collected']), ltr: true),
              kv(context, s.t('dr.planned'), _rs(t['plannedDeposit']), ltr: true),
              kv(context, s.t('dr.deposited'), _rs(t['actualDeposit']), ltr: true),
              kv(context, s.t('dr.closingStock'), _kg(t['closingStockKg']), ltr: true),
            ]),
            if (rep?['remarks'] != null) ...[
              const SizedBox(height: 16),
              _card(context, s.t('dr.remarks'), Text(rep!['remarks'])),
            ],
            const SizedBox(height: 16),
            for (final dist in (f['distributors'] as List).cast<Map>()) ...[
              Text('${dist['code']} · ${nameOf(dist, lang, en: 'name', ur: 'nameUr')}', style: Theme.of(context).textTheme.titleMedium),
              Text('${s.t('dr.planned')} ${_rs(dist['plannedDeposit'])} · ${s.t('dr.deposited')} ${_rs(dist['actualDeposit'])} · ${s.t('dr.closingStock')} ${_kg(dist['closingStockKg'])}'),
              simpleTable(
                [s.t('rcpt.salesman'), s.t('sm.route'), for (final c in cols) s.t('dr.$c'), s.t('dr.unsettled')],
                [
                  for (final sm in (dist['salesmen'] as List).cast<Map>())
                    [Text(_who({'fullName': sm['name'], 'fullNameUr': sm['nameUr']}, lang)), Text(sm['routes'] ?? ''), for (final c in cols) Ltr(v(sm, c)), Ltr('${sm['unsettledDays']}')],
                  [Text(s.t('common.total'), style: const TextStyle(fontWeight: FontWeight.bold)), const Text(''), for (final c in cols) Ltr(v({...dist['totals'], 'creditGiven': dist['totals']['creditGiven']}, c), style: const TextStyle(fontWeight: FontWeight.bold)), const Text('')],
                ],
                numeric: {for (var i = 2; i < cols.length + 3; i++) i},
              ),
              const SizedBox(height: 16),
            ],
            if (rep?['zmComment'] != null) _card(context, s.t('dr.comment'), Text(rep!['zmComment'])),
            if (rep != null && rep['zmComment'] == null && canComment)
              Row(children: [
                Expanded(child: TextField(controller: _comment, maxLines: 2, decoration: InputDecoration(labelText: s.t('dr.comment'), border: const OutlineInputBorder()))),
                const SizedBox(width: 12),
                FilledButton(
                  onPressed: () async {
                    if (_comment.text.trim().isEmpty) return;
                    final r = await context.guard(() => context.api.post('/daily-reports/${rep['id']}/comment', {'comment': _comment.text.trim()}));
                    if (r != null) setState(() => _v++);
                  },
                  child: Text(s.t('dr.addComment')),
                ),
              ]),
          ]);
        },
      ),
    );
  }
}

// =================================================================== Help desk
class HelpDeskScreen extends StatefulWidget {
  const HelpDeskScreen({super.key});
  @override
  State<HelpDeskScreen> createState() => _HelpDeskScreenState();
}

class _HelpDeskScreenState extends State<HelpDeskScreen> {
  String _status = 'open,in_progress';
  String? _selected;
  int _v = 0;

  Color _color(String st) => switch (st) { 'open' => Colors.red, 'in_progress' => Colors.orange, 'resolved' => Colors.green, _ => Colors.grey };

  Future<void> _new() async {
    final s = context.sRead;
    String? cat = 'other';
    final subject = TextEditingController(), body = TextEditingController();
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t('tk.new'),
        fields: (c, set) => [
          dropdown<String>(s.t('tk.category'), cat, {for (final k in ['login', 'balance', 'sync', 'order', 'printer', 'app_error', 'other']) k: s.t('tk.cat.$k')}, (v) => set(() => cat = v), required: true),
          textField(c, subject, s.t('tk.subject'), required: true),
          textField(c, body, s.t('tk.description'), required: true),
        ],
        save: () async =>
            await context.guard(() => context.api.post('/tickets', {'category': cat, 'subject': subject.text, 'description': body.text, 'context': {'platform': 'windows', 'appVersion': '1.0.0'}})) != null,
      ),
    );
    if (ok == true) setState(() => _v++);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      PageHeader(title: s.t('nav.helpdesk'), actions: [
        FilledButton.icon(onPressed: _new, icon: const Icon(Icons.add), label: Text(s.t('tk.new'))),
      ]),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 24),
        child: SegmentedButton<String>(
          segments: [
            ButtonSegment(value: 'open,in_progress', label: Text('${s.t('tk.status.open')} / ${s.t('tk.status.in_progress')}')),
            ButtonSegment(value: 'resolved', label: Text(s.t('tk.status.resolved'))),
            ButtonSegment(value: 'closed', label: Text(s.t('tk.status.closed'))),
          ],
          selected: {_status},
          onSelectionChanged: (v) => setState(() => (_status = v.first, _selected = null)),
        ),
      ),
      const SizedBox(height: 8),
      Expanded(
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(
            width: 420,
            child: Load<Map>(
              key: ValueKey('$_status$_v'),
              load: () async => await context.api.get('/tickets', {'status': _status}) as Map,
              builder: (context, d, reload) {
                final items = (d['items'] as List).cast<Map>();
                if (items.isEmpty) return Center(child: Text(s.t('common.noData')));
                return ListView(children: [
                  for (final t in items)
                    ListTile(
                      selected: t['id'] == _selected,
                      leading: Icon(Icons.support_agent, color: _color(t['status'])),
                      title: Text('${t['ticketNo']} · ${t['subject']}', overflow: TextOverflow.ellipsis),
                      subtitle: Text('${s.t('tk.cat.${t['category']}')} · ${_who(t['user'], lang)} · ${Fmt.dateTime(t['createdAt'])}'),
                      trailing: t['overdue'] == true ? StatusChip(s.t('tk.overdue'), color: Colors.red) : StatusChip(s.t('tk.status.${t['status']}'), color: _color(t['status'])),
                      onTap: () => setState(() => _selected = t['id']),
                    ),
                ]);
              },
            ),
          ),
          const VerticalDivider(width: 1),
          Expanded(child: _selected == null ? const SizedBox() : TicketView(key: ValueKey('$_selected$_v'), id: _selected!, onChanged: () => setState(() => _v++))),
        ]),
      ),
    ]);
  }
}

class TicketView extends StatefulWidget {
  const TicketView({super.key, required this.id, required this.onChanged});
  final String id;
  final VoidCallback onChanged;
  @override
  State<TicketView> createState() => _TicketViewState();
}

class _TicketViewState extends State<TicketView> {
  final _reply = TextEditingController();
  int _v = 0;

  Future<void> _send(String? status) async {
    if (_reply.text.trim().isEmpty && status == null) return;
    final r = await context.guard(() => context.api.post('/tickets/${widget.id}/reply', {if (_reply.text.trim().isNotEmpty) 'body': _reply.text.trim(), 'status': ?status}));
    if (r != null) {
      _reply.clear();
      widget.onChanged();
      setState(() => _v++);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final staff = context.session.can('tickets.manage');
    return Load<Map>(
      key: ValueKey(_v),
      load: () async => await context.api.get('/tickets/${widget.id}') as Map,
      builder: (context, t, reload) {
        final ctx = (t['context'] as Map?) ?? {};
        final st = t['status'] as String;
        return ListView(padding: const EdgeInsets.all(24), children: [
          Text('${t['ticketNo']} · ${t['subject']}', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 8),
          Wrap(spacing: 24, runSpacing: 8, children: [
            kv(context, s.t('tk.from'), '${_who(t['user'], lang)} (${t['user']?['username'] ?? ''})'),
            kv(context, s.t('tk.category'), s.t('tk.cat.${t['category']}')),
            kv(context, s.t('common.status'), s.t('tk.status.$st')),
            if (t['user']?['phone'] != null) kv(context, s.t('common.phone'), t['user']['phone'], ltr: true),
            if (t['rating'] != null) kv(context, s.t('tk.rate'), '★' * (t['rating'] as int)),
          ]),
          const SizedBox(height: 8),
          Text(s.t('tk.details'), style: Theme.of(context).textTheme.labelSmall),
          Ltr(ctx.entries.map((e) => '${e.key}: ${e.value}').join('  ·  '), style: Theme.of(context).textTheme.bodySmall),
          if (t['screenshotFileId'] != null) Align(alignment: AlignmentDirectional.centerStart, child: TextButton.icon(onPressed: () => showProof(context, t['screenshotFileId']), icon: const Icon(Icons.image), label: Text(s.t('tk.screenshot')))),
          const Divider(height: 24),
          Card(child: Padding(padding: const EdgeInsets.all(12), child: Text(t['description']))),
          for (final m in (t['messages'] as List).cast<Map>())
            Align(
              alignment: m['user']['mine'] == true ? AlignmentDirectional.centerEnd : AlignmentDirectional.centerStart,
              child: Container(
                constraints: const BoxConstraints(maxWidth: 520),
                margin: const EdgeInsets.symmetric(vertical: 4),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: m['user']['mine'] == true ? Theme.of(context).colorScheme.primaryContainer : Theme.of(context).colorScheme.surfaceContainerHighest,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${_who(m['user'], lang)} · ${Fmt.dateTime(m['createdAt'])}', style: Theme.of(context).textTheme.labelSmall),
                  if ((m['body'] as String).isNotEmpty) Text(m['body']),
                  if (m['status'] != null) StatusChip(s.t('tk.status.${m['status']}')),
                ]),
              ),
            ),
          if (st != 'closed') ...[
            const SizedBox(height: 12),
            TextField(controller: _reply, maxLines: 3, decoration: InputDecoration(labelText: s.t('tk.reply'), border: const OutlineInputBorder())),
            const SizedBox(height: 8),
            Wrap(spacing: 8, children: [
              FilledButton.icon(onPressed: () => _send(null), icon: const Icon(Icons.send), label: Text(s.t('tk.send'))),
              if (staff && st != 'resolved') OutlinedButton(onPressed: () => _send('resolved'), child: Text(s.t('tk.resolve'))),
              if (staff) OutlinedButton(onPressed: () => _send('closed'), child: Text(s.t('tk.close'))),
            ]),
          ],
        ]);
      },
    );
  }
}

// =================================================================== Announcements
class AnnouncementsScreen extends StatefulWidget {
  const AnnouncementsScreen({super.key});
  @override
  State<AnnouncementsScreen> createState() => _AnnouncementsScreenState();
}

class _AnnouncementsScreenState extends State<AnnouncementsScreen> {
  int _v = 0;

  Future<void> _new() async {
    final s = context.sRead;
    final lk = context.read<Lookups>();
    final lang = context.session.language;
    final title = TextEditingController(), body = TextEditingController();
    final roles = <String>{}, zones = <String>{};
    String? until;
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t('an.new'),
        width: 640,
        fields: (c, set) => [
          textField(c, title, s.t('an.heading'), required: true),
          TextFormField(controller: body, maxLines: 4, decoration: InputDecoration(labelText: '${s.t('an.body')} *', border: const OutlineInputBorder()), validator: (v) => (v ?? '').trim().isEmpty ? s.t('common.required') : null),
          Text(s.t('an.roles'), style: Theme.of(c).textTheme.labelMedium),
          Wrap(spacing: 6, runSpacing: 6, children: [
            for (final r in lk.roles)
              FilterChip(label: Text(lang == 'ur' ? r['nameUr'] : r['nameEn']), selected: roles.contains(r['code']), onSelected: (v) => set(() => v ? roles.add(r['code']) : roles.remove(r['code']))),
          ]),
          Text(s.t('an.zones'), style: Theme.of(c).textTheme.labelMedium),
          Wrap(spacing: 6, runSpacing: 6, children: [
            for (final z in lk.zones) FilterChip(label: Text(nameOf(z, lang)), selected: zones.contains(z['id']), onSelected: (v) => set(() => v ? zones.add(z['id']) : zones.remove(z['id']))),
          ]),
          SizedBox(width: 220, child: DateField(label: s.t('an.expires'), value: until, onChanged: (v) => set(() => until = v))),
        ],
        save: () async =>
            await context.guard(() => context.api.post('/announcements', {
                  'title': title.text, 'body': body.text,
                  'audience': {'roles': roles.toList(), 'zoneIds': zones.toList()},
                  if (until != null) 'expiresAt': '${until}T23:59:59+05:00',
                })) !=
            null,
      ),
    );
    if (ok == true) setState(() => _v++);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final lk = context.read<Lookups>();
    String audience(Map a) {
      final roles = ((a['roles'] as List?) ?? []).map((c) => lk.roleName(c, lang));
      final zones = ((a['zoneIds'] as List?) ?? []).map((z) => lk.zoneName(z, lang));
      final all = [...roles, ...zones];
      return all.isEmpty ? s.t('an.everyone') : all.join(', ');
    }

    return Load<List>(
      key: ValueKey(_v),
      load: () async => await context.api.get('/announcements') as List,
      builder: (context, rows, reload) => ListView(padding: const EdgeInsets.fromLTRB(24, 0, 24, 24), children: [
        PageHeader(title: s.t('nav.announcements'), actions: [FilledButton.icon(onPressed: _new, icon: const Icon(Icons.campaign), label: Text(s.t('an.new')))]),
        if (rows.isEmpty) Text(s.t('common.noData')),
        for (final a in rows.cast<Map>())
          Card(
            child: ListTile(
              title: Text(a['title']),
              subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(a['body']),
                const SizedBox(height: 4),
                Text('${audience(a['audience'] as Map)} · ${Fmt.dateTime(a['createdAt'])} · ${s.t('an.reads', {'n': a['reads']})}${a['expiresAt'] != null ? ' · → ${Fmt.date(a['expiresAt'])}' : ''}',
                    style: Theme.of(context).textTheme.bodySmall),
              ]),
              trailing: a['expiresAt'] != null && DateTime.parse(a['expiresAt']).isBefore(DateTime.now())
                  ? null
                  : TextButton(
                      onPressed: () async {
                        if (await context.guard(() => context.api.post('/announcements/${a['id']}/expire')) != null) setState(() => _v++);
                      },
                      child: Text(s.t('an.expire')),
                    ),
            ),
          ),
      ]),
    );
  }
}

// =================================================================== Monitoring
class MonitoringScreen extends StatelessWidget {
  const MonitoringScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    return Load<Map>(
      load: () async => await context.api.get('/monitoring') as Map,
      builder: (context, d, reload) {
        final sv = d['server'] as Map;
        String when(dynamic t) => t == null ? s.t('mon.never') : Fmt.dateTime(t);
        return ListView(padding: const EdgeInsets.fromLTRB(24, 0, 24, 24), children: [
          PageHeader(title: s.t('nav.monitoring'), actions: [IconButton(onPressed: reload, icon: const Icon(Icons.refresh))]),
          _card(context, s.t('mon.server'), Wrap(spacing: 32, children: [
            Text(s.t('mon.uptime', {'h': sv['uptimeHours']})),
            Text(s.t('mon.memory', {'m': sv['memoryMb']})),
            Text(s.t('mon.db', {'s': sv['databaseSize']})),
            Ltr('Node ${sv['node']}'),
          ])),
          const SizedBox(height: 12),
          ExpansionTile(
            initiallyExpanded: true,
            title: Text('${s.t('mon.notSynced')} (${(d['notSynced'] as List).length})'),
            children: [
              simpleTable([s.t('user.username'), s.t('common.name'), s.t('user.distributor'), s.t('mon.lastSync')], [
                for (final r in (d['notSynced'] as List).cast<Map>()) [Ltr(r['username']), Text(r['name']), Ltr(r['distributor'] ?? ''), Ltr(when(r['lastSync']))],
              ]),
            ],
          ),
          ExpansionTile(
            title: Text('${s.t('mon.syncErrors')} (${(d['syncErrors'] as List).length})'),
            children: [
              simpleTable([s.t('audit.when'), s.t('user.username'), s.t('common.name'), s.t('import.type'), s.t('mon.error')], [
                for (final r in (d['syncErrors'] as List).cast<Map>()) [Ltr(Fmt.dateTime(r['at'])), Ltr(r['username']), Text(r['name']), Ltr(r['type']), SizedBox(width: 380, child: Text(r['error'] ?? ''))],
              ]),
            ],
          ),
          ExpansionTile(
            title: Text('${s.t('mon.failedLogins')} (${(d['failedLogins'] as List).length})'),
            children: [
              simpleTable([s.t('user.username'), s.t('common.name'), s.t('mon.failed'), s.t('mon.locked')], [
                for (final r in (d['failedLogins'] as List).cast<Map>()) [Ltr(r['username']), Text(r['name']), Ltr('${r['failedLogins']}'), Ltr(r['lockedUntil'] == null ? '' : Fmt.dateTime(r['lockedUntil']))],
              ]),
            ],
          ),
          ExpansionTile(
            title: Text('${s.t('mon.online')} (${(d['online'] as List).length})'),
            children: [
              simpleTable([s.t('user.username'), s.t('common.name'), s.t('user.role'), s.t('mon.app'), s.t('mon.lastSeen')], [
                for (final r in (d['online'] as List).cast<Map>()) [Ltr(r['username']), Text(r['name']), Ltr(r['role']), Ltr('${r['platform']} ${r['appVersion'] ?? ''}'), Ltr(when(r['lastSeen']))],
              ]),
            ],
          ),
        ]);
      },
    );
  }
}

// =================================================================== Territory transfer
class TerritoryScreen extends StatefulWidget {
  const TerritoryScreen({super.key});
  @override
  State<TerritoryScreen> createState() => _TerritoryScreenState();
}

class _TerritoryScreenState extends State<TerritoryScreen> {
  int _v = 0;

  Future<void> _new() async {
    final s = context.sRead;
    final lang = context.session.language;
    final dists = await context.read<Lookups>().distributors();
    if (!mounted) return;
    String? from, to;
    List<Map> routes = [];
    final picked = <String>{};
    var moveSalesmen = false, closeOld = false;
    final note = TextEditingController();
    final label = {for (final d in dists) d['id'] as String: '${d['code']} · ${nameOf(d, lang, en: 'businessName', ur: 'businessNameUr')}'};
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t('tt.new'),
        width: 640,
        fields: (c, set) => [
          dropdown<String>(s.t('tt.from'), from, label, (v) async {
            set(() {
              from = v;
              routes = [];
              picked.clear();
            });
            if (v == null) return;
            final api = context.api;
            final r = await api.get('/distributors/$v/routes') as List;
            set(() => routes = r.cast<Map>());
          }, required: true, context: c),
          dropdown<String>(s.t('tt.to'), to, {for (final e in label.entries) if (e.key != from) e.key: e.value}, (v) => set(() => to = v), required: true, context: c),
          if (routes.isNotEmpty) ...[
            Text(s.t('tt.routes'), style: Theme.of(c).textTheme.labelMedium),
            Wrap(spacing: 6, runSpacing: 6, children: [
              for (final r in routes) FilterChip(label: Text('${r['code']} · ${nameOf(r, lang)}'), selected: picked.contains(r['id']), onSelected: (v) => set(() => v ? picked.add(r['id']) : picked.remove(r['id']))),
            ]),
          ],
          CheckboxListTile(value: moveSalesmen, title: Text(s.t('tt.moveSalesmen')), onChanged: (v) => set(() => moveSalesmen = v ?? false)),
          CheckboxListTile(value: closeOld, title: Text(s.t('tt.closeOld')), onChanged: (v) => set(() => closeOld = v ?? false)),
          textField(c, note, s.t('common.note')),
          Text(s.t('tt.settleNote'), style: Theme.of(c).textTheme.bodySmall),
        ],
        save: () async {
          if (!await confirmDialog(context, s.t('tt.confirm'))) return false;
          if (!mounted) return false;
          return await context.guard(() => context.api.post('/territory-transfers', {
                    'fromDistributorId': from, 'toDistributorId': to, if (picked.isNotEmpty) 'routeIds': picked.toList(),
                    'moveSalesmen': moveSalesmen, 'closeOld': closeOld, if (note.text.trim().isNotEmpty) 'note': note.text.trim(),
                  })) !=
              null;
        },
      ),
    );
    if (ok == true) setState(() => _v++);
  }

  Future<void> _show(String id) async {
    final s = context.sRead;
    final t = await context.guard(() => context.api.get('/territory-transfers/$id'));
    if (t == null || !mounted) return;
    final det = t['details'] as Map;
    await showDialog(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('${t['transferNo']} · ${t['fromDistributor']['code']} → ${t['toDistributor']['code']}'),
        content: SizedBox(
          width: 620,
          child: SingleChildScrollView(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${s.t('dist.routes')}: ${(det['routes'] as List).map((r) => r['code']).join(', ')}'),
              if ((det['salesmen'] as List).isNotEmpty) Text('${s.t('route.salesman')}: ${(det['salesmen'] as List).map((r) => r['name']).join(', ')}'),
              Text('${s.t('tt.balance')}: ${Fmt.money(t['shopBalanceTotal'])}'),
              const SizedBox(height: 8),
              simpleTable([s.t('common.code'), s.t('shop.name'), s.t('common.balance')], [
                for (final sh in (det['shops'] as List).cast<Map>()) [Ltr(sh['code']), Text(sh['name']), Ltr(_rs(sh['balance']))],
              ], numeric: {2}),
            ]),
          ),
        ),
        actions: [TextButton(onPressed: () => Navigator.pop(c), child: Text(s.t('common.close')))],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    return Load<List>(
      key: ValueKey(_v),
      load: () async => await context.api.get('/territory-transfers') as List,
      builder: (context, rows, reload) => ListView(padding: const EdgeInsets.fromLTRB(24, 0, 24, 24), children: [
        PageHeader(title: s.t('tt.title'), actions: [FilledButton.icon(onPressed: _new, icon: const Icon(Icons.compare_arrows), label: Text(s.t('tt.new')))]),
        simpleTable([s.t('common.code'), s.t('common.date'), s.t('tt.from'), s.t('tt.to'), s.t('dist.routes'), s.t('tt.shops'), s.t('tt.balance'), ''], [
          for (final t in rows.cast<Map>())
            [
              Ltr(t['transferNo']), Ltr(Fmt.date(t['createdAt'])), Ltr(t['from'] ?? ''), Ltr(t['to'] ?? ''), Ltr('${t['routes']}'), Ltr('${t['shops']}'), Ltr(_rs(t['shopBalanceTotal'])),
              TextButton(onPressed: () => _show(t['id']), child: Text(s.t('common.view'))),
            ],
        ], numeric: {4, 5, 6}),
      ]),
    );
  }
}

// =================================================================== Inbox (top bar)
String notificationText(S s, Map n) {
  final p = (n['params'] as Map?)?.cast<String, Object?>() ?? {};
  return s.t('notif.${n['kind']}', {...p, if (s.lang == 'ur' && p['soUr'] != null) 'so': p['soUr']});
}

class InboxButton extends StatefulWidget {
  const InboxButton({super.key});
  @override
  State<InboxButton> createState() => _InboxButtonState();
}

class _InboxButtonState extends State<InboxButton> {
  int _unread = 0;
  Map? _data;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final d = await context.api.get('/inbox') as Map;
      if (mounted) setState(() => (_data = d, _unread = d['unread'] as int));
    } catch (_) {}
  }

  Future<void> _open() async {
    await _load();
    if (!mounted || _data == null) return;
    final s = context.sRead;
    final api = context.api;
    final d = _data!;
    await showDialog(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(s.t('inbox.title')),
        content: SizedBox(
          width: 560,
          child: ListView(shrinkWrap: true, children: [
            for (final a in (d['announcements'] as List).cast<Map>())
              ListTile(
                leading: Icon(Icons.campaign, color: a['read'] == true ? Colors.grey : Colors.blue),
                title: Text(a['title'], style: TextStyle(fontWeight: a['read'] == true ? null : FontWeight.bold)),
                subtitle: Text('${a['body']}\n${Fmt.dateTime(a['createdAt'])}'),
                onTap: () => api.post('/inbox/announcements/${a['id']}/read'),
              ),
            for (final n in (d['notifications'] as List).cast<Map>())
              ListTile(
                leading: Icon(Icons.notifications, color: n['read'] == true ? Colors.grey : Colors.orange),
                title: Text(notificationText(s, n), style: TextStyle(fontWeight: n['read'] == true ? null : FontWeight.bold)),
                subtitle: Ltr(Fmt.dateTime(n['createdAt'])),
              ),
            if ((d['announcements'] as List).isEmpty && (d['notifications'] as List).isEmpty) Padding(padding: const EdgeInsets.all(24), child: Text(s.t('inbox.none'))),
          ]),
        ),
        actions: [
          TextButton(
            onPressed: () async {
              for (final a in (d['announcements'] as List).cast<Map>().where((a) => a['read'] != true)) {
                await api.post('/inbox/announcements/${a['id']}/read');
              }
              await api.post('/inbox/notifications/read', {});
              if (c.mounted) Navigator.pop(c);
            },
            child: Text(s.t('inbox.markRead')),
          ),
          TextButton(onPressed: () => Navigator.pop(c), child: Text(s.t('common.close'))),
        ],
      ),
    );
    _load();
  }

  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: context.s.t('inbox.title'),
        onPressed: _open,
        icon: Badge(isLabelVisible: _unread > 0, label: Text('$_unread'), child: const Icon(Icons.notifications_outlined)),
      );
}

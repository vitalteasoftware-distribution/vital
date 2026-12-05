import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../ui.dart';

String _rs(num? v) => Fmt.money(v ?? 0, symbol: false);
String _kg(num? v) => '${(v ?? 0).toStringAsFixed(1)} kg';
String _pct(num? v) => v == null ? '—' : '${v.toStringAsFixed(0)}%';
String _who(Map? u, String lang) => nameOf(u, lang, en: 'fullName', ur: 'fullNameUr');
String _today() => DateTime.now().toIso8601String().substring(0, 10);
String _monthOf(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}';

Widget pctBar(num? pct) {
  final p = ((pct ?? 0) / 100).clamp(0.0, 1.0).toDouble();
  final color = pct == null ? Colors.grey : pct >= 100 ? Colors.green : pct >= 70 ? Colors.orange : Colors.red;
  return ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: p, minHeight: 8, color: color, backgroundColor: color.withValues(alpha: 0.15)));
}

/// Headline numbers in a 3-column grid.
Widget statGrid(List<(String, String)> items) => GridView.count(
      crossAxisCount: 3,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      childAspectRatio: 1.6,
      children: [
        for (final (k, v) in items)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(6),
              child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                Text(k, textAlign: TextAlign.center, style: const TextStyle(fontSize: 11), maxLines: 2),
                Ltr(v, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
              ]),
            ),
          ),
      ],
    );

// ================================================================== Targets
class TargetsScreen extends StatefulWidget {
  const TargetsScreen({super.key});
  @override
  State<TargetsScreen> createState() => _TargetsScreenState();
}

class _TargetsScreenState extends State<TargetsScreen> {
  late String _level = switch (context.session.profile!.roleCode) { 'zm' => 'so', 'so' => 'distributor', _ => 'salesman' };
  final _month = _monthOf(DateTime.now());
  final _key = GlobalKey<LoadedState<Map>>();

  List<String> get _levels => switch (context.session.profile!.roleCode) { 'zm' => ['zone', 'so', 'distributor'], 'so' => ['so', 'distributor', 'salesman'], _ => ['salesman'] };

  Future<void> _edit(Map d) async {
    final s = S.of(context.session.language);
    final rows = (d['rows'] as List).cast<Map>();
    final kg = {for (final r in rows) r['refId']: TextEditingController(text: '${r['targetKg']}')};
    final rs = {for (final r in rows) r['refId']: TextEditingController(text: '${r['targetAmount']}')};
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('${s.t('tg.edit')} · $_month'),
        content: SizedBox(
          width: 400,
          child: ListView(shrinkWrap: true, children: [
            for (final r in rows) ...[
              Text(nameOf(r, s.lang, en: 'name', ur: 'nameUr'), style: const TextStyle(fontWeight: FontWeight.bold)),
              Row(children: [
                Expanded(child: TextField(controller: kg[r['refId']], keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: deco(s.t('tg.targetKg')))),
                const SizedBox(width: 8),
                Expanded(child: TextField(controller: rs[r['refId']], keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: deco(s.t('tg.targetRs')))),
              ]),
              gap(),
            ],
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c), child: Text(s.t('common.cancel'))),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(s.t('common.save'))),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final r = await context.guard(() => context.api.put('/targets', {
          'month': _month, 'level': 'salesman',
          'lines': [for (final r in rows) {'refId': r['refId'], 'kg': num.tryParse(kg[r['refId']]!.text) ?? 0, 'amount': num.tryParse(rs[r['refId']]!.text) ?? 0}],
        }), success: s.t('common.saved'));
    if (r != null) _key.currentState?.reload();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final canSet = context.session.can('targets.salesmen') && _level == 'salesman';
    return Scaffold(
      appBar: AppBar(title: Text('${s.t('nav.targets')} · $_month')),
      body: Column(children: [
        if (_levels.length > 1)
          Padding(
            padding: const EdgeInsets.all(8),
            child: SegmentedButton<String>(
              segments: [for (final l in _levels) ButtonSegment(value: l, label: Text(s.t('tg.level.$l'), style: const TextStyle(fontSize: 12)))],
              selected: {_level},
              onSelectionChanged: (v) {
                setState(() => _level = v.first);
                _key.currentState?.reload();
              },
            ),
          ),
        Expanded(
          child: Loaded<Map>(
            key: _key,
            load: () async => await context.api.get('/targets', {'month': _month, 'level': _level}) as Map,
            builder: (context, d, reload) {
              final rows = [...(d['rows'] as List).cast<Map>()]..sort((a, b) => (a['rank'] as num).compareTo(b['rank'] as num));
              final left = d['daysLeft'] as num;
              return ListView(padding: const EdgeInsets.all(8), children: [
                if (canSet && rows.isNotEmpty) Align(alignment: AlignmentDirectional.centerEnd, child: TextButton.icon(onPressed: () => _edit(d), icon: const Icon(Icons.edit), label: Text(s.t('tg.edit')))),
                for (final r in rows)
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          CircleAvatar(radius: 14, child: Text('${r['rank']}', style: const TextStyle(fontSize: 12))),
                          const SizedBox(width: 8),
                          Expanded(child: Text(nameOf(r, lang, en: 'name', ur: 'nameUr'), style: const TextStyle(fontWeight: FontWeight.bold))),
                          Ltr(_pct(r['pctKg']), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                        ]),
                        gap(8),
                        pctBar(r['pctKg']),
                        gap(6),
                        Ltr('${_kg(r['achievedKg'])} / ${_kg(r['targetKg'])}   ·   Rs ${_rs(r['achievedAmount'])} / ${_rs(r['targetAmount'])}', style: const TextStyle(fontSize: 12)),
                        if (r['derived'] == true) Text(s.t('tg.derived'), style: const TextStyle(fontSize: 11, color: Colors.grey)),
                        if (left > 0 && (r['requiredKgPerDay'] as num) > 0)
                          Text(s.t('tg.need', {'kg': (r['requiredKgPerDay'] as num).toStringAsFixed(1), 'n': left}), style: const TextStyle(color: Colors.blue)),
                      ]),
                    ),
                  ),
                if (rows.isEmpty) Padding(padding: const EdgeInsets.all(32), child: Center(child: Text(s.t('common.noData')))),
              ]);
            },
          ),
        ),
      ]),
    );
  }
}

/// Small target card for the salesman's day screen (needs signal).
class MyTargetCard extends StatelessWidget {
  const MyTargetCard({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    return FutureBuilder(
      future: context.api.get('/targets', {'level': 'salesman'}).then((v) => v as Map).catchError((_) => <String, dynamic>{}),
      builder: (context, snap) {
        final rows = ((snap.data?['rows'] as List?) ?? []).cast<Map>();
        final r = rows.firstOrNull;
        if (r == null || (r['targetKg'] as num) == 0) return const SizedBox.shrink();
        final left = snap.data!['daysLeft'] as num;
        return Card(
          margin: const EdgeInsets.symmetric(horizontal: 8),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [Expanded(child: Text(s.t('tg.mine'), style: const TextStyle(fontWeight: FontWeight.bold))), Ltr(_pct(r['pctKg']))]),
              gap(6),
              pctBar(r['pctKg']),
              gap(4),
              Ltr('${_kg(r['achievedKg'])} / ${_kg(r['targetKg'])}', style: const TextStyle(fontSize: 12)),
              if (left > 0 && (r['requiredKgPerDay'] as num) > 0) Text(s.t('tg.need', {'kg': (r['requiredKgPerDay'] as num).toStringAsFixed(1), 'n': left}), style: const TextStyle(color: Colors.blue, fontSize: 12)),
            ]),
          ),
        );
      },
    );
  }
}

// ================================================================== Daily report (SO) and team reports (ZM)
/// The SO's report for a day; ZM opens it with [soUserId] to read and comment.
class DailyReportScreen extends StatefulWidget {
  const DailyReportScreen({super.key, this.soUserId, this.date});
  final String? soUserId;
  final String? date;
  @override
  State<DailyReportScreen> createState() => _DailyReportScreenState();
}

class _DailyReportScreenState extends State<DailyReportScreen> {
  late String _date = widget.date ?? _today();
  final _remarks = TextEditingController();
  final _comment = TextEditingController();
  final _key = GlobalKey<LoadedState<Map>>();
  bool _filled = false;

  Future<void> _pickDate() async {
    final d = await showDatePicker(context: context, initialDate: DateTime.parse(_date), firstDate: DateTime.now().subtract(const Duration(days: 60)), lastDate: DateTime.now());
    if (d == null) return;
    setState(() => (_date = d.toIso8601String().substring(0, 10), _filled = false));
    _key.currentState?.reload();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final mine = widget.soUserId == null;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('dr.title')), actions: [TextButton.icon(onPressed: _pickDate, icon: const Icon(Icons.event), label: Ltr(Fmt.date(_date)))]),
      body: Loaded<Map>(
        key: _key,
        load: () async => await context.api.get('/daily-reports/detail', {'date': _date, 'soUserId': ?widget.soUserId}) as Map,
        builder: (context, d, reload) {
          final rep = d['report'] as Map?;
          final f = d['figures'] as Map;
          final t = f['totals'] as Map;
          if (!_filled) {
            _remarks.text = rep?['remarks'] ?? '';
            _filled = true;
          }
          final locked = rep?['zmComment'] != null;
          return ListView(padding: const EdgeInsets.all(8), children: [
            if (!mine) ListTile(title: Text(_who(d['so'], lang), style: const TextStyle(fontWeight: FontWeight.bold))),
            ListTile(
              dense: true,
              leading: Icon(rep == null ? Icons.schedule : Icons.check_circle, color: rep == null ? Colors.orange : Colors.green),
              title: Text(rep == null ? s.t('dr.status.waiting') : s.t('dr.sentAt', {'t': Fmt.dateTime(rep['submittedAt'])})),
            ),
            statGrid([
              (s.t('dr.kg'), (t['kg'] as num).toStringAsFixed(1)),
              (s.t('dr.sold'), _rs(t['sold'])),
              (s.t('dr.collected'), _rs(t['collected'])),
              (s.t('dr.cashSale'), _rs(t['cashSale'])),
              (s.t('dr.recovery'), _rs(t['recovery'])),
              (s.t('dr.credit'), _rs(t['creditGiven'])),
              (s.t('dr.visited'), '${t['visited']}'),
              (s.t('dr.productive'), '${t['productive']}'),
              (s.t('dr.missed'), '${t['missed']}'),
              (s.t('dr.planned'), _rs(t['plannedDeposit'])),
              (s.t('dr.deposited'), _rs(t['actualDeposit'])),
              (s.t('dr.closingStock'), (t['closingStockKg'] as num).toStringAsFixed(0)),
            ]),
            for (final dist in (f['distributors'] as List).cast<Map>())
              Card(
                child: ExpansionTile(
                  title: Text('${dist['code']} · ${nameOf(dist, lang, en: 'name', ur: 'nameUr')}'),
                  subtitle: Ltr('${_kg(dist['totals']['kg'])} · Rs ${_rs(dist['totals']['sold'])} · ${s.t('dr.deposited')} ${_rs(dist['actualDeposit'])}/${_rs(dist['plannedDeposit'])}', style: const TextStyle(fontSize: 12)),
                  children: [
                    for (final sm in (dist['salesmen'] as List).cast<Map>())
                      ListTile(
                        dense: true,
                        title: Text('${nameOf(sm, lang, en: 'name', ur: 'nameUr')}  ${sm['routes'] ?? ''}'),
                        subtitle: Text(
                          '${_kg(sm['kg'])} · Rs ${_rs(sm['sold'])} · ${s.t('dr.recovery')} ${_rs(sm['recovery'])} · ${s.t('dr.visited')} ${sm['visited']}/${sm['productive']} · ${s.t('dr.missed')} ${sm['missed']}'
                          '${(sm['newShops'] as num) > 0 ? ' · ${s.t('dr.newShops')} ${sm['newShops']}' : ''}${(sm['returns'] as num) > 0 ? ' · ${s.t('dr.returns')} ${_rs(sm['returns'])}' : ''}'
                          '${(sm['unsettledDays'] as num) > 0 ? ' · ${s.t('dr.unsettled')} ${sm['unsettledDays']}' : ''}',
                        ),
                      ),
                  ],
                ),
              ),
            gap(),
            if (mine && !locked) ...[
              TextField(controller: _remarks, maxLines: 4, decoration: deco(s.t('dr.remarks'))),
              gap(8),
              FilledButton.icon(
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                onPressed: () async {
                  final r = await context.guard(() => context.api.put('/daily-reports/$_date', {'remarks': _remarks.text.trim()}), success: s.t('common.saved'));
                  if (r != null) reload();
                },
                icon: const Icon(Icons.send),
                label: Text(s.t(rep == null ? 'dr.submit' : 'dr.resubmit')),
              ),
            ] else if (rep?['remarks'] != null)
              Card(child: ListTile(title: Text(s.t('dr.remarks')), subtitle: Text(rep!['remarks']))),
            if (locked) Card(color: Colors.blue.withValues(alpha: 0.08), child: ListTile(leading: const Icon(Icons.comment), title: Text(s.t('dr.comment')), subtitle: Text(rep!['zmComment']))),
            if (!mine && rep != null && !locked && context.session.can('dailyreports.comment')) ...[
              TextField(controller: _comment, maxLines: 3, decoration: deco(s.t('dr.comment'))),
              gap(8),
              FilledButton(
                onPressed: () async {
                  if (_comment.text.trim().isEmpty) return;
                  final r = await context.guard(() => context.api.post('/daily-reports/${rep['id']}/comment', {'comment': _comment.text.trim()}));
                  if (r != null) reload();
                },
                child: Text(s.t('dr.addComment')),
              ),
            ],
            gap(40),
          ]);
        },
      ),
    );
  }
}

class TeamReportsScreen extends StatefulWidget {
  const TeamReportsScreen({super.key});
  @override
  State<TeamReportsScreen> createState() => _TeamReportsScreenState();
}

class _TeamReportsScreenState extends State<TeamReportsScreen> {
  String _date = _today();
  final _key = GlobalKey<LoadedState<Map>>();

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    return Scaffold(
      appBar: AppBar(
        title: Text(s.t('dr.team')),
        actions: [
          TextButton.icon(
            onPressed: () async {
              final d = await showDatePicker(context: context, initialDate: DateTime.parse(_date), firstDate: DateTime.now().subtract(const Duration(days: 60)), lastDate: DateTime.now());
              if (d == null) return;
              setState(() => _date = d.toIso8601String().substring(0, 10));
              _key.currentState?.reload();
            },
            icon: const Icon(Icons.event),
            label: Ltr(Fmt.date(_date)),
          ),
        ],
      ),
      body: Loaded<Map>(
        key: _key,
        load: () async => await context.api.get('/daily-reports', {'date': _date}) as Map,
        builder: (context, d, reload) {
          final rows = (d['rows'] as List).cast<Map>();
          final t = d['totals'] as Map;
          return ListView(children: [
            ListTile(
              title: Text(s.t('dr.sent', {'n': d['submitted'], 't': rows.length})),
              subtitle: Ltr('${_kg(t['kg'])} · Rs ${_rs(t['sold'])} · ${s.t('dr.collected')} ${_rs(t['collected'])}'),
            ),
            for (final r in rows)
              ListTile(
                leading: Icon(
                  r['status'] == 'submitted' ? Icons.check_circle : r['status'] == 'missing' ? Icons.error : Icons.schedule,
                  color: r['status'] == 'submitted' ? Colors.green : r['status'] == 'missing' ? Colors.red : Colors.grey,
                ),
                title: Text(_who(r['so'], lang)),
                subtitle: Text('${_kg(r['totals']['kg'])} · Rs ${_rs(r['totals']['sold'])}${r['remarks'] != null ? '\n${r['remarks']}' : ''}', maxLines: 3, overflow: TextOverflow.ellipsis),
                trailing: r['zmComment'] != null ? const Icon(Icons.comment, size: 18) : const Icon(Icons.chevron_right),
                onTap: () async {
                  await context.push(DailyReportScreen(soUserId: r['so']['id'], date: _date));
                  reload();
                },
              ),
          ]);
        },
      ),
    );
  }
}

// ================================================================== Month-end ZM/SO claim (SO)
class ZmSoClaimScreen extends StatefulWidget {
  const ZmSoClaimScreen({super.key});
  @override
  State<ZmSoClaimScreen> createState() => _ZmSoClaimScreenState();
}

class _ZmSoClaimScreenState extends State<ZmSoClaimScreen> {
  String? _dist;
  late String _month = _monthOf(DateTime(DateTime.now().year, DateTime.now().month - (DateTime.now().day <= 10 ? 1 : 0)));
  Map? _pv;
  bool _busy = false;

  Future<void> _preview() async {
    if (_dist == null) return;
    setState(() => (_busy = true, _pv = null));
    final r = await context.guard(() => context.api.get('/claims/zm-so/preview', {'distributorId': _dist, 'month': _month}));
    if (mounted) setState(() => (_busy = false, _pv = r as Map?));
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final now = DateTime.now();
    final months = [for (var i = 0; i < 3; i++) _monthOf(DateTime(now.year, now.month - i))];
    final pv = _pv;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('claim.zmso'))),
      body: ListView(padding: const EdgeInsets.all(12), children: [
        FutureBuilder(
          future: context.cache.distributors(),
          builder: (context, snap) => DropdownButtonFormField<String>(
            initialValue: _dist,
            isExpanded: true,
            decoration: deco(s.t('shop.distributor')),
            items: [for (final d in snap.data ?? <Map<String, dynamic>>[]) DropdownMenuItem(value: d['id'] as String, child: Text(distName(d, lang), overflow: TextOverflow.ellipsis))],
            onChanged: (v) {
              _dist = v;
              _preview();
            },
          ),
        ),
        gap(),
        SegmentedButton<String>(
          segments: [for (final m in months) ButtonSegment(value: m, label: Ltr(m))],
          selected: {_month},
          onSelectionChanged: (v) {
            _month = v.first;
            _preview();
          },
        ),
        if (_busy) const LinearProgressIndicator(),
        if (pv != null) ...[
          gap(),
          if ((pv['pending'] as num) > 0)
            Card(color: Colors.orange.withValues(alpha: 0.12), child: ListTile(leading: const Icon(Icons.warning, color: Colors.orange), title: Text(s.t('claim.pendingFirst', {'n': pv['pending']})))),
          for (final l in (pv['lines'] as List).cast<Map>())
            ListTile(
              dense: true,
              title: Text('${lang == 'ur' ? (l['shopUr'] ?? l['shop']) : l['shop']} · ${l['billNo']}'),
              subtitle: Text('${Fmt.date(l['date'])} · ${(l['authorisedBy']['role'] as String).toUpperCase()} ${nameOf(l['authorisedBy'], lang, en: 'name', ur: 'nameUr')}${l['percent'] != null ? ' · ${l['percent']}%' : ''}'),
              trailing: Ltr(_rs(l['amount'])),
            ),
          if ((pv['lines'] as List).isEmpty) Padding(padding: const EdgeInsets.all(24), child: Center(child: Text(s.t('common.noData')))),
          const Divider(),
          ListTile(dense: true, title: Text(s.t('claim.subtotalSo')), trailing: Ltr(_rs(pv['subtotals']['so']))),
          ListTile(dense: true, title: Text(s.t('claim.subtotalZm')), trailing: Ltr(_rs(pv['subtotals']['zm']))),
          ListTile(title: Text(s.t('common.total'), style: const TextStyle(fontWeight: FontWeight.bold)), trailing: Ltr(_rs(pv['total']), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16))),
          FilledButton.icon(
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
            onPressed: (pv['pending'] as num) > 0 || (pv['lines'] as List).isEmpty
                ? null
                : () async {
                    final r = await context.guard(() => context.api.post('/claims/zm-so', {'distributorId': _dist, 'month': _month}));
                    if (r != null && context.mounted) {
                      context.toast(s.t('claim.submitted', {'no': r['claimNo']}));
                      _preview();
                    }
                  },
            icon: const Icon(Icons.send),
            label: Text(s.t('claim.submit')),
          ),
        ],
      ]),
    );
  }
}

// ================================================================== Help desk (any user)
class HelpScreen extends StatefulWidget {
  const HelpScreen({super.key});
  @override
  State<HelpScreen> createState() => _HelpScreenState();
}

class _HelpScreenState extends State<HelpScreen> {
  final _key = GlobalKey<LoadedState<Map>>();

  Color _c(String st) => switch (st) { 'open' => Colors.red, 'in_progress' => Colors.orange, 'resolved' => Colors.green, _ => Colors.grey };

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('tk.title'))),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () async {
          final ok = await context.push<bool>(const NewTicketScreen());
          if (ok == true) _key.currentState?.reload();
        },
        icon: const Icon(Icons.support_agent),
        label: Text(s.t('tk.new')),
      ),
      body: Loaded<Map>(
        key: _key,
        load: () async => await context.api.get('/tickets', {'mine': 'true'}) as Map,
        builder: (context, d, reload) {
          final items = (d['items'] as List).cast<Map>();
          if (items.isEmpty) return const Empty();
          return ListView(children: [
            for (final t in items)
              ListTile(
                leading: Icon(Icons.support_agent, color: _c(t['status'])),
                title: Text(t['subject']),
                subtitle: Text('${t['ticketNo']} · ${s.t('tk.cat.${t['category']}')} · ${Fmt.date(t['createdAt'])}'),
                trailing: Pill(s.t('tk.status.${t['status']}'), _c(t['status'])),
                onTap: () async {
                  await context.push(TicketScreen(id: t['id']));
                  reload();
                },
              ),
            gap(80),
          ]);
        },
      ),
    );
  }
}

class NewTicketScreen extends StatefulWidget {
  const NewTicketScreen({super.key});
  @override
  State<NewTicketScreen> createState() => _NewTicketScreenState();
}

class _NewTicketScreenState extends State<NewTicketScreen> {
  String _cat = 'other';
  final _subject = TextEditingController(), _body = TextEditingController();
  String? _shot;
  bool _busy = false;

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('tk.new'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Wrap(spacing: 6, runSpacing: 6, children: [
          for (final k in ['login', 'balance', 'sync', 'order', 'printer', 'app_error', 'other']) ChoiceChip(label: Text(s.t('tk.cat.$k')), selected: _cat == k, onSelected: (_) => setState(() => _cat = k)),
        ]),
        gap(),
        TextField(controller: _subject, decoration: deco(s.t('tk.subject'))),
        gap(),
        TextField(controller: _body, maxLines: 5, decoration: deco(s.t('tk.description'))),
        gap(),
        OutlinedButton.icon(
          onPressed: () async {
            final id = await takePhoto(context);
            if (id != null) setState(() => _shot = id);
          },
          icon: Icon(_shot == null ? Icons.add_a_photo : Icons.check, color: _shot == null ? null : Colors.green),
          label: Text(s.t('tk.screenshot')),
        ),
      ]),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: FilledButton.icon(
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
            onPressed: _busy
                ? null
                : () async {
                    if (_subject.text.trim().isEmpty || _body.text.trim().isEmpty) return context.toast(s.t('common.required'), error: true);
                    setState(() => _busy = true);
                    final r = await context.guard(() => context.api.post('/tickets', {
                          'category': _cat, 'subject': _subject.text.trim(), 'description': _body.text.trim(), 'screenshotFileId': ?_shot,
                          'context': {'platform': kIsWeb ? 'web' : defaultTargetPlatform.name, 'appVersion': '1.0.0', 'language': context.session.language},
                        }));
                    if (!context.mounted) return;
                    setState(() => _busy = false);
                    if (r != null) {
                      context.toast(s.t('tk.created', {'no': r['ticketNo']}));
                      Navigator.pop(context, true);
                    }
                  },
            icon: const Icon(Icons.send),
            label: Text(s.t('tk.send')),
          ),
        ),
      ),
    );
  }
}

class TicketScreen extends StatefulWidget {
  const TicketScreen({super.key, required this.id});
  final String id;
  @override
  State<TicketScreen> createState() => _TicketScreenState();
}

class _TicketScreenState extends State<TicketScreen> {
  final _reply = TextEditingController();
  final _key = GlobalKey<LoadedState<Map>>();

  Future<void> _post(String path, Map<String, dynamic> body) async {
    final r = await context.guard(() => context.api.post('/tickets/${widget.id}/$path', body));
    if (r != null) {
      _reply.clear();
      _key.currentState?.reload();
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('tk.title'))),
      body: Loaded<Map>(
        key: _key,
        load: () async => await context.api.get('/tickets/${widget.id}') as Map,
        builder: (context, t, reload) {
          final st = t['status'] as String;
          return ListView(padding: const EdgeInsets.all(12), children: [
            Text(t['subject'], style: Theme.of(context).textTheme.titleMedium),
            Text('${t['ticketNo']} · ${s.t('tk.cat.${t['category']}')} · ${s.t('tk.status.$st')}'),
            gap(8),
            Card(child: Padding(padding: const EdgeInsets.all(12), child: Text(t['description']))),
            for (final m in (t['messages'] as List).cast<Map>())
              Align(
                alignment: m['user']['mine'] == true ? AlignmentDirectional.centerEnd : AlignmentDirectional.centerStart,
                child: Container(
                  constraints: const BoxConstraints(maxWidth: 320),
                  margin: const EdgeInsets.symmetric(vertical: 4),
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: m['user']['mine'] == true ? Theme.of(context).colorScheme.primaryContainer : Theme.of(context).colorScheme.surfaceContainerHighest,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${_who(m['user'], lang)} · ${Fmt.dateTime(m['createdAt'])}', style: const TextStyle(fontSize: 11)),
                    if ((m['body'] as String).isNotEmpty) Text(m['body']),
                    if (m['status'] != null) Pill(s.t('tk.status.${m['status']}'), Colors.blue),
                  ]),
                ),
              ),
            gap(),
            if (st == 'resolved') ...[
              Text(s.t('tk.rate'), style: Theme.of(context).textTheme.titleSmall),
              Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                for (var i = 1; i <= 5; i++) IconButton(onPressed: () => _post('rate', {'rating': i}), icon: const Icon(Icons.star_border, size: 32, color: Colors.amber)),
              ]),
              TextButton(onPressed: () => _post('reply', {'status': 'in_progress', 'body': s.t('tk.reopen')}), child: Text(s.t('tk.reopen'))),
            ],
            if (t['rating'] != null) Center(child: Text('★' * (t['rating'] as int), style: const TextStyle(color: Colors.amber, fontSize: 24))),
            if (st != 'closed') ...[
              TextField(controller: _reply, maxLines: 3, decoration: deco(s.t('tk.reply'))),
              gap(8),
              FilledButton.icon(onPressed: () => _reply.text.trim().isEmpty ? null : _post('reply', {'body': _reply.text.trim()}), icon: const Icon(Icons.send), label: Text(s.t('tk.send'))),
            ],
          ]);
        },
      ),
    );
  }
}

// ================================================================== Messages (announcements + notifications)
String notificationText(S s, Map n) {
  final p = (n['params'] as Map?)?.cast<String, Object?>() ?? {};
  return s.t('notif.${n['kind']}', {...p, if (s.lang == 'ur' && p['soUr'] != null) 'so': p['soUr']});
}

class InboxScreen extends StatelessWidget {
  const InboxScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('inbox.title'))),
      body: Loaded<Map>(
        load: () async {
          final api = context.api;
          final d = await api.get('/inbox') as Map;
          // Opening the list marks everything read.
          for (final a in (d['announcements'] as List).cast<Map>().where((a) => a['read'] != true)) {
            await api.post('/inbox/announcements/${a['id']}/read');
          }
          await api.post('/inbox/notifications/read', {});
          return d;
        },
        builder: (context, d, reload) {
          final anns = (d['announcements'] as List).cast<Map>();
          final notes = (d['notifications'] as List).cast<Map>();
          if (anns.isEmpty && notes.isEmpty) return ListView(children: [Padding(padding: const EdgeInsets.all(48), child: Center(child: Text(s.t('inbox.none'))))]);
          return ListView(children: [
            for (final a in anns)
              Card(
                margin: const EdgeInsets.fromLTRB(8, 8, 8, 0),
                child: ListTile(
                  leading: Icon(Icons.campaign, color: a['read'] == true ? Colors.grey : Colors.blue),
                  title: Text(a['title'], style: TextStyle(fontWeight: a['read'] == true ? null : FontWeight.bold)),
                  subtitle: Text('${a['body']}\n${Fmt.dateTime(a['createdAt'])}'),
                ),
              ),
            for (final n in notes)
              ListTile(
                leading: Icon(Icons.notifications, color: n['read'] == true ? Colors.grey : Colors.orange),
                title: Text(notificationText(s, n), style: TextStyle(fontWeight: n['read'] == true ? null : FontWeight.bold)),
                subtitle: Ltr(Fmt.dateTime(n['createdAt'])),
              ),
          ]);
        },
      ),
    );
  }
}

/// Unread announcements shown on top of the first tab; tap opens Messages.
class InboxBanner extends StatefulWidget {
  const InboxBanner({super.key});
  @override
  State<InboxBanner> createState() => _InboxBannerState();
}

class _InboxBannerState extends State<InboxBanner> {
  Map? _d;
  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final d = await context.api.get('/inbox') as Map;
      if (mounted) setState(() => _d = d);
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final d = _d;
    if (d == null || (d['unread'] as num) == 0) return const SizedBox.shrink();
    final ann = (d['announcements'] as List).cast<Map>().where((a) => a['read'] != true).firstOrNull;
    return Material(
      color: Colors.blue.withValues(alpha: 0.10),
      child: ListTile(
        dense: true,
        leading: Badge(label: Text('${d['unread']}'), child: const Icon(Icons.campaign, color: Colors.blue)),
        title: Text(ann?['title'] ?? s.t('inbox.title'), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.bold)),
        subtitle: ann == null ? null : Text(ann['body'], maxLines: 1, overflow: TextOverflow.ellipsis),
        trailing: const Icon(Icons.chevron_right),
        onTap: () async {
          await Navigator.push(context, MaterialPageRoute(builder: (_) => Provider.value(value: context.read<Cache>(), child: const InboxScreen())));
          _load();
        },
      ),
    );
  }
}

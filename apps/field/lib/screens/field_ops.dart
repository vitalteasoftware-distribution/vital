import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../ui.dart';

String qtyStr(Map p, int inner, String lang) {
  final per = ((p['innerPerOuter'] ?? 1) as num).toInt();
  final s = S.of(lang);
  final o = inner ~/ per, i = inner % per;
  final ou = p['outerUnit'] == null ? '' : ' ${s.t('unit.${p['outerUnit']}')}';
  final iu = p['innerUnit'] == null ? '' : ' ${s.t('unit.${p['innerUnit']}')}';
  return [if (o != 0) '$o$ou', if (i != 0 || o == 0) '$i$iu'].join(' + ');
}

String _smName(Map? u, String lang) => nameOf(u, lang, en: 'fullName', ur: 'fullNameUr');

// ============================================================ Loads (distributor)
class LoadsScreen extends StatelessWidget {
  const LoadsScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final key = GlobalKey<LoadedState<List>>();
    return Scaffold(
      appBar: AppBar(title: Text(s.t('load.title'))),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () async {
          final ok = await context.push<bool>(const IssueLoadScreen());
          if (ok == true) key.currentState?.reload();
        },
        icon: const Icon(Icons.add),
        label: Text(s.t('load.issue')),
      ),
      body: Loaded<List>(
        key: key,
        load: () async => await context.api.get('/field/loads') as List,
        builder: (context, rows, reload) => rows.isEmpty
            ? const Empty()
            : ListView(children: [
                for (final l in rows.cast<Map>())
                  ListTile(
                    leading: const Icon(Icons.local_shipping_outlined),
                    title: Text('${l['loadNo']} · ${_smName(l['salesman'], lang)}'),
                    subtitle: Text(Fmt.date(l['loadDate'])),
                    trailing: Pill(s.t('status.${l['status']}'), l['status'] == 'confirmed' ? Colors.green : Colors.blue),
                    onTap: () => context.push(LoadDetailScreen(id: l['id'])),
                  ),
              ]),
      ),
    );
  }
}

class LoadDetailScreen extends StatelessWidget {
  const LoadDetailScreen({super.key, required this.id});
  final String id;
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('load.title'))),
      body: Loaded<Map>(
        load: () async => await context.api.get('/field/loads/$id') as Map,
        builder: (context, l, _) => ListView(children: [
          ListTile(title: Text('${l['loadNo']} · ${_smName(l['salesman'], lang)}'), subtitle: Text('${Fmt.date(l['loadDate'])} · ${l['salesman']['vehicleNo'] ?? ''}')),
          const Divider(),
          for (final x in (l['lines'] as List).cast<Map>())
            ListTile(dense: true, title: Text(productName(x, lang)), subtitle: Text('${x['kg']} kg'), trailing: Ltr(qtyStr(x, (x['qtyInner'] as num).toInt(), lang))),
        ]),
      ),
    );
  }
}

class IssueLoadScreen extends StatefulWidget {
  const IssueLoadScreen({super.key});
  @override
  State<IssueLoadScreen> createState() => _IssueLoadScreenState();
}

class _IssueLoadScreenState extends State<IssueLoadScreen> {
  List<Map<String, dynamic>> _salesmen = [];
  List<Map<String, dynamic>> _products = [];
  String? _sm;
  List<Map>? _suggest;
  final Map<String, (int, int)> _qty = {};
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    () async {
      final sm = ((await context.api.get('/users', {'roleCode': 'salesman', 'pageSize': 200, 'status': 'active'}))['items'] as List).cast<Map<String, dynamic>>();
      if (!mounted) return;
      final ps = await context.cache.products();
      if (mounted) setState(() => (_salesmen = sm, _products = ps));
    }();
  }

  Future<void> _pick(String id) async {
    setState(() {
      _sm = id;
      _suggest = null;
      _qty.clear();
    });
    final r = await context.guard(() => context.api.get('/field/loads/suggest/$id'));
    if (r == null || !mounted) return;
    final list = (r as List).cast<Map>();
    setState(() {
      _suggest = list;
      for (final x in list) {
        final per = (x['innerPerOuter'] as num).toInt();
        final t = (x['toLoad'] as num).toInt();
        if (t > 0) _qty[x['productId']] = (t ~/ per, t % per);
      }
    });
  }

  Future<void> _issue() async {
    final s = S.of(context.session.language);
    final lines = [for (final e in _qty.entries) if (e.value.$1 + e.value.$2 > 0) {'productId': e.key, 'qtyOuter': e.value.$1, 'qtyInner': e.value.$2}];
    if (_sm == null || lines.isEmpty) return context.toast(s.t('common.required'), error: true);
    setState(() => _busy = true);
    final r = await context.guard(() => context.api.post('/field/loads', {'salesmanUserId': _sm, 'lines': lines}), success: s.t('common.saved'));
    if (mounted) setState(() => _busy = false);
    if (r != null && mounted) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    Widget field(String pid, bool outer, String label) {
      final cur = _qty[pid] ?? (0, 0);
      final v = outer ? cur.$1 : cur.$2;
      return SizedBox(
        width: 76,
        child: TextFormField(
          key: ValueKey('$pid-$outer-$_sm-${_suggest?.length}'),
          initialValue: v == 0 ? '' : '$v',
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          textAlign: TextAlign.center,
          decoration: deco(label).copyWith(isDense: true),
          onChanged: (t) {
            final n = int.tryParse(t) ?? 0;
            final c = _qty[pid] ?? (0, 0);
            _qty[pid] = outer ? (n, c.$2) : (c.$1, n);
          },
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(title: Text(s.t('load.issue'))),
      body: ListView(padding: const EdgeInsets.all(12), children: [
        DropdownButtonFormField<String>(
          initialValue: _sm,
          decoration: deco(s.t('route.salesman')),
          items: [for (final u in _salesmen) DropdownMenuItem(value: u['id'] as String, child: Text('${_smName(u, lang)} ${u['vehicleNo'] ?? ''}'))],
          onChanged: (v) => v == null ? null : _pick(v),
        ),
        if (_sm != null && _suggest == null) const LinearProgressIndicator(),
        if (_suggest != null) ...[
          gap(),
          Text(s.t('load.suggest'), style: Theme.of(context).textTheme.titleSmall),
          for (final p in _products)
            Builder(builder: (context) {
              final sg = _suggest!.where((x) => x['productId'] == p['id']).firstOrNull;
              return ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(productName(p, lang)),
                subtitle: sg == null ? null : Text('${s.t('load.booked')}: ${qtyStr(p, (sg['booked'] as num).toInt(), lang)} · ${s.t('load.onVehicle')}: ${qtyStr(p, (sg['onVehicle'] as num).toInt(), lang)}'),
                trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                  field(p['id'], true, s.t('unit.${p['outerUnit']}')),
                  const SizedBox(width: 6),
                  field(p['id'], false, s.t('unit.${p['innerUnit']}')),
                ]),
              );
            }),
        ],
        gap(80),
      ]),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: FilledButton.icon(style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)), onPressed: _busy || _sm == null ? null : _issue, icon: const Icon(Icons.local_shipping), label: Text(s.t('load.issue'))),
        ),
      ),
    );
  }
}

// ============================================================ Day closing (distributor)
class DayClosingScreen extends StatelessWidget {
  const DayClosingScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final key = GlobalKey<LoadedState<List>>();
    return Scaffold(
      appBar: AppBar(title: Text(s.t('close.title'))),
      body: Loaded<List>(
        key: key,
        load: () async => await context.api.get('/field/days') as List,
        builder: (context, rows, reload) => rows.isEmpty
            ? const Empty()
            : ListView(children: [
                for (final r in rows.cast<Map>())
                  Builder(builder: (context) {
                    final pend = (r['pendingDays'] as List).cast<Map>();
                    final target = pend.isNotEmpty ? pend.last['id'] : null;
                    return Card(
                      margin: const EdgeInsets.fromLTRB(12, 8, 12, 0),
                      child: ListTile(
                        title: Text('${_smName(r['salesman'], lang)} ${r['salesman']['vehicleNo'] ?? ''}'),
                        subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text('${s.t('sm.sales')}: ${Fmt.money(r['salesToday'], symbol: false)} · ${s.t('sm.collected')}: ${Fmt.money(r['collectedToday'], symbol: false)}'),
                          Text('${s.t('close.lastSync')}: ${r['lastSync'] == null ? '-' : Fmt.dateTime(r['lastSync'])}'),
                          gap(4),
                          r['today'] == null && pend.isEmpty
                              ? Pill(s.t('close.notStarted'), Colors.grey)
                              : pend.isEmpty
                                  ? Pill(s.t('close.settled'), Colors.green)
                                  : Pill(s.t('close.pending', {'n': pend.length}), pend.length > 1 ? Colors.red : Colors.orange),
                        ]),
                        isThreeLine: true,
                        trailing: target == null ? null : const Icon(Icons.chevron_right),
                        onTap: target == null
                            ? null
                            : () async {
                                final ok = await context.push<bool>(SettleScreen(dayId: target, salesman: r['salesman']));
                                if (ok == true) reload();
                              },
                      ),
                    );
                  }),
              ]),
      ),
    );
  }
}

class SettleScreen extends StatefulWidget {
  const SettleScreen({super.key, required this.dayId, required this.salesman});
  final String dayId;
  final Map salesman;
  @override
  State<SettleScreen> createState() => _SettleScreenState();
}

class _SettleScreenState extends State<SettleScreen> {
  final Map<String, int> _counted = {};
  final _cash = TextEditingController(), _remarks = TextEditingController();
  bool _busy = false;

  Future<void> _settle(Map sum) async {
    final s = S.of(context.session.language);
    if (_cash.text.trim().isEmpty) return context.toast(s.t('common.required'), error: true);
    setState(() => _busy = true);
    final r = await context.guard(() => context.api.post('/field/days/${widget.dayId}/settle', {
          'counted': [for (final v in (sum['vehicleStock'] as List).cast<Map>()) {'productId': v['productId'], 'qtyInner': _counted[v['productId']] ?? (v['qtyInner'] as num).toInt()}],
          'cashReceived': num.tryParse(_cash.text.trim()) ?? 0,
          if (_remarks.text.trim().isNotEmpty) 'remarks': _remarks.text.trim(),
        }));
    if (!mounted) return;
    setState(() => _busy = false);
    if (r == null) return;
    await showDialog(
      context: context,
      builder: (d) => AlertDialog(
        title: Text(s.t('close.settled')),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(s.t('close.result', {'c': Fmt.money(r['cashDiff'])})),
          for (final x in (r['stockDiff'] as List? ?? []).cast<Map>()) Text('${x['productCode'] ?? ''} ${x['diff'] ?? ''} · ${Fmt.money(x['value'])}'),
        ]),
        actions: [FilledButton(onPressed: () => Navigator.pop(d), child: Text(s.t('common.close')))],
      ),
    );
    if (mounted) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    return Scaffold(
      appBar: AppBar(title: Text('${s.t('close.title')} · ${_smName(widget.salesman, lang)}')),
      body: Loaded<Map>(
        load: () async => await context.api.get('/field/days/${widget.dayId}/summary') as Map,
        builder: (context, sum, _) {
          final t = sum['totals'] as Map;
          Widget row(String k, dynamic v, {bool bold = false}) => ListTile(dense: true, title: Text(s.t(k)), trailing: Ltr(Fmt.money(v, symbol: false), style: bold ? const TextStyle(fontWeight: FontWeight.bold, fontSize: 16) : null));
          return ListView(padding: const EdgeInsets.only(bottom: 100), children: [
            ListTile(title: Text([for (final d in (sum['days'] as List).cast<Map>()) Fmt.date(d['date'])].join(', ')), subtitle: Text([for (final d in (sum['days'] as List).cast<Map>()) if (d['remarks'] != null) d['remarks']].join(' · '))),
            row('sm.sales', t['vanSales']),
            row('rcpt.delivery', t['deliveries']),
            row('act.return', t['returns']),
            row('close.otherMethods', t['otherMethods']),
            row('close.cashExpected', t['cashExpected'], bold: true),
            Padding(padding: const EdgeInsets.all(12), child: TextField(controller: _cash, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: deco(s.t('close.cashReceived')))),
            const Divider(),
            ListTile(title: Text(s.t('sm.vehicleStock'), style: Theme.of(context).textTheme.titleSmall), trailing: Text('${s.t('close.expected')} → ${s.t('close.counted')}')),
            for (final v in (sum['vehicleStock'] as List).cast<Map>())
              ListTile(
                title: Text(productName(v, lang)),
                subtitle: Text('${s.t('close.expected')}: ${qtyStr(v, (v['qtyInner'] as num).toInt(), lang)}'),
                trailing: Builder(builder: (context) {
                  final per = (v['innerPerOuter'] as num).toInt();
                  final total = _counted[v['productId']] ?? (v['qtyInner'] as num).toInt();
                  Widget f(bool outer) => SizedBox(
                        width: 80,
                        child: TextFormField(
                          initialValue: '${outer ? total ~/ per : total % per}',
                          keyboardType: TextInputType.number,
                          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                          textAlign: TextAlign.center,
                          decoration: deco(s.t('unit.${outer ? v['outerUnit'] : v['innerUnit']}')).copyWith(isDense: true),
                          onChanged: (x) {
                            final cur = _counted[v['productId']] ?? (v['qtyInner'] as num).toInt();
                            final n = int.tryParse(x) ?? 0;
                            _counted[v['productId']] = outer ? n * per + cur % per : (cur ~/ per) * per + n;
                          },
                        ),
                      );
                  return Row(mainAxisSize: MainAxisSize.min, children: [f(true), const SizedBox(width: 6), f(false)]);
                }),
              ),
            if ((sum['returnsStock'] as List).isNotEmpty) ...[
              ListTile(title: Text(s.t('close.returns'), style: Theme.of(context).textTheme.titleSmall)),
              for (final v in (sum['returnsStock'] as List).cast<Map>()) ListTile(dense: true, title: Text(productName(v, lang)), trailing: Ltr(qtyStr(v, (v['qtyInner'] as num).toInt(), lang))),
            ],
            Padding(padding: const EdgeInsets.all(12), child: TextField(controller: _remarks, decoration: deco(s.t('common.note')))),
            Padding(
              padding: const EdgeInsets.all(12),
              child: FilledButton.icon(style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)), onPressed: _busy ? null : () => _settle(sum), icon: const Icon(Icons.task_alt), label: Text(s.t('close.settle'))),
            ),
          ]);
        },
      ),
    );
  }
}

// ============================================================ ZM/SO discounts
class DiscountsScreen extends StatefulWidget {
  const DiscountsScreen({super.key});
  @override
  State<DiscountsScreen> createState() => _DiscountsScreenState();
}

class _DiscountsScreenState extends State<DiscountsScreen> {
  String _status = 'pending';
  final _key = GlobalKey<LoadedState<List>>();

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final session = context.watch<SessionController>();
    return Scaffold(
      appBar: AppBar(
        title: Text(s.t('zd.title')),
        actions: [if (session.can('discounts.rules')) IconButton(tooltip: s.t('zd.rules'), icon: const Icon(Icons.rule), onPressed: () => context.push(const DiscountRulesScreen()))],
      ),
      body: Column(children: [
        Padding(
          padding: const EdgeInsets.all(8),
          child: SegmentedButton<String>(
            segments: [ButtonSegment(value: 'pending', label: Text(s.t('status.pending'))), ButtonSegment(value: '', label: Text(s.t('common.all')))],
            selected: {_status},
            onSelectionChanged: (v) {
              setState(() => _status = v.first);
              _key.currentState?.reload();
            },
          ),
        ),
        Expanded(
          child: Loaded<List>(
            key: _key,
            load: () async => await context.api.get('/field/discounts', {if (_status.isNotEmpty) 'status': _status}) as List,
            builder: (context, rows, reload) => rows.isEmpty
                ? ListView(children: [Padding(padding: const EdgeInsets.all(48), child: Center(child: Text(s.t('zd.none'))))])
                : ListView(children: [
                    for (final d in rows.cast<Map>())
                      Card(
                        margin: const EdgeInsets.fromLTRB(12, 6, 12, 0),
                        child: Padding(
                          padding: const EdgeInsets.all(12),
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Row(children: [
                              Expanded(child: Text(nameOf(d['shop'], lang, en: 'shopName', ur: 'shopNameUr'), style: const TextStyle(fontWeight: FontWeight.bold))),
                              Ltr(Fmt.money(d['amount']), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                            ]),
                            Text('${d['bill']['billNo']} · ${Fmt.dateTime(d['bill']['billAt'])}'),
                            Text('${distName(d['distributor'], lang)} · ${_smName(d['salesman'], lang)}'),
                            Text('${s.t('money.gross')}: ${Fmt.money(d['bill']['gross'], symbol: false)}${d['percent'] != null ? ' · ${d['percent']}%' : ''}'),
                            if (d['note'] != null) Text('${d['note']}', style: const TextStyle(fontStyle: FontStyle.italic)),
                            if (d['reason'] != null) Text('${s.t('common.reason')}: ${d['reason']}'),
                            gap(6),
                            if (d['status'] == 'pending')
                              Row(children: [
                                Expanded(
                                  child: FilledButton(
                                    onPressed: () async {
                                      final r = await context.guard(() => context.api.post('/field/discounts/${d['id']}/confirm', {}));
                                      if (r != null) reload();
                                    },
                                    child: Text(s.t('zd.confirm')),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: OutlinedButton(
                                    onPressed: () async {
                                      final reason = await askText(context, s.t('zd.reject'));
                                      if (reason == null || !context.mounted) return;
                                      final r = await context.guard(() => context.api.post('/field/discounts/${d['id']}/reject', {'reason': reason}));
                                      if (r != null) reload();
                                    },
                                    child: Text(s.t('zd.reject')),
                                  ),
                                ),
                              ])
                            else
                              Pill(s.t('status.${d['status']}'), d['status'] == 'rejected' ? Colors.red : Colors.green),
                          ]),
                        ),
                      ),
                    gap(40),
                  ]),
          ),
        ),
      ]),
    );
  }
}

/// ZM: whether discounts given by SOs in the zone need confirmation (zone default and per SO).
class DiscountRulesScreen extends StatelessWidget {
  const DiscountRulesScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('zd.rules'))),
      body: Loaded<(Map, List<Map>)>(
        load: () async {
          final api = context.api;
          final r = await api.get('/field/discount-rules') as Map;
          final sos = ((await api.get('/users', {'roleCode': 'so', 'pageSize': 200}))['items'] as List).cast<Map>();
          return (r, sos);
        },
        builder: (context, data, reload) {
          final rules = (data.$1['rules'] as List).cast<Map>();
          final zone = rules.where((r) => r['soUserId'] == null).firstOrNull;
          final zoneOn = zone?['confirmationRequired'] as bool? ?? data.$1['zoneDefault'] == true;
          Future<void> set(String? so, bool v) async {
            final r = await context.guard(() => context.api.put('/field/discount-rules', {'soUserId': ?so, 'confirmationRequired': v}));
            if (r != null && context.mounted) await reload();
          }

          return ListView(children: [
            SwitchListTile(value: zoneOn, title: Text(s.t('zd.zoneRequired')), onChanged: (v) => set(null, v)),
            const Divider(),
            for (final so in data.$2)
              Builder(builder: (context) {
                final r = rules.where((x) => x['soUserId'] == so['id']).firstOrNull;
                return SwitchListTile(
                  value: r?['confirmationRequired'] as bool? ?? zoneOn,
                  title: Text(_smName(so, lang)),
                  subtitle: r == null ? Text(s.t('settings.default')) : null,
                  onChanged: (v) => set(so['id'], v),
                );
              }),
          ]);
        },
      ),
    );
  }
}

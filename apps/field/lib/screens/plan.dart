import 'package:material_ui/material_ui.dart';
import 'package:vital_core/vital_core.dart';

import '../ui.dart';

String _today() => Fmt.apiDate(DateTime.now());
String _tomorrow() => Fmt.apiDate(DateTime.now().add(const Duration(days: 1)));

/// The SO's morning plan: every distributor, planned deposit, order demand and live status.
class PlanScreen extends StatefulWidget {
  const PlanScreen({super.key});
  @override
  State<PlanScreen> createState() => _PlanScreenState();
}

class _PlanScreenState extends State<PlanScreen> {
  String _date = _today();
  final _list = GlobalKey<LoadedState<Map<String, dynamic>>>();

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('plan.title')), actions: [
        SegmentedButton<String>(
          showSelectedIcon: false,
          segments: [ButtonSegment(value: _today(), label: Text(s.t('plan.today'))), ButtonSegment(value: _tomorrow(), label: Text(s.t('plan.tomorrow')))],
          selected: {_date},
          onSelectionChanged: (v) {
            setState(() => _date = v.first);
            _list.currentState?.reload();
          },
        ),
        const SizedBox(width: 8),
      ]),
      body: Loaded<Map<String, dynamic>>(
        key: _list,
        load: () async => (await context.api.get('/deposit-plans', {'date': _date}) as Map).cast<String, dynamic>(),
        builder: (context, d, reload) {
          final lines = (d['lines'] as List).cast<Map<String, dynamic>>();
          final t = d['totals'] as Map;
          return ListView(padding: const EdgeInsets.all(12), children: [
            Card(
              color: Theme.of(context).colorScheme.primaryContainer,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(s.t('plan.totals', {'planned': t['planned'], 'total': t['distributors']})),
                  gap(8),
                  Wrap(spacing: 24, runSpacing: 8, children: [
                    _kv(context, s.t('plan.planned'), Fmt.money(t['plannedAmount'])),
                    _kv(context, s.t('plan.deposited'), Fmt.money(t['deposited'])),
                    _kv(context, s.t('plan.verified'), Fmt.money(t['verified'])),
                    _kv(context, s.t('plan.demand'), '${t['demandOuter']} ${s.t('qty.outer')}'),
                  ]),
                ]),
              ),
            ),
            for (final l in lines)
              Card(
                child: ListTile(
                  contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                  title: Text(distName({'code': l['code'], 'businessName': l['name'], 'businessNameUr': l['nameUr']}, lang)),
                  subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    gap(4),
                    Ltr('${Fmt.money(l['plannedAmount'])}  →  ${Fmt.money((l['deposited'] as num) + (l['verified'] as num))}'),
                    if ((l['demand'] as List).isNotEmpty) Text('${s.t('plan.demand')}: ${(l['demand'] as List).fold<num>(0, (a, x) => a + x['qtyOuter'])} ${s.t('qty.outer')}'),
                    if (l['orderNo'] != null) Ltr(s.t('plan.order', {'no': l['orderNo']})),
                    if (l['missedReason'] != null) Text(l['missedReason'], style: const TextStyle(color: Colors.red)),
                  ]),
                  trailing: Pill(s.t('plan.status.${l['status']}'), statusColor(l['status'])),
                  onTap: () async {
                    await context.push(PlanEditor(date: _date, line: l));
                    reload();
                  },
                ),
              ),
          ]);
        },
      ),
    );
  }
}

Widget _kv(BuildContext context, String k, String v) => Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
      Text(k, style: Theme.of(context).textTheme.labelSmall),
      Ltr(v, style: Theme.of(context).textTheme.titleMedium),
    ]);

/// Enter or change one distributor's plan for the day.
class PlanEditor extends StatefulWidget {
  const PlanEditor({super.key, required this.date, required this.line});
  final String date;
  final Map<String, dynamic> line;
  @override
  State<PlanEditor> createState() => _PlanEditorState();
}

class _PlanEditorState extends State<PlanEditor> {
  late Map<String, dynamic> _l = widget.line;
  late final _amount = TextEditingController(text: _l['lineId'] == null ? '' : '${_l['plannedAmount']}');
  late final _note = TextEditingController(text: _l['note'] ?? '');
  late String? _method = _l['method'];
  late final List<(String?, TextEditingController)> _demand = [
    for (final d in (_l['demand'] as List)) (d['productId'] as String?, TextEditingController(text: '${d['qtyOuter']}')),
  ];
  List<Map<String, dynamic>> _products = [];
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    context.cache.products().then((p) {
      if (mounted) setState(() => _products = p);
    });
  }

  String get _path => '/deposit-plans/${widget.date}/${_l['distributorId']}';

  Future<void> _save() async {
    final amount = num.tryParse(_amount.text.trim());
    if (amount == null) return context.toast(context.tr('common.invalidNumber'), error: true);
    setState(() => _busy = true);
    final r = await context.guard(() => context.api.put(_path, {
          'plannedAmount': amount,
          'method': ?_method,
          'note': _note.text.trim().isEmpty ? null : _note.text.trim(),
          'demand': [
            for (final (p, q) in _demand)
              if (p != null && (int.tryParse(q.text) ?? 0) > 0) {'productId': p, 'qtyOuter': int.parse(q.text)},
          ],
        }), success: context.tr('common.saved'));
    if (mounted) {
      setState(() {
        _busy = false;
        if (r != null) _l = (r as Map).cast<String, dynamic>();
      });
    }
  }

  Future<void> _order() async {
    final r = await context.guard(() => context.api.post('$_path/order', {'submit': true}), success: context.tr('common.saved'));
    if (r != null && mounted) setState(() => _l = (r as Map).cast<String, dynamic>());
  }

  Future<void> _missed() async {
    final reason = await askText(context, context.tr('plan.missedReason'));
    if (reason == null || !mounted) return;
    final r = await context.guard(() => context.api.post('$_path/missed-reason', {'reason': reason}));
    if (r != null && mounted) setState(() => _l = (r as Map).cast<String, dynamic>());
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final session = context.session;
    final editable = session.can('plans.manage') && widget.date.compareTo(Fmt.apiDate(DateTime.now())) >= 0;
    const methods = ['bank', 'cash', 'online', 'jazzcash', 'easypaisa', 'cheque'];
    return Scaffold(
      appBar: AppBar(title: Text(distName({'code': _l['code'], 'businessName': _l['name'], 'businessNameUr': _l['nameUr']}, lang))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Row(children: [
          Pill(s.t('plan.status.${_l['status']}'), statusColor(_l['status'])),
          const Spacer(),
          Text('${s.t('common.balance')}: '),
          Ltr(Fmt.money(_l['balance'])),
        ]),
        gap(),
        Wrap(spacing: 24, children: [
          _kv(context, s.t('plan.deposited'), Fmt.money(_l['deposited'])),
          _kv(context, s.t('plan.verified'), Fmt.money(_l['verified'])),
        ]),
        gap(16),
        TextField(controller: _amount, enabled: editable, keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: deco(s.t('plan.planned'))),
        gap(),
        DropdownButtonFormField<String>(
          initialValue: _method,
          decoration: deco(s.t('payment.method')),
          items: [for (final m in methods) DropdownMenuItem(value: m, child: Text(s.t('method.$m')))],
          onChanged: editable ? (v) => setState(() => _method = v) : null,
        ),
        gap(16),
        Text(s.t('plan.demand'), style: Theme.of(context).textTheme.titleSmall),
        for (final (i, (p, q)) in _demand.indexed)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Row(children: [
              Expanded(
                flex: 3,
                child: DropdownButtonFormField<String>(
                  initialValue: p,
                  isExpanded: true,
                  decoration: deco(s.t('qty.product')),
                  items: [for (final pr in _products) DropdownMenuItem(value: pr['id'] as String, child: Text(productName(pr, lang), overflow: TextOverflow.ellipsis))],
                  onChanged: editable ? (v) => setState(() => _demand[i] = (v, q)) : null,
                ),
              ),
              const SizedBox(width: 8),
              SizedBox(width: 90, child: TextField(controller: q, enabled: editable, keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: deco(s.t('qty.outer')))),
              if (editable) IconButton(onPressed: () => setState(() => _demand.removeAt(i)), icon: const Icon(Icons.delete_outline)),
            ]),
          ),
        if (editable)
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton.icon(onPressed: () => setState(() => _demand.add((null, TextEditingController(text: '1')))), icon: const Icon(Icons.add), label: Text(s.t('common.addLine'))),
          ),
        gap(),
        TextField(controller: _note, enabled: editable, decoration: deco(s.t('common.note'))),
        if (_l['missedReason'] != null) ...[gap(), Text('${s.t('plan.missedReason')}: ${_l['missedReason']}', style: const TextStyle(color: Colors.red))],
        if (_l['orderNo'] != null) ...[gap(), Ltr(s.t('plan.order', {'no': _l['orderNo']}))],
        gap(24),
        if (editable) SizedBox(height: 50, child: FilledButton(onPressed: _busy ? null : _save, child: Text(s.t('common.save')))),
        if (editable && _l['lineId'] != null && _l['orderId'] == null && (_l['demand'] as List).isNotEmpty && session.can('orders.create')) ...[
          gap(),
          SizedBox(height: 50, child: OutlinedButton.icon(onPressed: _order, icon: const Icon(Icons.receipt_long), label: Text(s.t('plan.makeOrder')))),
        ],
        if (session.can('plans.manage') && _l['lineId'] != null && ['planned', 'missed', 'short'].contains(_l['status'])) ...[
          gap(),
          TextButton(onPressed: _missed, child: Text(s.t('plan.missedReason'))),
        ],
      ]),
    );
  }
}

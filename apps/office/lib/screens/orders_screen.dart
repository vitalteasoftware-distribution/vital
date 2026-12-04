import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../lookups.dart';
import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';
import '../widgets/phase2.dart';
import 'dispatches_screen.dart';

const _statuses = ['submitted', 'ready', 'part_dispatched', 'dispatched', 'draft', 'cancelled'];

class OrdersScreen extends StatefulWidget {
  const OrdersScreen({super.key});
  @override
  State<OrdersScreen> createState() => _OrdersScreenState();
}

class _OrdersScreenState extends State<OrdersScreen> {
  final _table = GlobalKey<PagedTableState>();
  String? _status;

  Future<void> _open(Widget page) async {
    final l = context.read<Lookups>();
    await Navigator.push(context, MaterialPageRoute(builder: (_) => Provider.value(value: l, child: page)));
    _table.currentState?.reload();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    return Column(children: [
      PageHeader(title: s.t('nav.orders'), actions: [
        if (context.session.can('orders.create'))
          FilledButton.icon(onPressed: () => _open(const OrderEditor()), icon: const Icon(Icons.add), label: Text(s.t('order.new'))),
      ]),
      Padding(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 8),
        child: Wrap(spacing: 8, children: [
          ChoiceChip(label: Text(s.t('common.all')), selected: _status == null, onSelected: (_) => setState(() {
                _status = null;
                _table.currentState?.reload(page: 1);
              })),
          for (final st in _statuses)
            ChoiceChip(label: Text(s.t('status.$st')), selected: _status == st, onSelected: (_) => setState(() {
                  _status = st;
                  _table.currentState?.reload(page: 1);
                })),
        ]),
      ),
      Expanded(
        child: PagedTable(
          key: _table,
          load: (p, ps, q) => context.api.get('/orders', {'page': p, 'pageSize': ps, 'q': q, 'status': _status}),
          onTap: (r) => _open(OrderDetail(id: r['id'])),
          columns: [
            Col(s.t('order.no'), (r) => Ltr(r['orderNo'])),
            Col(s.t('common.date'), (r) => Ltr(Fmt.date(r['orderDate']))),
            Col(s.t('shop.distributor'), (r) => Text('${r['distributor']['code']} · ${nameOf(r['distributor'], lang, en: 'businessName', ur: 'businessNameUr')}')),
            Col(s.t('money.net'), (r) => Ltr(Fmt.money(r['net'])), numeric: true),
            Col(s.t('order.credit'), (r) {
              final over = (r['creditCheck']?['over'] ?? 0) as num;
              return over > 0
                  ? Tooltip(message: s.t('order.creditOver', {'amount': Fmt.money(over)}), child: const Icon(Icons.warning_amber, color: Colors.orange))
                  : const SizedBox();
            }),
            Col(s.t('order.source'), (r) => Text(s.t('order.source.${r['source']}'))),
            Col(s.t('common.status'), (r) => statusChip(s, r['status'])),
          ],
        ),
      ),
    ]);
  }
}

/// Credit check banner shared by the editor and detail pages.
Widget creditBanner(BuildContext context, S s, Map? c) {
  if (c == null || c['mode'] == 'off') return const SizedBox();
  final over = (c['over'] ?? 0) as num;
  final block = c['mode'] == 'block';
  final color = over == 0 ? Colors.green : (block ? Colors.red : Colors.orange);
  return Container(
    padding: const EdgeInsets.all(10),
    decoration: BoxDecoration(color: color.withValues(alpha: 0.1), border: Border.all(color: color), borderRadius: BorderRadius.circular(8)),
    child: Row(children: [
      Icon(over == 0 ? Icons.check_circle_outline : Icons.warning_amber, color: color),
      const SizedBox(width: 8),
      Expanded(
        child: Text(
          '${over == 0 ? s.t('order.creditOk') : s.t('order.creditOver', {'amount': Fmt.money(over)})} — '
          '${s.t('order.exposure')}: ${Fmt.money(c['exposure'])} / ${s.t('dist.creditLimit')}: ${Fmt.money(c['limit'])} (${s.t('credit.${c['mode']}')})',
        ),
      ),
    ]),
  );
}

/// New order or edit a draft. Prices, schemes and the credit check are previewed live.
class OrderEditor extends StatefulWidget {
  const OrderEditor({super.key, this.order});
  final Map<String, dynamic>? order;
  @override
  State<OrderEditor> createState() => _OrderEditorState();
}

class _Line {
  _Line(this.productId, int qty) : qty = TextEditingController(text: '$qty');
  String? productId;
  final TextEditingController qty;
}

class _OrderEditorState extends State<OrderEditor> {
  List<Map<String, dynamic>> _dists = [];
  List<Map<String, dynamic>> _products = [];
  String? _dist;
  final _note = TextEditingController();
  final List<_Line> _lines = [];
  Map<String, dynamic>? _preview;
  String? _error;
  Timer? _debounce;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final o = widget.order;
    if (o != null) {
      _dist = o['distributorId'];
      _note.text = o['note'] ?? '';
      for (final l in (o['lines'] as List).where((l) => l['isFree'] != true)) {
        _lines.add(_Line(l['productId'], l['qtyOuter']));
      }
    } else {
      _lines.add(_Line(null, 1));
    }
    final l = context.read<Lookups>();
    Future.wait([l.distributors(), l.products()]).then((r) {
      if (!mounted) return;
      setState(() {
        _dists = r[0].where((d) => d['status'] == 'active').toList();
        _products = r[1];
      });
      // A distributor user has exactly one distributor: pick it.
      if (_dist == null && _dists.length == 1) setState(() => _dist = _dists.first['id']);
      _refresh();
    });
  }

  @override
  void dispose() {
    _debounce?.cancel();
    super.dispose();
  }

  List<Map<String, dynamic>> get _body => [
        for (final l in _lines)
          if (l.productId != null && (int.tryParse(l.qty.text) ?? 0) > 0) {'productId': l.productId, 'qtyOuter': int.parse(l.qty.text)},
      ];

  void _refresh() {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 400), () async {
      if (_dist == null || _body.isEmpty) {
        setState(() => _preview = null);
        return;
      }
      try {
        final p = await context.api.post('/orders/preview', {'distributorId': _dist, 'lines': _body});
        if (mounted) {
          setState(() {
            _preview = p;
            _error = null;
          });
        }
      } on ApiException catch (e) {
        if (mounted) {
          setState(() {
            _preview = null;
            _error = e.message;
          });
        }
      }
    });
  }

  Future<void> _save(bool submit) async {
    if (_dist == null || _body.isEmpty) return;
    setState(() => _busy = true);
    final api = context.api;
    final r = await context.guard(() async {
      if (widget.order == null) {
        return api.post('/orders', {'distributorId': _dist, 'lines': _body, 'note': textOrNull(_note), 'submit': submit});
      }
      final id = widget.order!['id'];
      await api.patch('/orders/$id', {'lines': _body, 'note': textOrNull(_note)});
      return submit ? api.post('/orders/$id/submit') : api.get('/orders/$id');
    });
    if (!mounted) return;
    setState(() => _busy = false);
    if (r != null) {
      context.toast(context.tr('common.saved'));
      Navigator.pop(context, true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final p = _preview;
    final blocked = p != null && p['creditCheck']['mode'] == 'block' && (p['creditCheck']['over'] as num) > 0;
    return Scaffold(
      appBar: AppBar(title: Text(widget.order == null ? s.t('order.new') : '${s.t('common.edit')} ${widget.order!['orderNo']}')),
      body: ListView(padding: const EdgeInsets.all(24), children: [
        SizedBox(
          width: 520,
          child: dropdown<String>(
            s.t('shop.distributor'),
            _dist,
            {for (final d in _dists) d['id'] as String: '${d['code']} · ${nameOf(d, lang, en: 'businessName', ur: 'businessNameUr')}'},
            widget.order != null ? (_) {} : (v) {
              setState(() => _dist = v);
              _refresh();
            },
            required: true,
          ),
        ),
        const SizedBox(height: 16),
        for (final (i, l) in _lines.indexed)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Row(children: [
              Expanded(
                flex: 5,
                child: dropdown<String>(s.t('qty.product'), l.productId, {
                  for (final pr in _products) pr['id'] as String: '${pr['code']} · ${nameOf(pr, lang)}${pr['price'] == null ? ' (${s.t('price.none')})' : ''}',
                }, (v) {
                  setState(() => l.productId = v);
                  _refresh();
                }),
              ),
              const SizedBox(width: 12),
              SizedBox(
                width: 140,
                child: TextField(
                  controller: l.qty,
                  textDirection: TextDirection.ltr,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(labelText: s.t('qty.outer'), border: const OutlineInputBorder(), isDense: true),
                  onChanged: (_) => _refresh(),
                ),
              ),
              IconButton(
                tooltip: s.t('common.remove'),
                onPressed: _lines.length == 1 ? null : () => setState(() {
                  _lines.removeAt(i);
                  _refresh();
                }),
                icon: const Icon(Icons.delete_outline),
              ),
            ]),
          ),
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: TextButton.icon(onPressed: () => setState(() => _lines.add(_Line(null, 1))), icon: const Icon(Icons.add), label: Text(s.t('common.addLine'))),
        ),
        const SizedBox(height: 8),
        TextField(controller: _note, decoration: InputDecoration(labelText: s.t('common.note'), border: const OutlineInputBorder(), isDense: true)),
        const SizedBox(height: 16),
        if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
        if (p != null) ...[
          creditBanner(context, s, p['creditCheck']),
          const SizedBox(height: 12),
          simpleTable(
            [s.t('qty.product'), s.t('qty.outer'), s.t('qty.kg'), s.t('money.rate'), s.t('money.gross'), s.t('money.discount'), s.t('money.net')],
            [
              for (final l in (p['lines'] as List).cast<Map>())
                [
                  Text('${productLabel(l, lang)}${l['isFree'] == true ? ' — ${s.t('common.free')}' : ''}'),
                  Ltr('${l['qtyOuter']}'),
                  Ltr((l['kg'] as num).toStringAsFixed(2)),
                  Ltr(Fmt.money(l['unitPrice'], symbol: false)),
                  Ltr(Fmt.money(l['gross'], symbol: false)),
                  Ltr(Fmt.money(l['discount'], symbol: false)),
                  Ltr(Fmt.money(l['net'], symbol: false)),
                ],
            ],
            numeric: {1, 2, 3, 4, 5, 6},
          ),
          const SizedBox(height: 8),
          if ((p['schemesApplied'] as List).isNotEmpty)
            Text('${s.t('order.schemes')}: ${(p['schemesApplied'] as List).map((x) => '${x['code']} (${Fmt.money(x['benefit'])})').join(', ')}'),
          const SizedBox(height: 8),
          Wrap(spacing: 32, children: [
            kv(context, s.t('money.gross'), Fmt.money(p['gross']), ltr: true),
            kv(context, s.t('money.discount'), Fmt.money(p['discount']), ltr: true),
            kv(context, s.t('money.net'), Fmt.money(p['net']), ltr: true, bold: true),
          ]),
        ],
        const SizedBox(height: 24),
        Wrap(spacing: 12, children: [
          OutlinedButton(onPressed: _busy || p == null ? null : () => _save(false), child: Text(s.t('order.saveDraft'))),
          FilledButton(onPressed: _busy || p == null || blocked ? null : () => _save(true), child: Text(s.t('order.submit'))),
        ]),
      ]),
    );
  }
}

class OrderDetail extends StatefulWidget {
  const OrderDetail({super.key, required this.id});
  final String id;
  @override
  State<OrderDetail> createState() => _OrderDetailState();
}

class _OrderDetailState extends State<OrderDetail> {
  Map<String, dynamic>? _o;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final o = await context.guard(() => context.api.get('/orders/${widget.id}'));
    if (mounted && o != null) setState(() => _o = o);
  }

  Future<void> _act(String action, {String? reason}) async {
    final r = await context.guard(() => context.api.post('/orders/${widget.id}/$action', reason == null ? {} : {'reason': reason}), success: context.tr('common.saved'));
    if (r != null && mounted) setState(() => _o = (r as Map).cast<String, dynamic>());
  }

  Future<void> _dispatch() async {
    final s = context.sRead;
    final lang = context.session.language;
    final o = _o!;
    final open = (o['lines'] as List).cast<Map>().where((l) => (l['remaining'] as int) > 0).toList();
    final qty = {for (final l in open) l['id'] as String: TextEditingController(text: '${l['remaining']}')};
    final vehicle = TextEditingController();
    final driver = TextEditingController();
    Map<String, dynamic>? result;
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t('dispatch.title', {'no': o['orderNo']}),
        width: 680,
        fields: (c, set) => [
          Text(s.t('dispatch.hint'), style: Theme.of(c).textTheme.bodySmall),
          for (final l in open)
            Row(children: [
              Expanded(child: Text('${productLabel(l, lang)}${l['isFree'] == true ? ' — ${s.t('common.free')}' : ''}')),
              Ltr('${s.t('order.remaining')}: ${l['remaining']}'),
              const SizedBox(width: 12),
              SizedBox(
                width: 110,
                child: textField(c, qty[l['id']]!, s.t('qty.outer'), number: true, integer: true,
                    validator: (v) => (int.tryParse(v) ?? 0) > (l['remaining'] as int) ? '≤ ${l['remaining']}' : null),
              ),
            ]),
          pair(textField(c, vehicle, s.t('common.vehicle'), ltr: true), textField(c, driver, s.t('common.driver'))),
        ],
        save: () async {
          result = await context.guard<dynamic>(() => context.api.post('/orders/${widget.id}/dispatch', {
                'lines': [for (final e in qty.entries) {'orderLineId': e.key, 'qtyOuter': int.tryParse(e.value.text) ?? 0}],
                'vehicleNo': textOrNull(vehicle),
                'driverName': textOrNull(driver),
              }));
          return result != null;
        },
      ),
    );
    await _load();
    if (ok == true && result != null && mounted) {
      final l = context.read<Lookups>();
      await Navigator.push(context, MaterialPageRoute(builder: (_) => Provider.value(value: l, child: DispatchDetail(id: result!['id']))));
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final session = context.session;
    final o = _o;
    if (o == null) return Scaffold(appBar: AppBar(), body: const Center(child: CircularProgressIndicator()));
    final st = o['status'] as String;
    final lines = (o['lines'] as List).cast<Map>();
    return Scaffold(
      appBar: AppBar(
        title: Row(children: [Ltr(o['orderNo']), const SizedBox(width: 12), statusChip(s, st)]),
        actions: [
          if (st == 'draft' && session.can('orders.create')) ...[
            TextButton(
              onPressed: () async {
                final l = context.read<Lookups>();
                await Navigator.push(context, MaterialPageRoute(builder: (_) => Provider.value(value: l, child: OrderEditor(order: o))));
                _load();
              },
              child: Text(s.t('common.edit')),
            ),
            FilledButton(onPressed: () => _act('submit'), child: Text(s.t('order.submit'))),
          ],
          if (st == 'submitted' && session.can('orders.approve')) FilledButton(onPressed: () => _act('approve'), child: Text(s.t('order.approve'))),
          if (['ready', 'part_dispatched'].contains(st) && session.can('dispatch.manage'))
            FilledButton.icon(onPressed: _dispatch, icon: const Icon(Icons.local_shipping), label: Text(s.t('order.dispatch'))),
          if (['draft', 'submitted', 'ready', 'part_dispatched'].contains(st) && session.can('orders.approve'))
            TextButton(
              onPressed: () async {
                final reason = await askReason(context, s.t(st == 'part_dispatched' ? 'order.closeRest' : 'order.cancel'));
                if (reason != null) _act('cancel', reason: reason);
              },
              child: Text(s.t(st == 'part_dispatched' ? 'order.closeRest' : 'order.cancel')),
            ),
          const SizedBox(width: 12),
        ],
      ),
      body: ListView(padding: const EdgeInsets.all(24), children: [
        Wrap(spacing: 32, runSpacing: 12, children: [
          kv(context, s.t('shop.distributor'), '${o['distributor']['code']} · ${nameOf(o['distributor'], lang, en: 'businessName', ur: 'businessNameUr')}'),
          kv(context, s.t('order.date'), Fmt.date(o['orderDate']), ltr: true),
          kv(context, s.t('common.depot'), nameOf(o['depot'], lang)),
          kv(context, s.t('order.source'), s.t('order.source.${o['source']}')),
          kv(context, s.t('money.gross'), Fmt.money(o['gross']), ltr: true),
          kv(context, s.t('money.discount'), Fmt.money(o['discount']), ltr: true),
          kv(context, s.t('money.net'), Fmt.money(o['net']), ltr: true, bold: true),
          if (o['note'] != null) kv(context, s.t('common.note'), o['note']),
          if (o['cancelReason'] != null) kv(context, s.t('common.reason'), o['cancelReason']),
        ]),
        const SizedBox(height: 16),
        creditBanner(context, s, o['creditCheck']),
        const SizedBox(height: 16),
        simpleTable(
          [s.t('qty.product'), s.t('qty.outer'), s.t('qty.kg'), s.t('money.rate'), s.t('money.discount'), s.t('money.net'), s.t('order.dispatched'), s.t('order.remaining')],
          [
            for (final l in lines)
              [
                Text('${productLabel(l, lang)}${l['isFree'] == true ? ' — ${s.t('common.free')} (${l['schemeCode']})' : ''}'),
                Ltr('${l['qtyOuter']}'),
                Ltr((l['kg'] as num).toStringAsFixed(2)),
                Ltr(Fmt.money(l['unitPrice'], symbol: false)),
                Ltr(Fmt.money(l['discount'], symbol: false)),
                Ltr(Fmt.money(l['net'], symbol: false)),
                Ltr('${l['qtyDispatched']}'),
                Ltr('${l['remaining']}'),
              ],
          ],
          numeric: {1, 2, 3, 4, 5, 6, 7},
        ),
        if ((o['schemesApplied'] as List).isNotEmpty) ...[
          const SizedBox(height: 8),
          Text('${s.t('order.schemes')}: ${(o['schemesApplied'] as List).map((x) => '${x['code']} (${Fmt.money(x['benefit'])})').join(', ')}'),
        ],
        if ((o['dispatches'] as List).isNotEmpty) ...[
          const SizedBox(height: 24),
          Text(s.t('nav.dispatches'), style: Theme.of(context).textTheme.titleMedium),
          for (final d in (o['dispatches'] as List).cast<Map>())
            ListTile(
              leading: const Icon(Icons.local_shipping_outlined),
              title: Ltr('${d['invoiceNo']} · ${Fmt.date(d['dispatchDate'])}'),
              subtitle: Ltr(Fmt.money(d['net'])),
              trailing: statusChip(s, d['status']),
              onTap: () async {
                final l = context.read<Lookups>();
                await Navigator.push(context, MaterialPageRoute(builder: (_) => Provider.value(value: l, child: DispatchDetail(id: d['id']))));
                _load();
              },
            ),
        ],
      ]),
    );
  }
}

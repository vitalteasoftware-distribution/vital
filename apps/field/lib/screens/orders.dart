import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:vital_core/vital_core.dart';

import '../ui.dart';

class OrdersScreen extends StatelessWidget {
  const OrdersScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final key = GlobalKey<LoadedState<List<Map<String, dynamic>>>>();
    return Scaffold(
      appBar: AppBar(title: Text(s.t('tab.orders'))),
      floatingActionButton: context.session.can('orders.create')
          ? FloatingActionButton.extended(
              onPressed: () async {
                await context.push(const OrderForm());
                key.currentState?.reload();
              },
              icon: const Icon(Icons.add),
              label: Text(s.t('order.new')),
            )
          : null,
      body: Loaded<List<Map<String, dynamic>>>(
        key: key,
        load: () async => ((await context.api.get('/orders', {'pageSize': 100}))['items'] as List).cast(),
        builder: (context, items, reload) => items.isEmpty
            ? const Empty()
            : ListView.separated(
                padding: const EdgeInsets.only(bottom: 88),
                itemCount: items.length,
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (context, i) {
                  final o = items[i];
                  return ListTile(
                    title: Text(distName(o['distributor'], lang)),
                    subtitle: Ltr('${o['orderNo']} · ${Fmt.date(o['orderDate'])} · ${Fmt.money(o['net'])}'),
                    trailing: Pill(s.t('status.${o['status']}'), statusColor(o['status'])),
                    onTap: () => context.push(OrderView(id: o['id'])),
                  );
                },
              ),
      ),
    );
  }
}

/// New order with live prices, schemes and credit check.
class OrderForm extends StatefulWidget {
  const OrderForm({super.key});
  @override
  State<OrderForm> createState() => _OrderFormState();
}

class _OrderFormState extends State<OrderForm> {
  List<Map<String, dynamic>> _dists = [];
  List<Map<String, dynamic>> _products = [];
  String? _dist;
  final List<(String?, TextEditingController)> _lines = [(null, TextEditingController(text: '1'))];
  Map<String, dynamic>? _preview;
  String? _error;
  Timer? _t;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    Future.wait([context.cache.distributors(), context.cache.products()]).then((r) {
      if (!mounted) return;
      setState(() {
        _dists = r[0];
        _products = r[1];
        if (_dists.length == 1) _dist = _dists.first['id'];
      });
    });
  }

  List<Map<String, dynamic>> get _body => [
        for (final (p, q) in _lines)
          if (p != null && (int.tryParse(q.text) ?? 0) > 0) {'productId': p, 'qtyOuter': int.parse(q.text)},
      ];

  void _refresh() {
    _t?.cancel();
    _t = Timer(const Duration(milliseconds: 500), () async {
      if (_dist == null || _body.isEmpty) return setState(() => _preview = null);
      try {
        final p = await context.api.post('/orders/preview', {'distributorId': _dist, 'lines': _body});
        if (mounted) setState(() => (_preview = p, _error = null));
      } on ApiException catch (e) {
        if (mounted) setState(() => (_preview = null, _error = e.message));
      }
    });
  }

  Future<void> _submit() async {
    setState(() => _busy = true);
    final r = await context.guard(() => context.api.post('/orders', {'distributorId': _dist, 'lines': _body, 'submit': true}), success: context.tr('common.saved'));
    if (!mounted) return;
    setState(() => _busy = false);
    if (r != null) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final p = _preview;
    final c = p?['creditCheck'] as Map?;
    final over = (c?['over'] ?? 0) as num;
    final blocked = c != null && c['mode'] == 'block' && over > 0;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('order.new'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        if (_dists.length != 1)
          DropdownButtonFormField<String>(
            initialValue: _dist,
            isExpanded: true,
            decoration: deco(s.t('shop.distributor')),
            items: [for (final d in _dists) DropdownMenuItem(value: d['id'] as String, child: Text(distName(d, lang), overflow: TextOverflow.ellipsis))],
            onChanged: (v) {
              setState(() => _dist = v);
              _refresh();
            },
          ),
        for (final (i, (pid, q)) in _lines.indexed)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Row(children: [
              Expanded(
                child: DropdownButtonFormField<String>(
                  initialValue: pid,
                  isExpanded: true,
                  decoration: deco(s.t('qty.product')),
                  items: [for (final pr in _products) DropdownMenuItem(value: pr['id'] as String, child: Text(productName(pr, lang), overflow: TextOverflow.ellipsis))],
                  onChanged: (v) {
                    setState(() => _lines[i] = (v, q));
                    _refresh();
                  },
                ),
              ),
              const SizedBox(width: 8),
              SizedBox(width: 80, child: TextField(controller: q, keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: deco(s.t('qty.outer')), onChanged: (_) => _refresh())),
              IconButton(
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
          child: TextButton.icon(onPressed: () => setState(() => _lines.add((null, TextEditingController(text: '1')))), icon: const Icon(Icons.add), label: Text(s.t('common.addLine'))),
        ),
        if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
        if (p != null) ...[
          for (final l in (p['lines'] as List).cast<Map>())
            ListTile(
              dense: true,
              title: Text('${productName(l, lang)}${l['isFree'] == true ? ' — ${s.t('common.free')}' : ''}'),
              subtitle: Ltr('${l['qtyOuter']} × ${Fmt.money(l['unitPrice'], symbol: false)}  ·  ${(l['kg'] as num).toStringAsFixed(1)} kg'),
              trailing: Ltr(Fmt.money(l['net'], symbol: false)),
            ),
          if ((p['schemesApplied'] as List).isNotEmpty)
            Text('${s.t('order.schemes')}: ${(p['schemesApplied'] as List).map((x) => x['code']).join(', ')}', style: const TextStyle(color: Colors.green)),
          gap(8),
          Row(children: [Expanded(child: Text(s.t('money.net'), style: Theme.of(context).textTheme.titleMedium)), Ltr(Fmt.money(p['net']), style: Theme.of(context).textTheme.titleLarge)]),
          if (over > 0) ...[
            gap(8),
            Container(
              padding: const EdgeInsets.all(10),
              color: (blocked ? Colors.red : Colors.orange).withValues(alpha: 0.12),
              child: Text(s.t('order.creditOver', {'amount': Fmt.money(over)}), style: TextStyle(color: blocked ? Colors.red : Colors.orange.shade900)),
            ),
          ],
        ],
        gap(24),
        SizedBox(height: 52, child: FilledButton(onPressed: _busy || p == null || blocked ? null : _submit, child: Text(s.t('order.submit')))),
      ]),
    );
  }
}

class OrderView extends StatelessWidget {
  const OrderView({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('tab.orders'))),
      body: Loaded<Map<String, dynamic>>(
        load: () async => (await context.api.get('/orders/$id') as Map).cast(),
        builder: (context, o, _) => ListView(padding: const EdgeInsets.all(16), children: [
          Row(children: [Expanded(child: Ltr(o['orderNo'], style: Theme.of(context).textTheme.titleLarge)), Pill(s.t('status.${o['status']}'), statusColor(o['status']))]),
          Text(distName(o['distributor'], lang)),
          Ltr(Fmt.date(o['orderDate'])),
          const Divider(),
          for (final l in (o['lines'] as List).cast<Map>())
            ListTile(
              dense: true,
              title: Text('${productName(l, lang)}${l['isFree'] == true ? ' — ${s.t('common.free')}' : ''}'),
              subtitle: Ltr('${l['qtyOuter']} ${s.t('qty.outer')} · ${s.t('order.dispatched')}: ${l['qtyDispatched']}'),
              trailing: Ltr(Fmt.money(l['net'], symbol: false)),
            ),
          const Divider(),
          Row(children: [Expanded(child: Text(s.t('money.net'))), Ltr(Fmt.money(o['net']), style: Theme.of(context).textTheme.titleLarge)]),
          for (final d in (o['dispatches'] as List).cast<Map>())
            ListTile(
              leading: const Icon(Icons.local_shipping_outlined),
              title: Ltr('${d['invoiceNo']} · ${Fmt.date(d['dispatchDate'])}'),
              trailing: Pill(s.t('status.${d['status']}'), statusColor(d['status'])),
            ),
        ]),
      ),
    );
  }
}

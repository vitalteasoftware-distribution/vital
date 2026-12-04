import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../lookups.dart';
import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';
import '../widgets/phase2.dart';

class StockScreen extends StatefulWidget {
  const StockScreen({super.key});
  @override
  State<StockScreen> createState() => _StockScreenState();
}

class _StockScreenState extends State<StockScreen> {
  final _table = GlobalKey<PagedTableState>();
  final _expiry = GlobalKey<PagedTableState>();
  String _kind = 'depot';
  String? _owner;
  bool _byBatch = false;
  List<Map<String, dynamic>> _dists = [];

  @override
  void initState() {
    super.initState();
    if (context.session.profile!.roleCode == 'depot_keeper') _owner = context.session.profile!.json['depotId'];
    context.read<Lookups>().distributors().then((d) {
      if (mounted) setState(() => _dists = d);
    });
  }

  String _ownerName(String? id, String lang) {
    final l = context.read<Lookups>();
    final depot = l.depotName(id, lang);
    if (depot.isNotEmpty) return depot;
    final d = _dists.where((x) => x['id'] == id).firstOrNull;
    return d == null ? '' : '${d['code']} · ${nameOf(d, lang, en: 'businessName', ur: 'businessNameUr')}';
  }

  void _reload() {
    _table.currentState?.reload();
    _expiry.currentState?.reload();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final l = context.read<Lookups>();
    final canManage = context.session.can('stock.manage');
    final distSide = _kind.startsWith('distributor');
    final owners = distSide
        ? {for (final d in _dists) d['id'] as String: '${d['code']} · ${nameOf(d, lang, en: 'businessName', ur: 'businessNameUr')}'}
        : {for (final d in l.depots) d['id'] as String: nameOf(d, lang)};
    final qtyCols = [
      Col(s.t('qty.outer'), (r) => Ltr('${r['outer']}'), numeric: true),
      Col(s.t('qty.inner'), (r) => Ltr('${r['inner']}'), numeric: true),
      Col(s.t('qty.kg'), (r) => Ltr((r['kg'] as num).toStringAsFixed(2)), numeric: true),
    ];
    return DefaultTabController(
      length: 2,
      child: Column(children: [
        PageHeader(title: s.t('nav.stock'), actions: [
          if (canManage) OutlinedButton.icon(onPressed: () => _adjust(), icon: const Icon(Icons.tune), label: Text(s.t('stock.adjust'))),
          if (canManage) FilledButton.icon(onPressed: () => _productionIn(), icon: const Icon(Icons.add_box_outlined), label: Text(s.t('stock.productionIn'))),
        ]),
        TabBar(tabs: [Tab(text: s.t('stock.onHand')), Tab(text: s.t('stock.nearExpiry'))]),
        Expanded(
          child: TabBarView(children: [
            Column(children: [
              const SizedBox(height: 12),
              Expanded(
                child: PagedTable(
                  key: _table,
                  searchable: false,
                  load: (_, _, _) => context.api.get('/stock', {'kind': _kind, 'ownerId': _owner, 'byBatch': '$_byBatch'}),
                  filters: [
                    SizedBox(
                      width: 210,
                      child: dropdown<String>(s.t('stock.location'), _kind, {
                        for (final k in ['depot', 'depot_returns', 'distributor', 'distributor_returns']) k: s.t('stock.kind.$k'),
                      }, (v) {
                        setState(() {
                          _kind = v!;
                          if (context.session.profile!.roleCode != 'depot_keeper') _owner = null;
                        });
                        _table.currentState?.reload();
                      }),
                    ),
                    SizedBox(
                      width: 260,
                      child: dropdown<String>(distSide ? s.t('shop.distributor') : s.t('common.depot'), _owner, owners, (v) {
                        setState(() => _owner = v);
                        _table.currentState?.reload();
                      }, allowEmpty: true, emptyLabel: s.t('common.all')),
                    ),
                    FilterChip(label: Text(s.t('stock.byBatch')), selected: _byBatch, onSelected: (v) {
                      setState(() => _byBatch = v);
                      _table.currentState?.reload();
                    }),
                  ],
                  columns: [
                    Col(distSide ? s.t('shop.distributor') : s.t('common.depot'), (r) => Text(_ownerName(r['ownerId'], lang))),
                    Col(s.t('qty.product'), (r) => Text(productLabel(r, lang))),
                    if (_byBatch) Col(s.t('qty.batch'), (r) => Ltr(r['batchNo'] ?? '')),
                    if (_byBatch) Col(s.t('qty.expiry'), (r) => Ltr(Fmt.date(r['expiryDate']))),
                    ...qtyCols,
                  ],
                ),
              ),
            ]),
            Column(children: [
              const SizedBox(height: 12),
              Expanded(
                child: PagedTable(
                  key: _expiry,
                  searchable: false,
                  load: (_, _, _) => context.api.get('/stock/near-expiry'),
                  columns: [
                    Col(s.t('common.depot'), (r) => Text(_ownerName(r['ownerId'], lang))),
                    Col(s.t('qty.product'), (r) => Text(productLabel(r, lang))),
                    Col(s.t('qty.batch'), (r) => Ltr(r['batchNo'] ?? '')),
                    Col(s.t('qty.expiry'), (r) {
                      final expired = DateTime.parse(r['expiryDate']).isBefore(DateTime.now());
                      return Ltr(Fmt.date(r['expiryDate']), style: TextStyle(color: expired ? Colors.red : Colors.orange.shade800, fontWeight: FontWeight.w600));
                    }),
                    ...qtyCols,
                  ],
                ),
              ),
            ]),
          ]),
        ),
      ]),
    );
  }

  Future<void> _productionIn() async {
    final s = context.sRead;
    final lang = context.session.language;
    final l = context.read<Lookups>();
    final products = await l.products();
    if (!mounted) return;
    String? depot = l.depots.where((d) => d['isCentral'] == true).firstOrNull?['id'];
    final note = TextEditingController();
    final rows = <Map<String, dynamic>>[_newProdRow()];
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t('stock.productionIn'),
        width: 860,
        fields: (c, set) => [
          pair(
            dropdown<String>(s.t('common.depot'), depot, {for (final d in l.depots) d['id'] as String: nameOf(d, lang)}, (v) => depot = v, required: true, context: c),
            textField(c, note, s.t('common.note')),
          ),
          for (final (i, r) in rows.indexed)
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(
                flex: 4,
                child: dropdown<String>(s.t('qty.product'), r['productId'], {for (final p in products) p['id'] as String: '${p['code']} · ${nameOf(p, lang)}'},
                    (v) => r['productId'] = v, required: true, context: c),
              ),
              const SizedBox(width: 8),
              Expanded(flex: 2, child: textField(c, r['batch'], s.t('stock.batchNo'), required: true, ltr: true)),
              const SizedBox(width: 8),
              Expanded(flex: 2, child: DateField(label: s.t('qty.expiry'), value: r['expiry'], required: true, onChanged: (v) => set(() => r['expiry'] = v))),
              const SizedBox(width: 8),
              Expanded(flex: 2, child: textField(c, r['qty'], s.t('qty.outer'), required: true, number: true, integer: true)),
              IconButton(onPressed: rows.length == 1 ? null : () => set(() => rows.removeAt(i)), icon: const Icon(Icons.delete_outline)),
            ]),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton.icon(onPressed: () => set(() => rows.add(_newProdRow())), icon: const Icon(Icons.add), label: Text(s.t('common.addLine'))),
          ),
        ],
        save: () async =>
            await context.guard(() => context.api.post('/stock/production-in', {
                  'depotId': depot,
                  'note': textOrNull(note),
                  'lines': [
                    for (final r in rows)
                      {'productId': r['productId'], 'batchNo': (r['batch'] as TextEditingController).text.trim(), 'expiryDate': r['expiry'], 'qtyOuter': int.parse((r['qty'] as TextEditingController).text)},
                  ],
                })) !=
            null,
      ),
    );
    if (ok == true) _reload();
  }

  Map<String, dynamic> _newProdRow() => {'productId': null, 'batch': TextEditingController(), 'expiry': null, 'qty': TextEditingController()};

  Future<void> _adjust() async {
    final s = context.sRead;
    final lang = context.session.language;
    final l = context.read<Lookups>();
    final products = await l.products();
    if (!mounted) return;
    String? depot = l.depots.where((d) => d['isCentral'] == true).firstOrNull?['id'];
    String type = 'count';
    final reason = TextEditingController();
    final rows = <Map<String, dynamic>>[_newAdjRow()];
    Future<void> loadBatches(Map<String, dynamic> r, StateSetter set) async {
      final b = await context.api.get('/stock/batches/${r['productId']}');
      set(() {
        r['batches'] = (b as List).cast<Map>();
        r['batchId'] = null;
      });
    }

    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t('stock.adjust'),
        width: 820,
        fields: (c, set) => [
          pair(
            dropdown<String>(s.t('common.depot'), depot, {for (final d in l.depots) d['id'] as String: nameOf(d, lang)}, (v) => depot = v, required: true, context: c),
            dropdown<String>(s.t('scheme.type'), type, {for (final t in ['count', 'damage', 'write_off']) t: s.t('adjust.$t')}, (v) => set(() => type = v!)),
          ),
          textField(c, reason, s.t('common.reason'), required: true),
          if (type == 'count') Text(s.t('adjust.countHint'), style: Theme.of(c).textTheme.bodySmall),
          for (final (i, r) in rows.indexed)
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(
                flex: 4,
                child: dropdown<String>(s.t('qty.product'), r['productId'], {for (final p in products) p['id'] as String: '${p['code']} · ${nameOf(p, lang)}'}, (v) {
                  r['productId'] = v;
                  loadBatches(r, set);
                }, required: true, context: c),
              ),
              const SizedBox(width: 8),
              Expanded(
                flex: 3,
                child: dropdown<String>(s.t('qty.batch'), r['batchId'], {
                  for (final b in (r['batches'] as List<Map>)) b['id'] as String: '${b['batchNo']} (${Fmt.date(b['expiryDate'])})',
                }, (v) => r['batchId'] = v, required: true, context: c),
              ),
              const SizedBox(width: 8),
              Expanded(flex: 2, child: textField(c, r['outer'], s.t('qty.outer'), number: true, integer: true, signed: type == 'count')),
              const SizedBox(width: 8),
              Expanded(flex: 2, child: textField(c, r['inner'], s.t('qty.inner'), number: true, integer: true, signed: type == 'count')),
              IconButton(onPressed: rows.length == 1 ? null : () => set(() => rows.removeAt(i)), icon: const Icon(Icons.delete_outline)),
            ]),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton.icon(onPressed: () => set(() => rows.add(_newAdjRow())), icon: const Icon(Icons.add), label: Text(s.t('common.addLine'))),
          ),
        ],
        save: () async =>
            await context.guard(() => context.api.post('/stock/adjustments', {
                  'depotId': depot,
                  'type': type,
                  'reason': reason.text.trim(),
                  'lines': [
                    for (final r in rows)
                      {
                        'productId': r['productId'],
                        'batchId': r['batchId'],
                        'qtyOuter': int.tryParse((r['outer'] as TextEditingController).text) ?? 0,
                        'qtyInner': int.tryParse((r['inner'] as TextEditingController).text) ?? 0,
                      },
                  ],
                })) !=
            null,
      ),
    );
    if (ok == true) _reload();
  }

  Map<String, dynamic> _newAdjRow() => {'productId': null, 'batchId': null, 'batches': <Map>[], 'outer': TextEditingController(), 'inner': TextEditingController()};
}

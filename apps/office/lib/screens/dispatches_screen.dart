import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../lookups.dart';
import '../widgets/common.dart';
import '../widgets/documents.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';
import '../widgets/phase2.dart';
import '../widgets/print_preview.dart';

class DispatchesScreen extends StatefulWidget {
  const DispatchesScreen({super.key});
  @override
  State<DispatchesScreen> createState() => _DispatchesScreenState();
}

class _DispatchesScreenState extends State<DispatchesScreen> {
  final _table = GlobalKey<PagedTableState>();
  String? _status;

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    return Column(children: [
      PageHeader(title: s.t('nav.dispatches')),
      Expanded(
        child: PagedTable(
          key: _table,
          load: (p, ps, q) => context.api.get('/dispatches', {'page': p, 'pageSize': ps, 'q': q, 'status': _status}),
          filters: [
            SizedBox(
              width: 200,
              child: dropdown<String>(s.t('common.status'), _status, {for (final x in ['dispatched', 'received', 'received_short']) x: s.t('status.$x')}, (v) {
                setState(() => _status = v);
                _table.currentState?.reload(page: 1);
              }, allowEmpty: true, emptyLabel: s.t('common.all')),
            ),
          ],
          onTap: (r) async {
            final l = context.read<Lookups>();
            await Navigator.push(context, MaterialPageRoute(builder: (_) => Provider.value(value: l, child: DispatchDetail(id: r['id']))));
            _table.currentState?.reload();
          },
          columns: [
            Col(s.t('dispatch.invoice'), (r) => Ltr(r['invoiceNo'])),
            Col(s.t('common.date'), (r) => Ltr(Fmt.date(r['dispatchDate']))),
            Col(s.t('shop.distributor'), (r) => Text('${r['distributor']['code']} · ${nameOf(r['distributor'], lang, en: 'businessName', ur: 'businessNameUr')}')),
            Col(s.t('common.vehicle'), (r) => Ltr(r['vehicleNo'] ?? '')),
            Col(s.t('money.net'), (r) => Ltr(Fmt.money(r['net'])), numeric: true),
            Col(s.t('common.status'), (r) => statusChip(s, r['status'])),
          ],
        ),
      ),
    ]);
  }
}

class DispatchDetail extends StatefulWidget {
  const DispatchDetail({super.key, required this.id});
  final String id;
  @override
  State<DispatchDetail> createState() => _DispatchDetailState();
}

class _DispatchDetailState extends State<DispatchDetail> {
  Map<String, dynamic>? _d;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final d = await context.guard(() => context.api.get('/dispatches/${widget.id}'));
    if (mounted && d != null) setState(() => _d = d);
  }

  Future<void> _print(String kind) async {
    final s = context.sRead;
    final company = Company(await context.read<Lookups>().company());
    if (!mounted) return;
    final d = _d!;
    final (title, pages) = switch (kind) {
      'invoice' => (s.t('dispatch.invoice'), invoicePages(company, d)),
      'gate' => (s.t('dispatch.gatePass'), gatePassPages(company, d)),
      _ => (s.t('dispatch.loadingList'), loadingListPages(company, d)),
    };
    await showPrintPreview(context, title: '$title ${d['invoiceNo']}', fileName: '${d['invoiceNo']}-$kind', pages: pages);
  }

  Future<void> _receive() async {
    final s = context.sRead;
    final lang = context.session.language;
    final lines = (_d!['lines'] as List).cast<Map>();
    final qty = {for (final l in lines) l['id'] as String: TextEditingController(text: '${l['qtyOuter']}')};
    final note = TextEditingController();
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t('dispatch.receive'),
        width: 640,
        fields: (c, set) => [
          Text(s.t('dispatch.receiveHint'), style: Theme.of(c).textTheme.bodySmall),
          for (final l in lines)
            Row(children: [
              Expanded(child: Text('${productLabel(l, lang)} · ${l['batchNo']}')),
              Ltr('${s.t('transfer.sent')}: ${l['qtyOuter']}'),
              const SizedBox(width: 12),
              SizedBox(
                width: 110,
                child: textField(c, qty[l['id']]!, s.t('transfer.received'), number: true, integer: true, required: true,
                    validator: (v) => (int.tryParse(v) ?? 0) > (l['qtyOuter'] as int) ? '≤ ${l['qtyOuter']}' : null),
              ),
            ]),
          textField(c, note, s.t('common.note')),
        ],
        save: () async =>
            await context.guard(() => context.api.post('/dispatches/${widget.id}/receive', {
                  'lines': [for (final e in qty.entries) {'lineId': e.key, 'qtyReceived': int.parse(e.value.text)}],
                  'note': textOrNull(note),
                })) !=
            null,
      ),
    );
    if (ok == true) _load();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final d = _d;
    if (d == null) return Scaffold(appBar: AppBar(), body: const Center(child: CircularProgressIndicator()));
    final dist = d['distributor'] as Map;
    final lines = (d['lines'] as List).cast<Map>();
    return Scaffold(
      appBar: AppBar(
        title: Row(children: [Ltr(d['invoiceNo']), const SizedBox(width: 12), statusChip(s, d['status'])]),
        actions: [
          PopupMenuButton<String>(
            tooltip: s.t('common.print'),
            onSelected: _print,
            itemBuilder: (_) => [
              PopupMenuItem(value: 'invoice', child: Text(s.t('dispatch.invoice'))),
              PopupMenuItem(value: 'gate', child: Text(s.t('dispatch.gatePass'))),
              PopupMenuItem(value: 'loading', child: Text(s.t('dispatch.loadingList'))),
            ],
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Row(children: [const Icon(Icons.print), const SizedBox(width: 6), Text(s.t('common.print'))]),
            ),
          ),
          if (d['status'] == 'dispatched' && context.session.can('dispatch.receive'))
            FilledButton(onPressed: _receive, child: Text(s.t('dispatch.receive'))),
          const SizedBox(width: 12),
        ],
      ),
      body: ListView(padding: const EdgeInsets.all(24), children: [
        Wrap(spacing: 32, runSpacing: 12, children: [
          kv(context, s.t('shop.distributor'), '${dist['code']} · ${nameOf(dist, lang, en: 'businessName', ur: 'businessNameUr')}'),
          kv(context, s.t('order.no'), d['orderNo'], ltr: true),
          kv(context, s.t('dispatch.gatePass'), d['gatePassNo'], ltr: true),
          kv(context, s.t('common.date'), Fmt.date(d['dispatchDate']), ltr: true),
          kv(context, s.t('common.depot'), nameOf(d['depot'], lang)),
          kv(context, s.t('common.vehicle'), d['vehicleNo'] ?? '—', ltr: true),
          kv(context, s.t('common.driver'), d['driverName'] ?? '—'),
          kv(context, s.t('qty.kg'), (d['totalKg'] as num).toStringAsFixed(2), ltr: true),
          kv(context, s.t('money.net'), Fmt.money(d['net']), ltr: true, bold: true),
          kv(context, s.t('dispatch.balanceAfter'), Fmt.money(d['balanceNow']), ltr: true),
        ]),
        const SizedBox(height: 16),
        simpleTable(
          [s.t('qty.product'), s.t('qty.batch'), s.t('qty.expiry'), s.t('qty.outer'), s.t('qty.kg'), s.t('money.net'), s.t('transfer.received')],
          [
            for (final l in lines)
              [
                Text('${productLabel(l, lang)}${l['isFree'] == true ? ' — ${s.t('common.free')}' : ''}'),
                Ltr(l['batchNo']),
                Ltr(Fmt.date(l['expiryDate'])),
                Ltr('${l['qtyOuter']}'),
                Ltr((l['kg'] as num).toStringAsFixed(2)),
                Ltr(Fmt.money(l['net'], symbol: false)),
                Ltr(l['qtyReceived'] == null ? '—' : '${l['qtyReceived']}'),
              ],
          ],
          numeric: {3, 4, 5, 6},
        ),
      ]),
    );
  }
}

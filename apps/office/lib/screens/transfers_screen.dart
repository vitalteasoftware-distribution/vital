import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../lookups.dart';
import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';
import '../widgets/phase2.dart';

class TransfersScreen extends StatefulWidget {
  const TransfersScreen({super.key});
  @override
  State<TransfersScreen> createState() => _TransfersScreenState();
}

class _TransfersScreenState extends State<TransfersScreen> {
  final _table = GlobalKey<PagedTableState>();
  String? _status;

  Future<void> _send() async {
    final s = context.sRead;
    final lang = context.session.language;
    final l = context.read<Lookups>();
    final products = await l.products();
    if (!mounted) return;
    String? from = context.session.profile!.json['depotId'] ?? l.depots.where((d) => d['isCentral'] == true).firstOrNull?['id'];
    String? to;
    final vehicle = TextEditingController();
    final driver = TextEditingController();
    final note = TextEditingController();
    final rows = <Map<String, dynamic>>[{'productId': null, 'qty': TextEditingController()}];
    final depots = {for (final d in l.depots) d['id'] as String: nameOf(d, lang)};
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t('transfer.new'),
        width: 700,
        fields: (c, set) => [
          pair(
            dropdown<String>(s.t('transfer.from'), from, depots, (v) => from = v, required: true, context: c),
            dropdown<String>(s.t('transfer.to'), to, depots, (v) => to = v, required: true, context: c),
          ),
          pair(textField(c, vehicle, s.t('common.vehicle'), ltr: true), textField(c, driver, s.t('common.driver'))),
          Text(s.t('dispatch.hint'), style: Theme.of(c).textTheme.bodySmall),
          for (final (i, r) in rows.indexed)
            Row(children: [
              Expanded(
                flex: 4,
                child: dropdown<String>(s.t('qty.product'), r['productId'], {for (final p in products) p['id'] as String: '${p['code']} · ${nameOf(p, lang)}'},
                    (v) => r['productId'] = v, required: true, context: c),
              ),
              const SizedBox(width: 8),
              Expanded(flex: 2, child: textField(c, r['qty'], s.t('qty.outer'), required: true, number: true, integer: true)),
              IconButton(onPressed: rows.length == 1 ? null : () => set(() => rows.removeAt(i)), icon: const Icon(Icons.delete_outline)),
            ]),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton.icon(
              onPressed: () => set(() => rows.add({'productId': null, 'qty': TextEditingController()})),
              icon: const Icon(Icons.add),
              label: Text(s.t('common.addLine')),
            ),
          ),
          textField(c, note, s.t('common.note')),
        ],
        save: () async =>
            await context.guard(() => context.api.post('/transfers', {
                  'fromDepotId': from,
                  'toDepotId': to,
                  'vehicleNo': textOrNull(vehicle),
                  'driverName': textOrNull(driver),
                  'note': textOrNull(note),
                  'lines': [for (final r in rows) {'productId': r['productId'], 'qtyOuter': int.parse((r['qty'] as TextEditingController).text)}],
                })) !=
            null,
      ),
    );
    if (ok == true) _table.currentState?.reload();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final l = context.read<Lookups>();
    return Column(children: [
      PageHeader(title: s.t('nav.transfers'), actions: [
        if (context.session.can('transfers.manage')) FilledButton.icon(onPressed: _send, icon: const Icon(Icons.send), label: Text(s.t('transfer.new'))),
      ]),
      Expanded(
        child: PagedTable(
          key: _table,
          load: (p, ps, q) => context.api.get('/transfers', {'page': p, 'pageSize': ps, 'q': q, 'status': _status}),
          filters: [
            SizedBox(
              width: 200,
              child: dropdown<String>(s.t('common.status'), _status, {for (final x in ['in_transit', 'received', 'received_short', 'cancelled']) x: s.t('status.$x')}, (v) {
                setState(() => _status = v);
                _table.currentState?.reload(page: 1);
              }, allowEmpty: true, emptyLabel: s.t('common.all')),
            ),
          ],
          onTap: (r) async {
            await Navigator.push(context, MaterialPageRoute(builder: (_) => Provider.value(value: l, child: TransferDetail(id: r['id']))));
            _table.currentState?.reload();
          },
          columns: [
            Col('No.', (r) => Ltr(r['transferNo'])),
            Col(s.t('transfer.sent'), (r) => Ltr(Fmt.dateTime(r['sentAt']))),
            Col(s.t('transfer.from'), (r) => Text(l.depotName(r['fromDepotId'], lang))),
            Col(s.t('transfer.to'), (r) => Text(l.depotName(r['toDepotId'], lang))),
            Col(s.t('common.vehicle'), (r) => Ltr(r['vehicleNo'] ?? '')),
            Col(s.t('common.status'), (r) => statusChip(s, r['status'])),
          ],
        ),
      ),
    ]);
  }
}

class TransferDetail extends StatefulWidget {
  const TransferDetail({super.key, required this.id});
  final String id;
  @override
  State<TransferDetail> createState() => _TransferDetailState();
}

class _TransferDetailState extends State<TransferDetail> {
  Map<String, dynamic>? _t;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final t = await context.guard(() => context.api.get('/transfers/${widget.id}'));
    if (mounted && t != null) setState(() => _t = t);
  }

  Future<void> _receive() async {
    final s = context.sRead;
    final lang = context.session.language;
    final lines = (_t!['lines'] as List).cast<Map>();
    // Entered as cartons + packs; sent to the API in packs.
    final outer = {for (final l in lines) l['id'] as String: TextEditingController(text: '${l['sent']['outer']}')};
    final inner = {for (final l in lines) l['id'] as String: TextEditingController(text: '${l['sent']['inner']}')};
    final note = TextEditingController();
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t('transfer.receive'),
        width: 700,
        fields: (c, set) => [
          Text(s.t('transfer.receiveHint'), style: Theme.of(c).textTheme.bodySmall),
          for (final l in lines)
            Row(children: [
              Expanded(child: Text('${productLabel(l, lang)} · ${l['batchNo']}')),
              Ltr('${s.t('transfer.sent')}: ${l['sent']['outer']}'),
              const SizedBox(width: 8),
              SizedBox(width: 90, child: textField(c, outer[l['id']]!, s.t('qty.outer'), number: true, integer: true)),
              const SizedBox(width: 8),
              SizedBox(width: 90, child: textField(c, inner[l['id']]!, s.t('qty.inner'), number: true, integer: true)),
            ]),
          textField(c, note, s.t('common.note')),
        ],
        save: () async =>
            await context.guard(() => context.api.post('/transfers/${widget.id}/receive', {
                  'note': textOrNull(note),
                  'lines': [
                    for (final l in lines)
                      {
                        'lineId': l['id'],
                        'qtyReceived': (int.tryParse(outer[l['id']]!.text) ?? 0) * (l['innerPerOuter'] as int) + (int.tryParse(inner[l['id']]!.text) ?? 0),
                      },
                  ],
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
    final l = context.read<Lookups>();
    final t = _t;
    if (t == null) return Scaffold(appBar: AppBar(), body: const Center(child: CircularProgressIndicator()));
    final session = context.session;
    final inTransit = t['status'] == 'in_transit';
    return Scaffold(
      appBar: AppBar(
        title: Row(children: [Ltr(t['transferNo']), const SizedBox(width: 12), statusChip(s, t['status'])]),
        actions: [
          if (inTransit && session.can('transfers.manage'))
            TextButton(
              onPressed: () async {
                final reason = await askReason(context, s.t('transfer.cancel'));
                if (reason == null || !context.mounted) return;
                if (await context.guard(() => context.api.post('/transfers/${widget.id}/cancel', {'reason': reason})) != null) _load();
              },
              child: Text(s.t('transfer.cancel')),
            ),
          if (inTransit && session.can('transfers.receive')) FilledButton(onPressed: _receive, child: Text(s.t('transfer.receive'))),
          const SizedBox(width: 12),
        ],
      ),
      body: ListView(padding: const EdgeInsets.all(24), children: [
        Wrap(spacing: 32, runSpacing: 12, children: [
          kv(context, s.t('transfer.from'), l.depotName(t['fromDepotId'], lang)),
          kv(context, s.t('transfer.to'), l.depotName(t['toDepotId'], lang)),
          kv(context, s.t('transfer.sent'), Fmt.dateTime(t['sentAt']), ltr: true),
          if (t['receivedAt'] != null) kv(context, s.t('transfer.received'), Fmt.dateTime(t['receivedAt']), ltr: true),
          kv(context, s.t('common.vehicle'), t['vehicleNo'] ?? '—', ltr: true),
          kv(context, s.t('common.driver'), t['driverName'] ?? '—'),
          if (t['note'] != null) kv(context, s.t('common.note'), t['note']),
          if (t['receiveNote'] != null) kv(context, s.t('common.reason'), t['receiveNote']),
        ]),
        const SizedBox(height: 16),
        simpleTable(
          [s.t('qty.product'), s.t('qty.batch'), s.t('qty.expiry'), s.t('transfer.sent'), s.t('transfer.received'), s.t('qty.kg')],
          [
            for (final x in (t['lines'] as List).cast<Map>())
              [
                Text(productLabel(x, lang)),
                Ltr(x['batchNo']),
                Ltr(Fmt.date(x['expiryDate'])),
                Ltr('${x['sent']['outer']}${x['sent']['inner'] > 0 ? ' + ${x['sent']['inner']}' : ''}'),
                Ltr(x['qtyReceived'] == null
                    ? '—'
                    : '${(x['qtyReceived'] as int) ~/ (x['innerPerOuter'] as int)}${(x['qtyReceived'] as int) % (x['innerPerOuter'] as int) > 0 ? ' + ${(x['qtyReceived'] as int) % (x['innerPerOuter'] as int)}' : ''}'),
                Ltr((x['kg'] as num).toStringAsFixed(2)),
              ],
          ],
          numeric: {3, 4, 5},
        ),
      ]),
    );
  }
}

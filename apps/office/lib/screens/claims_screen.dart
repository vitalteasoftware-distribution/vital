import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../lookups.dart';
import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';
import '../widgets/phase2.dart';

const _claimStatuses = ['submitted', 'verified', 'received', 'credited', 'rejected'];

class ClaimsScreen extends StatefulWidget {
  const ClaimsScreen({super.key});
  @override
  State<ClaimsScreen> createState() => _ClaimsScreenState();
}

class _ClaimsScreenState extends State<ClaimsScreen> {
  final _table = GlobalKey<PagedTableState>();
  String? _status;
  String? _type;

  Future<void> _newReturn() async {
    final s = context.sRead;
    final lang = context.session.language;
    final l = context.read<Lookups>();
    final dists = await l.distributors();
    final products = await l.products();
    if (!mounted) return;
    String? dist = dists.length == 1 ? dists.first['id'] : null;
    final note = TextEditingController();
    final photos = <String>[];
    final rows = <Map<String, dynamic>>[_row()];
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t('claim.newReturn'),
        width: 900,
        fields: (c, set) => [
          dropdown<String>(s.t('shop.distributor'), dist, {for (final d in dists) d['id'] as String: '${d['code']} · ${nameOf(d, lang, en: 'businessName', ur: 'businessNameUr')}'},
              (v) => dist = v, required: true, context: c),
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
              Expanded(flex: 2, child: textField(c, r['outer'], s.t('qty.outer'), number: true, integer: true)),
              const SizedBox(width: 8),
              Expanded(flex: 2, child: textField(c, r['inner'], s.t('qty.inner'), number: true, integer: true)),
              const SizedBox(width: 8),
              Expanded(
                flex: 2,
                child: dropdown<String>(s.t('common.reason'), r['reason'], {'damaged': s.t('reason.damaged'), 'expired': s.t('reason.expired')}, (v) => r['reason'] = v!),
              ),
              IconButton(onPressed: rows.length == 1 ? null : () => set(() => rows.removeAt(i)), icon: const Icon(Icons.delete_outline)),
            ]),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton.icon(onPressed: () => set(() => rows.add(_row())), icon: const Icon(Icons.add), label: Text(s.t('common.addLine'))),
          ),
          Row(children: [
            OutlinedButton.icon(
              onPressed: () async {
                final id = await pickAndUpload(c);
                if (id != null) set(() => photos.add(id));
              },
              icon: const Icon(Icons.add_a_photo_outlined),
              label: Text('${s.t('payment.attach')} (${photos.length})'),
            ),
          ]),
          textField(c, note, s.t('common.note')),
        ],
        save: () async =>
            await context.guard(() => context.api.post('/claims/returns', {
                  'distributorId': dist,
                  'note': textOrNull(note),
                  'photoFileIds': photos,
                  'lines': [
                    for (final r in rows)
                      {
                        'productId': r['productId'],
                        'batchNo': (r['batch'] as TextEditingController).text.trim(),
                        'qtyOuter': int.tryParse((r['outer'] as TextEditingController).text) ?? 0,
                        'qtyInner': int.tryParse((r['inner'] as TextEditingController).text) ?? 0,
                        'reason': r['reason'],
                      },
                  ],
                })) !=
            null,
      ),
    );
    if (ok == true) _table.currentState?.reload();
  }

  Map<String, dynamic> _row() => {'productId': null, 'batch': TextEditingController(), 'outer': TextEditingController(), 'inner': TextEditingController(), 'reason': 'damaged'};

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final l = context.read<Lookups>();
    return Column(children: [
      PageHeader(title: s.t('nav.claims'), actions: [
        if (context.session.can('claims.create')) FilledButton.icon(onPressed: _newReturn, icon: const Icon(Icons.add), label: Text(s.t('claim.newReturn'))),
      ]),
      Expanded(
        child: PagedTable(
          key: _table,
          load: (p, ps, q) => context.api.get('/claims', {'page': p, 'pageSize': ps, 'q': q, 'status': _status, 'type': _type}),
          filters: [
            SizedBox(
              width: 180,
              child: dropdown<String>(s.t('common.status'), _status, {for (final x in _claimStatuses) x: s.t('status.$x')}, (v) {
                setState(() => _status = v);
                _table.currentState?.reload(page: 1);
              }, allowEmpty: true, emptyLabel: s.t('common.all')),
            ),
            SizedBox(
              width: 220,
              child: dropdown<String>(s.t('claim.type'), _type, {for (final x in ['return', 'dispatch_shortage', 'zm_so_discount']) x: s.t('claim.type.$x')}, (v) {
                setState(() => _type = v);
                _table.currentState?.reload(page: 1);
              }, allowEmpty: true, emptyLabel: s.t('common.all')),
            ),
          ],
          onTap: (r) async {
            await Navigator.push(context, MaterialPageRoute(builder: (_) => Provider.value(value: l, child: ClaimDetail(id: r['id']))));
            _table.currentState?.reload();
          },
          columns: [
            Col('No.', (r) => Ltr(r['claimNo'])),
            Col(s.t('common.date'), (r) => Ltr(Fmt.date(r['claimDate']))),
            Col(s.t('claim.type'), (r) => Text(s.t('claim.type.${r['type']}'))),
            Col(s.t('shop.distributor'), (r) => Text('${r['distributor']['code']} · ${nameOf(r['distributor'], lang, en: 'businessName', ur: 'businessNameUr')}')),
            Col(s.t('claim.claimed'), (r) => Ltr(Fmt.money(r['claimedAmount'])), numeric: true),
            Col(s.t('claim.approved'), (r) => Ltr(r['approvedAmount'] == 0 ? '' : Fmt.money(r['approvedAmount'])), numeric: true),
            Col(s.t('common.status'), (r) => statusChip(s, r['status'])),
          ],
        ),
      ),
    ]);
  }
}

class ClaimDetail extends StatefulWidget {
  const ClaimDetail({super.key, required this.id});
  final String id;
  @override
  State<ClaimDetail> createState() => _ClaimDetailState();
}

class _ClaimDetailState extends State<ClaimDetail> {
  Map<String, dynamic>? _c;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final c = await context.guard(() => context.api.get('/claims/${widget.id}'));
    if (mounted && c != null) setState(() => _c = c);
  }

  Future<void> _verify() async {
    if (!await confirmDialog(context, context.tr('claim.verify')) || !mounted) return;
    final r = await context.guard(() => context.api.post('/claims/${widget.id}/verify', {}));
    if (r != null && mounted) setState(() => _c = r);
  }

  Future<void> _receive() async {
    final s = context.sRead;
    final lang = context.session.language;
    final lines = (_c!['lines'] as List).cast<Map>();
    final qty = {for (final l in lines) l['id'] as String: TextEditingController(text: '${l['qtyInner']}')};
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t('claim.receive'),
        fields: (c, set) => [
          for (final l in lines)
            Row(children: [
              Expanded(child: Text('${productLabel(l, lang)} · ${l['batchNo']}')),
              Ltr('${l['qtyInner']}'),
              const SizedBox(width: 12),
              SizedBox(
                width: 120,
                child: textField(c, qty[l['id']]!, s.t('qty.inner'), number: true, integer: true, required: true,
                    validator: (v) => (int.tryParse(v) ?? 0) > (l['qtyInner'] as int) ? '≤ ${l['qtyInner']}' : null),
              ),
            ]),
        ],
        save: () async =>
            await context.guard(() => context.api.post('/claims/${widget.id}/receive', {
                  'lines': [for (final e in qty.entries) {'lineId': e.key, 'qtyReceived': int.parse(e.value.text)}],
                })) !=
            null,
      ),
    );
    if (ok == true) _load();
  }

  Future<void> _approve() async {
    final s = context.sRead;
    final lang = context.session.language;
    final lines = (_c!['lines'] as List).cast<Map>();
    final amt = {for (final l in lines) l['id'] as String: TextEditingController(text: '${l['amount']}')};
    final why = {for (final l in lines) l['id'] as String: TextEditingController()};
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t('claim.approve'),
        width: 760,
        fields: (c, set) => [
          Text(s.t('claim.approveHint'), style: Theme.of(c).textTheme.bodySmall),
          for (final l in lines)
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(flex: 3, child: Padding(padding: const EdgeInsets.only(top: 10), child: Text('${l['productId'] == null ? (l['description'] ?? '') : productLabel(l, lang)} · ${Fmt.money(l['amount'])}'))),
              const SizedBox(width: 8),
              Expanded(
                flex: 2,
                child: textField(c, amt[l['id']]!, s.t('claim.approved'), number: true, required: true,
                    validator: (v) => (num.tryParse(v) ?? 0) > (l['amount'] as num) ? '≤ ${l['amount']}' : null),
              ),
              const SizedBox(width: 8),
              Expanded(
                flex: 3,
                child: textField(c, why[l['id']]!, s.t('common.reason'),
                    validator: (v) => (num.tryParse(amt[l['id']]!.text) ?? 0) < (l['amount'] as num) && v.isEmpty ? s.t('common.required') : null),
              ),
            ]),
        ],
        save: () async =>
            await context.guard(() => context.api.post('/claims/${widget.id}/approve', {
                  'lines': [
                    for (final l in lines) {'lineId': l['id'], 'approvedAmount': num.parse(amt[l['id']]!.text), 'rejectReason': textOrNull(why[l['id']]!)},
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
    final session = context.session;
    final c = _c;
    if (c == null) return Scaffold(appBar: AppBar(), body: const Center(child: CircularProgressIndicator()));
    final st = c['status'] as String;
    final isReturn = c['type'] == 'return';
    final approvable = isReturn ? st == 'received' : ['submitted', 'verified'].contains(st);
    return Scaffold(
      appBar: AppBar(
        title: Row(children: [Ltr(c['claimNo']), const SizedBox(width: 12), statusChip(s, st)]),
        actions: [
          if (st == 'submitted' && isReturn && session.can('claims.verify')) FilledButton(onPressed: _verify, child: Text(s.t('claim.verify'))),
          if (st == 'verified' && isReturn && session.can('claims.receive')) FilledButton(onPressed: _receive, child: Text(s.t('claim.receive'))),
          if (approvable && session.can('claims.approve')) FilledButton(onPressed: _approve, child: Text(s.t('claim.approve'))),
          const SizedBox(width: 12),
        ],
      ),
      body: ListView(padding: const EdgeInsets.all(24), children: [
        Wrap(spacing: 32, runSpacing: 12, children: [
          kv(context, s.t('shop.distributor'), '${c['distributor']['code']} · ${nameOf(c['distributor'], lang, en: 'businessName', ur: 'businessNameUr')}'),
          kv(context, s.t('claim.type'), s.t('claim.type.${c['type']}')),
          kv(context, s.t('common.date'), Fmt.date(c['claimDate']), ltr: true),
          kv(context, s.t('claim.claimed'), Fmt.money(c['claimedAmount']), ltr: true),
          kv(context, s.t('claim.approved'), Fmt.money(c['approvedAmount']), ltr: true, bold: true),
          if (c['note'] != null) kv(context, s.t('common.note'), c['note']),
        ]),
        const SizedBox(height: 16),
        simpleTable(
          [s.t('qty.product'), s.t('qty.batch'), s.t('qty.qty'), s.t('transfer.received'), s.t('common.reason'), s.t('claim.claimed'), s.t('claim.approved'), '']
          ,
          [
            for (final l in (c['lines'] as List).cast<Map>())
              [
                SizedBox(width: 360, child: Text(l['productId'] == null ? (l['description'] ?? '') : productLabel(l, lang))),
                Ltr(l['batchNo'] ?? ''),
                Text(l['productId'] == null ? '' : qtyText(s, l['qty'], outerUnit: l['outerUnit'], innerUnit: l['innerUnit'])),
                Ltr(l['qtyReceived'] == null ? '—' : '${l['qtyReceived']}'),
                Text(s.t('reason.${l['reason']}')),
                Ltr(Fmt.money(l['amount'], symbol: false)),
                Ltr(l['approvedAmount'] == null ? '—' : Fmt.money(l['approvedAmount'], symbol: false)),
                Text(l['rejectReason'] ?? ''),
              ],
          ],
          numeric: {5, 6},
        ),
        if ((c['photoFileIds'] as List).isNotEmpty) ...[
          const SizedBox(height: 12),
          Wrap(spacing: 8, children: [
            for (final (i, f) in (c['photoFileIds'] as List).indexed)
              OutlinedButton.icon(onPressed: () => showProof(context, f), icon: const Icon(Icons.image_outlined), label: Text('${i + 1}')),
          ]),
        ],
        const SizedBox(height: 16),
        Text(s.t('common.history'), style: Theme.of(context).textTheme.titleSmall),
        for (final h in (c['statusHistory'] as List).cast<Map>())
          ListTile(dense: true, leading: statusChip(s, h['status']), title: Ltr(Fmt.dateTime(h['at'])), subtitle: h['note'] == null ? null : Text(h['note'])),
      ]),
    );
  }
}

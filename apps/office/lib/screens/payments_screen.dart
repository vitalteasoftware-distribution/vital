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

const _methods = ['bank', 'cash', 'online', 'jazzcash', 'easypaisa', 'cheque'];

class PaymentsScreen extends StatefulWidget {
  const PaymentsScreen({super.key});
  @override
  State<PaymentsScreen> createState() => _PaymentsScreenState();
}

class _PaymentsScreenState extends State<PaymentsScreen> {
  final _table = GlobalKey<PagedTableState>();
  String _view = 'all';
  String? _method;

  Map<String, dynamic> get _filters => switch (_view) {
        'verify' => {'status': 'submitted'},
        'cheques' => {'chequesDueInDays': 7},
        'duplicates' => {'duplicatesOnly': 'true', 'status': 'submitted,received,deposited'},
        _ => {},
      };

  Future<void> _new() async {
    final s = context.sRead;
    final lang = context.session.language;
    final dists = await context.read<Lookups>().distributors();
    if (!mounted) return;
    String? dist = dists.length == 1 ? dists.first['id'] : null;
    String method = 'bank';
    String? date = Fmt.apiDate(DateTime.now());
    String? chequeDate;
    String? proof;
    final amount = TextEditingController();
    final bank = TextEditingController();
    final ref = TextEditingController();
    final note = TextEditingController();
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t('payment.new'),
        width: 620,
        fields: (c, set) => [
          dropdown<String>(s.t('shop.distributor'), dist, {for (final d in dists) d['id'] as String: '${d['code']} · ${nameOf(d, lang, en: 'businessName', ur: 'businessNameUr')}'},
              (v) => dist = v, required: true, context: c),
          pair(
            dropdown<String>(s.t('payment.method'), method, {for (final m in _methods) m: s.t('method.$m')}, (v) => set(() => method = v!)),
            textField(c, amount, s.t('money.amount'), required: true, number: true),
          ),
          pair(DateField(label: s.t('common.date'), value: date, required: true, onChanged: (v) => set(() => date = v)), textField(c, bank, s.t('payment.bank'))),
          if (method != 'cash') textField(c, ref, s.t('payment.reference'), ltr: true, required: ['online', 'jazzcash', 'easypaisa', 'cheque'].contains(method)),
          if (method == 'cheque') DateField(label: s.t('payment.chequeDate'), value: chequeDate, required: true, onChanged: (v) => set(() => chequeDate = v)),
          if (method != 'cash')
            Row(children: [
              OutlinedButton.icon(
                onPressed: () async {
                  final id = await pickAndUpload(c);
                  if (id != null) set(() => proof = id);
                },
                icon: Icon(proof == null ? Icons.attach_file : Icons.check_circle, color: proof == null ? null : Colors.green),
                label: Text(s.t('payment.attach')),
              ),
              const SizedBox(width: 12),
              Text(s.t('payment.proof')),
            ]),
          textField(c, note, s.t('common.note')),
        ],
        save: () async =>
            await context.guard(() => context.api.post('/payments', {
                  'distributorId': dist,
                  'method': method,
                  'amount': parseNum(amount),
                  'paymentDate': date,
                  'bankName': textOrNull(bank),
                  if (method != 'cash') 'reference': textOrNull(ref),
                  'chequeDate': ?chequeDate,
                  'proofFileId': ?proof,
                  'note': textOrNull(note),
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
      PageHeader(title: s.t('nav.payments'), actions: [
        if (context.session.can('payments.create')) FilledButton.icon(onPressed: _new, icon: const Icon(Icons.add), label: Text(s.t('payment.new'))),
      ]),
      Padding(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 8),
        child: SegmentedButton<String>(
          segments: [
            ButtonSegment(value: 'all', label: Text(s.t('common.all'))),
            ButtonSegment(value: 'verify', label: Text(s.t('payment.toVerify'))),
            ButtonSegment(value: 'cheques', label: Text(s.t('payment.chequesDue'))),
            ButtonSegment(value: 'duplicates', label: Text(s.t('payment.duplicates'))),
          ],
          selected: {_view},
          onSelectionChanged: (v) {
            setState(() => _view = v.first);
            _table.currentState?.reload(page: 1);
          },
        ),
      ),
      Expanded(
        child: PagedTable(
          key: _table,
          load: (p, ps, q) => context.api.get('/payments', {'page': p, 'pageSize': ps, 'q': q, 'method': _method, ..._filters}),
          filters: [
            SizedBox(
              width: 180,
              child: dropdown<String>(s.t('payment.method'), _method, {for (final m in _methods) m: s.t('method.$m')}, (v) {
                setState(() => _method = v);
                _table.currentState?.reload(page: 1);
              }, allowEmpty: true, emptyLabel: s.t('common.all')),
            ),
          ],
          onTap: (r) async {
            await Navigator.push(context, MaterialPageRoute(builder: (_) => Provider.value(value: l, child: PaymentDetail(id: r['id']))));
            _table.currentState?.reload();
          },
          columns: [
            Col('No.', (r) => Ltr(r['paymentNo'])),
            Col(s.t('common.date'), (r) => Ltr(Fmt.date(r['paymentDate']))),
            Col(s.t('shop.distributor'), (r) => Text('${r['distributor']['code']} · ${nameOf(r['distributor'], lang, en: 'businessName', ur: 'businessNameUr')}')),
            Col(s.t('payment.method'), (r) => Text(s.t('method.${r['method']}'))),
            Col(s.t('payment.reference'), (r) => Ltr(r['reference'] ?? '')),
            if (_view == 'cheques') Col(s.t('payment.chequeDate'), (r) => Ltr(Fmt.date(r['chequeDate']))),
            Col(s.t('money.amount'), (r) => Ltr(Fmt.money(r['amount'])), numeric: true),
            Col('', (r) => r['possibleDuplicateOf'] != null ? const Icon(Icons.content_copy, color: Colors.red, size: 18) : const SizedBox()),
            Col(s.t('common.status'), (r) => statusChip(s, r['status'])),
          ],
        ),
      ),
    ]);
  }
}

class PaymentDetail extends StatefulWidget {
  const PaymentDetail({super.key, required this.id});
  final String id;
  @override
  State<PaymentDetail> createState() => _PaymentDetailState();
}

class _PaymentDetailState extends State<PaymentDetail> {
  Map<String, dynamic>? _p;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final p = await context.guard(() => context.api.get('/payments/${widget.id}'));
    if (mounted && p != null) setState(() => _p = p);
  }

  Future<void> _act(String action, {bool needsReason = false}) async {
    String? note;
    if (needsReason) {
      note = await askReason(context, context.tr('payment.$action'));
      if (note == null) return;
    } else if (!await confirmDialog(context, context.tr('payment.$action'))) {
      return;
    }
    if (!mounted) return;
    final r = await context.guard(() => context.api.post('/payments/${widget.id}/$action', {'note': ?note}), success: context.tr('common.saved'));
    if (r != null && mounted) setState(() => _p = r);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final p = _p;
    if (p == null) return Scaffold(appBar: AppBar(), body: const Center(child: CircularProgressIndicator()));
    final st = p['status'] as String;
    final can = context.session.can('payments.verify');
    final cheque = p['method'] == 'cheque';
    return Scaffold(
      appBar: AppBar(
        title: Row(children: [Ltr(p['paymentNo']), const SizedBox(width: 12), statusChip(s, st)]),
        actions: [
          if (['verified', 'cleared'].contains(st))
            TextButton.icon(
              onPressed: () async {
                final company = Company(await context.read<Lookups>().company());
                if (!context.mounted) return;
                await showPrintPreview(context, title: s.t('payment.receipt'), fileName: p['paymentNo'], pages: paymentReceiptPages(company, p));
              },
              icon: const Icon(Icons.print),
              label: Text(s.t('payment.receipt')),
            ),
          if (can && st == 'submitted') FilledButton(onPressed: () => _act('verify'), child: Text(s.t('payment.verify'))),
          if (can && cheque && st == 'received') FilledButton(onPressed: () => _act('deposit'), child: Text(s.t('payment.deposit'))),
          if (can && cheque && ['received', 'deposited'].contains(st)) FilledButton(onPressed: () => _act('clear'), child: Text(s.t('payment.clear'))),
          if (can && cheque && ['deposited', 'cleared'].contains(st))
            TextButton(onPressed: () => _act('bounce', needsReason: true), child: Text(s.t('payment.bounce'), style: const TextStyle(color: Colors.red))),
          if (can && ['submitted', 'received', 'deposited'].contains(st))
            TextButton(onPressed: () => _act('reject', needsReason: true), child: Text(s.t('payment.reject'), style: const TextStyle(color: Colors.red))),
          const SizedBox(width: 12),
        ],
      ),
      body: ListView(padding: const EdgeInsets.all(24), children: [
        if (p['duplicate'] != null)
          Card(
            color: Colors.red.shade50,
            child: ListTile(
              leading: const Icon(Icons.content_copy, color: Colors.red),
              title: Text(s.t('payment.duplicate', {'no': p['duplicate']['paymentNo']})),
              subtitle: Ltr('${Fmt.date(p['duplicate']['paymentDate'])} · ${Fmt.money(p['duplicate']['amount'])} · ${s.t('status.${p['duplicate']['status']}')}'),
            ),
          ),
        if ((p['distributorBounceCount'] as int) > 0)
          Card(color: Colors.orange.shade50, child: ListTile(leading: const Icon(Icons.warning_amber, color: Colors.orange), title: Text(s.t('payment.bounces', {'n': p['distributorBounceCount']})))),
        const SizedBox(height: 8),
        Wrap(spacing: 32, runSpacing: 12, children: [
          kv(context, s.t('shop.distributor'), '${p['distributor']['code']} · ${nameOf(p['distributor'], lang, en: 'businessName', ur: 'businessNameUr')}'),
          kv(context, s.t('payment.method'), s.t('method.${p['method']}')),
          kv(context, s.t('money.amount'), Fmt.money(p['amount']), ltr: true, bold: true),
          kv(context, s.t('common.date'), Fmt.date(p['paymentDate']), ltr: true),
          if (p['bankName'] != null) kv(context, s.t('payment.bank'), p['bankName']),
          if (p['reference'] != null) kv(context, s.t('payment.reference'), p['reference'], ltr: true),
          if (p['chequeDate'] != null) kv(context, s.t('payment.chequeDate'), Fmt.date(p['chequeDate']), ltr: true),
          if (p['note'] != null) kv(context, s.t('common.note'), p['note']),
          if (p['rejectReason'] != null) kv(context, s.t('common.reason'), p['rejectReason']),
        ]),
        const SizedBox(height: 16),
        if (p['proofFileId'] != null)
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: OutlinedButton.icon(onPressed: () => showProof(context, p['proofFileId']), icon: const Icon(Icons.image_outlined), label: Text(s.t('payment.proof'))),
          ),
        const SizedBox(height: 16),
        Text(s.t('common.history'), style: Theme.of(context).textTheme.titleSmall),
        for (final h in (p['statusHistory'] as List).cast<Map>())
          ListTile(dense: true, leading: statusChip(s, h['status']), title: Ltr(Fmt.dateTime(h['at'])), subtitle: h['note'] == null ? null : Text(h['note'])),
      ]),
    );
  }
}

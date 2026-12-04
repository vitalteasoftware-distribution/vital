import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../lookups.dart';
import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';

class DistributorsScreen extends StatefulWidget {
  const DistributorsScreen({super.key});
  @override
  State<DistributorsScreen> createState() => _DistributorsScreenState();
}

class _DistributorsScreenState extends State<DistributorsScreen> {
  final _table = GlobalKey<PagedTableState>();
  String? _zone;

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final l = context.read<Lookups>();
    final session = context.session;
    return Column(children: [
      PageHeader(title: s.t('nav.distributors'), actions: [
        if (session.can('org.manage'))
          FilledButton.icon(
            onPressed: () async {
              if (await editDistributor(context) == true) _table.currentState?.reload();
            },
            icon: const Icon(Icons.add),
            label: Text(s.t('dist.add')),
          ),
      ]),
      Expanded(
        child: PagedTable(
          key: _table,
          load: (p, ps, q) => context.api.get('/distributors', {'page': p, 'pageSize': ps, 'q': q, 'zoneId': _zone}),
          filters: [
            SizedBox(
              width: 200,
              child: dropdown<String>(s.t('dist.zone'), _zone, {for (final z in l.zones) z['id'] as String: nameOf(z, lang)}, (v) {
                setState(() => _zone = v);
                _table.currentState?.reload(page: 1);
              }, allowEmpty: true, emptyLabel: s.t('common.all')),
            ),
          ],
          onTap: (r) async {
            await Navigator.push(context, MaterialPageRoute(builder: (_) => Provider.value(value: l, child: DistributorDetail(id: r['id']))));
            _table.currentState?.reload();
          },
          columns: [
            Col(s.t('common.code'), (r) => Ltr(r['code'])),
            Col(s.t('dist.businessName'), (r) => Text(nameOf(r, lang, en: 'businessName', ur: 'businessNameUr'))),
            Col(s.t('dist.owner'), (r) => Text(r['ownerName'] ?? '')),
            Col(s.t('common.phone'), (r) => Ltr(r['phone'] ?? '')),
            Col(s.t('dist.zone'), (r) => Text(l.zoneName(r['zoneId'], lang))),
            Col(s.t('dist.depot'), (r) => Text(l.depotName(r['depotId'], lang))),
            Col(s.t('dist.terms'), (r) => Text(s.t('dist.terms.${r['paymentTerms']}'))),
            Col(s.t('common.balance'), (r) => Ltr(Fmt.money(r['balance']), align: TextAlign.end), numeric: true),
            Col(s.t('common.status'), (r) => _statusChip(s, r['status'])),
          ],
        ),
      ),
    ]);
  }
}

Widget _statusChip(S s, String? status) => switch (status) {
      'active' => StatusChip(s.t('common.active'), color: Colors.green),
      'closed' => StatusChip(s.t('dist.status.closed'), color: Colors.red),
      _ => StatusChip(s.t('common.inactive'), color: Colors.grey),
    };

/// Add or edit a distributor. Returns true when saved.
Future<bool?> editDistributor(BuildContext context, [Map<String, dynamic>? row]) async {
  final s = context.sRead;
  final lang = context.session.language;
  final l = context.read<Lookups>();
  final code = TextEditingController(text: row?['code']);
  final name = TextEditingController(text: row?['businessName']);
  final nameUr = TextEditingController(text: row?['businessNameUr']);
  final owner = TextEditingController(text: row?['ownerName']);
  final cnic = TextEditingController(text: row?['cnic']);
  final phone = TextEditingController(text: row?['phone']);
  final phone2 = TextEditingController(text: row?['phone2']);
  final address = TextEditingController(text: row?['address']);
  final limit = TextEditingController(text: row == null ? '0' : '${row['creditLimit']}');
  final days = TextEditingController(text: row?['creditDays']?.toString() ?? '');
  String? zone = row?['zoneId'];
  String? depot = row?['depotId'];
  String? so = row?['soUserId'];
  String terms = row?['paymentTerms'] ?? 'advance';
  String creditMode = row?['creditMode'] ?? 'off';
  String timing = row?['invoiceTiming'] ?? 'delivery';
  String status = row?['status'] ?? 'active';
  var sos = <Map<String, dynamic>>[];
  Future<void> loadSos(StateSetter set) async {
    final list = zone == null ? <Map<String, dynamic>>[] : await l.usersByRole('so', zoneId: zone);
    set(() {
      sos = list;
      if (!sos.any((x) => x['id'] == so)) so = null;
    });
  }

  if (zone != null) sos = await l.usersByRole('so', zoneId: zone);
  if (!context.mounted) return false;
  return FormDialog.show(
    context,
    FormDialog(
      title: s.t(row == null ? 'dist.add' : 'dist.edit'),
      width: 680,
      fields: (c, set) => [
        pair(textField(c, code, s.t('common.code'), required: true, ltr: true),
            dropdown<String>(s.t('common.status'), status, {'active': s.t('common.active'), 'inactive': s.t('common.inactive'), 'closed': s.t('dist.status.closed')},
                (v) => status = v ?? 'active')),
        pair(textField(c, name, s.t('dist.businessName'), required: true), textField(c, nameUr, s.t('dist.businessNameUr'))),
        pair(textField(c, owner, s.t('dist.owner')), textField(c, cnic, s.t('dist.cnic'), ltr: true, hint: '35202-1234567-1')),
        pair(textField(c, phone, s.t('common.phone'), ltr: true), textField(c, phone2, s.t('dist.phone2'), ltr: true)),
        textField(c, address, s.t('common.address')),
        pair(
          dropdown<String>(s.t('dist.zone'), zone, {for (final z in l.zones) z['id'] as String: nameOf(z, lang)}, (v) {
            zone = v;
            loadSos(set);
          }, required: true, context: c),
          dropdown<String>(s.t('dist.depot'), depot, {for (final d in l.depots) d['id'] as String: nameOf(d, lang)}, (v) => depot = v,
              required: true, context: c),
        ),
        dropdown<String>(s.t('dist.so'), so, {for (final u in sos) u['id'] as String: nameOf(u, lang, en: 'fullName', ur: 'fullNameUr')},
            (v) => set(() => so = v), allowEmpty: true),
        pair(
          dropdown<String>(s.t('dist.terms'), terms, {'advance': s.t('dist.terms.advance'), 'credit': s.t('dist.terms.credit')}, (v) => terms = v!),
          dropdown<String>(s.t('dist.invoiceTiming'), timing, {'delivery': s.t('invoice.delivery'), 'booking': s.t('invoice.booking')}, (v) => timing = v!),
        ),
        pair(
          dropdown<String>(s.t('dist.creditMode'), creditMode,
              {'off': s.t('credit.off'), 'warning': s.t('credit.warning'), 'block': s.t('credit.block')}, (v) => set(() => creditMode = v!)),
          pair(textField(c, limit, s.t('dist.creditLimit'), number: true, enabled: creditMode != 'off'),
              textField(c, days, s.t('dist.creditDays'), number: true, integer: true)),
        ),
      ],
      save: () async {
        final body = {
          'code': code.text.trim(),
          'businessName': name.text.trim(),
          'businessNameUr': textOrNull(nameUr),
          'ownerName': textOrNull(owner),
          'cnic': textOrNull(cnic),
          'phone': textOrNull(phone),
          'phone2': textOrNull(phone2),
          'address': textOrNull(address),
          'zoneId': zone,
          'depotId': depot,
          'soUserId': so,
          'paymentTerms': terms,
          'creditMode': creditMode,
          'creditLimit': parseNum(limit) ?? 0,
          'creditDays': parseNum(days),
          'invoiceTiming': timing,
          'status': status,
        };
        final r = await context.guard(
            () => row == null ? context.api.post('/distributors', body) : context.api.patch('/distributors/${row['id']}', body));
        return r != null;
      },
    ),
  );
}

/// Distributor page: details, ledger and routes.
class DistributorDetail extends StatefulWidget {
  const DistributorDetail({super.key, required this.id});
  final String id;
  @override
  State<DistributorDetail> createState() => _DistributorDetailState();
}

class _DistributorDetailState extends State<DistributorDetail> {
  Map<String, dynamic>? _d;
  Map<String, dynamic>? _ledger;
  List<Map<String, dynamic>> _routes = [];
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final api = context.api;
    final session = context.session;
    try {
      final d = await api.get('/distributors/${widget.id}');
      final ledger = session.can('ledger.view') ? await api.get('/distributors/${widget.id}/ledger') : null;
      final routes = (await api.get('/distributors/${widget.id}/routes') as List).cast<Map<String, dynamic>>();
      if (mounted) {
        setState(() {
          _d = d;
          _ledger = ledger;
          _routes = routes;
        });
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _opening() async {
    final s = context.sRead;
    final amount = TextEditingController();
    String? asOf;
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t('dist.opening'),
        width: 420,
        fields: (c, set) => [
          textField(c, amount, s.t('dist.openingAmount'), required: true, number: true, signed: true),
          DateField(label: s.t('dist.openingAsOf'), value: asOf, required: true, onChanged: (v) => set(() => asOf = v)),
        ],
        save: () async =>
            await context.guard(() => context.api.post('/distributors/${widget.id}/opening-balance', {'amount': parseNum(amount), 'asOf': asOf})) != null,
      ),
    );
    if (ok == true) _load();
  }

  Future<void> _editRoute([Map<String, dynamic>? row]) async {
    final s = context.sRead;
    final lang = context.session.language;
    final code = TextEditingController(text: row?['code']);
    final en = TextEditingController(text: row?['nameEn']);
    final ur = TextEditingController(text: row?['nameUr']);
    final days = <int>{...((row?['weekdays'] as List?)?.cast<int>() ?? [])};
    String? salesman = row?['salesmanUserId'];
    var active = row?['active'] as bool? ?? true;
    final salesmen = await context.read<Lookups>().usersByRole('salesman', distributorId: widget.id);
    if (!mounted) return;
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t(row == null ? 'route.add' : 'route.edit'),
        fields: (c, set) => [
          pair(textField(c, code, s.t('common.code'), required: true, ltr: true), textField(c, en, s.t('common.nameEn'), required: true)),
          textField(c, ur, s.t('common.nameUr')),
          InputDecorator(
            decoration: InputDecoration(labelText: s.t('route.days'), border: const OutlineInputBorder()),
            child: Wrap(spacing: 6, children: [
              for (var d = 1; d <= 7; d++)
                FilterChip(label: Text(s.t('day.$d')), selected: days.contains(d), onSelected: (v) => set(() => v ? days.add(d) : days.remove(d))),
            ]),
          ),
          dropdown<String>(s.t('route.salesman'), salesman,
              {for (final u in salesmen) u['id'] as String: nameOf(u, lang, en: 'fullName', ur: 'fullNameUr')}, (v) => salesman = v,
              allowEmpty: true),
          SwitchListTile(title: Text(s.t('common.active')), value: active, onChanged: (v) => set(() => active = v)),
        ],
        save: () async {
          final body = {
            'code': code.text.trim(),
            'nameEn': en.text.trim(),
            'nameUr': textOrNull(ur),
            'weekdays': days.toList()..sort(),
            'salesmanUserId': salesman,
            'active': active,
          };
          final r = await context.guard(() => row == null
              ? context.api.post('/distributors/${widget.id}/routes', body)
              : context.api.patch('/routes/${row['id']}', body));
          return r != null;
        },
      ),
    );
    if (ok == true) _load();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final session = context.session;
    final l = context.read<Lookups>();
    final d = _d;
    return Scaffold(
      appBar: AppBar(
        title: Text(d == null ? '' : '${d['code']} · ${nameOf(d, lang, en: 'businessName', ur: 'businessNameUr')}'),
        actions: [
          if (d != null && session.can('org.manage'))
            TextButton.icon(
              onPressed: () async {
                if (await editDistributor(context, d) == true) _load();
              },
              icon: const Icon(Icons.edit),
              label: Text(s.t('common.edit')),
            ),
        ],
      ),
      body: _error != null
          ? Center(child: Text(_error!))
          : d == null
              ? const Center(child: CircularProgressIndicator())
              : DefaultTabController(
                  length: 2,
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Padding(
                      padding: const EdgeInsets.all(16),
                      child: Wrap(spacing: 32, runSpacing: 8, children: [
                        _kv(s.t('dist.owner'), d['ownerName'] ?? ''),
                        _kv(s.t('common.phone'), d['phone'] ?? '', ltr: true),
                        _kv(s.t('dist.zone'), l.zoneName(d['zoneId'], lang)),
                        _kv(s.t('dist.depot'), l.depotName(d['depotId'], lang)),
                        _kv(s.t('dist.terms'), s.t('dist.terms.${d['paymentTerms']}')),
                        _kv(s.t('dist.creditMode'), s.t('credit.${d['creditMode']}')),
                        _kv(s.t('dist.creditLimit'), Fmt.money(d['creditLimit']), ltr: true),
                        _kv(s.t('dist.invoiceTiming'), s.t('invoice.${d['invoiceTiming']}')),
                        if (_ledger != null) _kv(s.t('ledger.closing'), Fmt.money(_ledger!['closingBalance']), ltr: true, bold: true),
                      ]),
                    ),
                    TabBar(tabs: [Tab(text: s.t('dist.ledger')), Tab(text: s.t('dist.routes'))]),
                    Expanded(
                      child: TabBarView(children: [
                        _ledgerTab(s, session),
                        _routesTab(s, lang, session),
                      ]),
                    ),
                  ]),
                ),
    );
  }

  Widget _kv(String k, String v, {bool ltr = false, bool bold = false}) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(k, style: Theme.of(context).textTheme.labelSmall),
        ltr ? Ltr(v, style: bold ? const TextStyle(fontWeight: FontWeight.bold) : null) : Text(v),
      ]);

  Widget _ledgerTab(S s, SessionController session) {
    if (_ledger == null) return const SizedBox();
    final lines = (_ledger!['lines'] as List).cast<Map<String, dynamic>>();
    return ListView(padding: const EdgeInsets.all(16), children: [
      if (session.can('ledger.opening') && lines.where((x) => x['docType'] == 'opening').isEmpty)
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: OutlinedButton.icon(onPressed: _opening, icon: const Icon(Icons.add), label: Text(s.t('dist.opening'))),
        ),
      DataTable(columns: [
        DataColumn(label: Text(s.t('common.date'))),
        DataColumn(label: Text(s.t('ledger.doc'))),
        DataColumn(label: Text(s.t('ledger.narration'))),
        DataColumn(label: Text(s.t('ledger.debit')), numeric: true),
        DataColumn(label: Text(s.t('ledger.credit')), numeric: true),
        DataColumn(label: Text(s.t('common.balance')), numeric: true),
      ], rows: [
        for (final x in lines)
          DataRow(cells: [
            DataCell(Ltr(Fmt.date(x['date']))),
            DataCell(Ltr(x['docNo'] ?? x['docType'])),
            DataCell(Text(x['docType'] == 'opening' ? s.t('ledger.opening') : (x['narration'] ?? ''))),
            DataCell(Ltr(x['debit'] == 0 ? '' : Fmt.money(x['debit'], symbol: false))),
            DataCell(Ltr(x['credit'] == 0 ? '' : Fmt.money(x['credit'], symbol: false))),
            DataCell(Ltr(Fmt.money(x['balance'], symbol: false))),
          ]),
      ]),
    ]);
  }

  Widget _routesTab(S s, String lang, SessionController session) {
    return ListView(padding: const EdgeInsets.all(16), children: [
      if (session.can('routes.manage'))
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: OutlinedButton.icon(onPressed: () => _editRoute(), icon: const Icon(Icons.add), label: Text(s.t('route.add'))),
        ),
      DataTable(showCheckboxColumn: false, columns: [
        DataColumn(label: Text(s.t('common.code'))),
        DataColumn(label: Text(s.t('common.name'))),
        DataColumn(label: Text(s.t('route.days'))),
        DataColumn(label: Text(s.t('route.shops')), numeric: true),
        DataColumn(label: Text(s.t('common.status'))),
      ], rows: [
        for (final r in _routes)
          DataRow(
            onSelectChanged: session.can('routes.manage') ? (_) => _editRoute(r) : null,
            cells: [
              DataCell(Ltr(r['code'])),
              DataCell(Text(nameOf(r, lang))),
              DataCell(Text((r['weekdays'] as List).map((d) => s.t('day.$d')).join(lang == 'ur' ? '، ' : ', '))),
              DataCell(Ltr('${r['shopCount']}')),
              DataCell(StatusChip(s.t(r['active'] == true ? 'common.active' : 'common.inactive'),
                  color: r['active'] == true ? Colors.green : Colors.grey)),
            ],
          ),
      ]),
    ]);
  }
}

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../lookups.dart';
import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';

class ShopsScreen extends StatefulWidget {
  const ShopsScreen({super.key});
  @override
  State<ShopsScreen> createState() => _ShopsScreenState();
}

class _ShopsScreenState extends State<ShopsScreen> {
  final _table = GlobalKey<PagedTableState>();
  List<Map<String, dynamic>> _dists = [];
  List<Map<String, dynamic>> _routes = [];
  String? _dist;
  String? _route;

  @override
  void initState() {
    super.initState();
    context.read<Lookups>().distributors().then((d) {
      if (mounted) setState(() => _dists = d);
    });
  }

  Future<void> _pickDist(String? id) async {
    setState(() {
      _dist = id;
      _route = null;
      _routes = [];
    });
    if (id != null) {
      final r = await context.guard(() => context.api.get('/distributors/$id/routes'));
      if (mounted && r != null) setState(() => _routes = (r as List).cast());
    }
    _table.currentState?.reload(page: 1);
  }

  Future<void> _edit([Map<String, dynamic>? row]) async {
    final s = context.sRead;
    final lang = context.session.language;
    final distId = row?['distributorId'] ?? _dist;
    if (distId == null) return context.toast(s.t('shop.pickDistributor'));
    final name = TextEditingController(text: row?['shopName']);
    final nameUr = TextEditingController(text: row?['shopNameUr']);
    final owner = TextEditingController(text: row?['ownerName']);
    final phone = TextEditingController(text: row?['phone']);
    final wa = TextEditingController(text: row?['whatsapp']);
    final address = TextEditingController(text: row?['address']);
    final limit = TextEditingController(text: '${row?['creditLimit'] ?? 0}');
    final order = TextEditingController(text: row?['visitOrder']?.toString() ?? '');
    String? route = row?['routeId'] ?? _route;
    String category = row?['category'] ?? 'retail';
    String receipt = row?['receiptPref'] ?? 'both';
    String? creditMode = row?['creditMode'];
    String status = row?['status'] ?? 'active';
    final routes = (await context.api.get('/distributors/$distId/routes') as List).cast<Map<String, dynamic>>();
    if (!mounted) return;
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t(row == null ? 'shop.add' : 'shop.edit'),
        width: 640,
        fields: (c, set) => [
          pair(textField(c, name, s.t('shop.name'), required: true), textField(c, nameUr, s.t('shop.nameUr'))),
          pair(textField(c, owner, s.t('shop.owner')), textField(c, address, s.t('common.address'))),
          pair(textField(c, phone, s.t('common.phone'), ltr: true), textField(c, wa, s.t('shop.whatsapp'), ltr: true)),
          pair(
            dropdown<String>(s.t('shop.route'), route, {for (final r in routes) r['id'] as String: '${r['code']} · ${nameOf(r, lang)}'}, (v) => route = v,
                allowEmpty: true),
            textField(c, order, s.t('shop.order'), number: true, integer: true),
          ),
          pair(
            dropdown<String>(s.t('shop.category'), category, {for (final k in ['retail', 'wholesale', 'hotel', 'other']) k: s.t('cat.$k')},
                (v) => category = v!),
            dropdown<String>(s.t('shop.receipt'), receipt, {for (final k in ['both', 'paper', 'whatsapp']) k: s.t('receipt.$k')}, (v) => receipt = v!),
          ),
          pair(
            dropdown<String>(s.t('dist.creditMode'), creditMode,
                {'off': s.t('credit.off'), 'warning': s.t('credit.warning'), 'block': s.t('credit.block')}, (v) => set(() => creditMode = v),
                allowEmpty: row == null, emptyLabel: s.t('settings.default')),
            textField(c, limit, s.t('shop.creditLimit'), number: true),
          ),
          dropdown<String>(s.t('common.status'), status,
              {'active': s.t('common.active'), 'pending': s.t('shop.status.pending'), 'inactive': s.t('common.inactive')}, (v) => status = v!),
        ],
        save: () async {
          final body = {
            'shopName': name.text.trim(),
            'shopNameUr': textOrNull(nameUr),
            'ownerName': textOrNull(owner),
            'phone': textOrNull(phone),
            'whatsapp': textOrNull(wa),
            'address': textOrNull(address),
            'routeId': route,
            if (parseNum(order) != null) 'visitOrder': parseNum(order),
            'category': category,
            'receiptPref': receipt,
            'creditMode': ?creditMode,
            'creditLimit': parseNum(limit) ?? 0,
            'status': status,
          };
          final r = await context.guard(() =>
              row == null ? context.api.post('/shops', {...body, 'distributorId': distId}) : context.api.patch('/shops/${row['id']}', body));
          return r != null;
        },
      ),
    );
    if (ok == true) _table.currentState?.reload();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final canManage = context.session.can('shops.manage');
    return Column(children: [
      PageHeader(title: s.t('nav.shops'), actions: [
        if (canManage) FilledButton.icon(onPressed: _dist == null ? null : () => _edit(), icon: const Icon(Icons.add), label: Text(s.t('shop.add'))),
      ]),
      Expanded(
        child: PagedTable(
          key: _table,
          load: (p, ps, q) => context.api.get('/shops', {'page': p, 'pageSize': ps, 'q': q, 'distributorId': _dist, 'routeId': _route}),
          onTap: canManage ? _edit : null,
          filters: [
            SizedBox(
              width: 280,
              child: dropdown<String>(s.t('shop.distributor'), _dist,
                  {for (final d in _dists) d['id'] as String: '${d['code']} · ${nameOf(d, lang, en: 'businessName', ur: 'businessNameUr')}'}, _pickDist,
                  allowEmpty: true, emptyLabel: s.t('common.all')),
            ),
            if (_routes.isNotEmpty)
              SizedBox(
                width: 200,
                child: dropdown<String>(s.t('shop.route'), _route, {for (final r in _routes) r['id'] as String: '${r['code']} · ${nameOf(r, lang)}'}, (v) {
                  setState(() => _route = v);
                  _table.currentState?.reload(page: 1);
                }, allowEmpty: true, emptyLabel: s.t('common.all')),
              ),
          ],
          columns: [
            Col(s.t('common.code'), (r) => Ltr(r['code'])),
            Col(s.t('shop.name'), (r) => Text(nameOf(r, lang, en: 'shopName', ur: 'shopNameUr'))),
            Col(s.t('shop.owner'), (r) => Text(r['ownerName'] ?? '')),
            Col(s.t('common.phone'), (r) => Ltr(r['phone'] ?? '')),
            Col(s.t('shop.route'), (r) => Ltr(r['routeCode'] ?? '')),
            Col(s.t('shop.order'), (r) => Ltr('${r['visitOrder']}'), numeric: true),
            Col(s.t('shop.category'), (r) => Text(s.t('cat.${r['category']}'))),
            Col(s.t('common.balance'), (r) => Ltr(Fmt.money(r['balance'])), numeric: true),
            Col(s.t('common.status'), (r) => switch (r['status']) {
                  'active' => StatusChip(s.t('common.active'), color: Colors.green),
                  'pending' => StatusChip(s.t('shop.status.pending'), color: Colors.orange),
                  _ => StatusChip(s.t('common.inactive'), color: Colors.grey),
                }),
          ],
        ),
      ),
    ]);
  }
}

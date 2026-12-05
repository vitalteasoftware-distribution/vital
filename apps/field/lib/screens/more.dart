import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../ui.dart';
import 'field_ops.dart';
import 'phase5.dart';
import 'login.dart';

class MoreScreen extends StatelessWidget {
  const MoreScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final session = context.watch<SessionController>();
    final p = session.profile!;
    final isDist = p.roleCode == 'distributor';
    final lang = session.language;
    Widget item(IconData icon, String key, Widget page) =>
        ListTile(leading: Icon(icon), title: Text(s.t(key)), trailing: const Icon(Icons.chevron_right), onTap: () => context.push(page));
    return Scaffold(
      appBar: AppBar(title: Text(s.t('tab.more'))),
      body: ListView(children: [
        ListTile(
          leading: const CircleAvatar(child: Icon(Icons.person)),
          title: Text(p.displayName(lang)),
          subtitle: Text(p.roleName(lang)),
        ),
        const Divider(),
        if (isDist) item(Icons.menu_book_outlined, 'more.ledger', LedgerScreen(distributorId: p.distributorId!, title: s.t('more.ledger'))),
        if (!isDist) item(Icons.store_outlined, 'more.distributors', const MyDistributorsScreen()),
        if (session.can('dispatch.receive')) item(Icons.local_shipping_outlined, 'more.receive', const ReceiveScreen()),
        item(Icons.assignment_return_outlined, 'more.returns', const ClaimsScreen()),
        if (isDist) item(Icons.warehouse_outlined, 'more.stock', const StockScreen()),
        if (session.can('salesmen.manage')) item(Icons.groups_outlined, 'more.team', const TeamScreen()),
        if (session.can('routes.manage')) item(Icons.route_outlined, 'more.routes', const RoutesScreen()),
        if (session.can('loads.manage')) item(Icons.local_shipping_outlined, 'more.loads', const LoadsScreen()),
        if (session.can('dayclose.manage')) item(Icons.task_alt, 'more.closing', const DayClosingScreen()),
        if (session.can('discounts.decide')) item(Icons.verified_outlined, 'more.discounts', const DiscountsScreen()),
        if (session.can('distributor.settings')) item(Icons.tune, 'more.settings', const DistributorSettingsScreen()),
        const Divider(),
        if (session.can('dailyreports.submit')) item(Icons.assignment_outlined, 'more.dailyReport', const DailyReportScreen()),
        if (session.can('dailyreports.comment')) item(Icons.assignment_ind_outlined, 'more.teamReports', const TeamReportsScreen()),
        if (session.can('targets.view')) item(Icons.flag_outlined, 'more.targets', const TargetsScreen()),
        if (p.roleCode == 'so') item(Icons.request_quote_outlined, 'more.claimZmSo', const ZmSoClaimScreen()),
        item(Icons.mail_outline, 'more.inbox', const InboxScreen()),
        if (session.can('tickets.create')) item(Icons.support_agent, 'more.help', const HelpScreen()),
        const Divider(),
        ListTile(
          leading: const Icon(Icons.translate),
          title: Text(s.t('more.language')),
          trailing: Text(s.t('lang.toggle')),
          onTap: () => session.setLanguage(session.isUrdu ? 'en' : 'ur'),
        ),
        item(Icons.lock_outline, 'password.change', const ChangePasswordScreen(voluntary: true)),
        ListTile(leading: const Icon(Icons.logout), title: Text(s.t('logout')), onTap: () => session.logout()),
      ]),
    );
  }
}

class LedgerScreen extends StatelessWidget {
  const LedgerScreen({super.key, required this.distributorId, required this.title});
  final String distributorId;
  final String title;

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: Loaded<Map<String, dynamic>>(
        load: () async => (await context.api.get('/distributors/$distributorId/ledger') as Map).cast(),
        builder: (context, l, _) {
          final lines = (l['lines'] as List).cast<Map>().reversed.toList();
          return ListView(children: [
            ListTile(
              title: Text(s.t('ledger.closing')),
              trailing: Ltr(Fmt.money(l['closingBalance']), style: Theme.of(context).textTheme.titleLarge),
            ),
            const Divider(),
            for (final x in lines)
              ListTile(
                dense: true,
                title: Ltr('${Fmt.date(x['date'])} · ${x['docNo'] ?? ''}'),
                subtitle: Text(x['docType'] == 'opening' ? s.t('ledger.opening') : (x['narration'] ?? '')),
                trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                  Ltr(x['debit'] != 0 ? '+${Fmt.money(x['debit'], symbol: false)}' : '-${Fmt.money(x['credit'], symbol: false)}',
                      style: TextStyle(color: x['debit'] != 0 ? Colors.red.shade700 : Colors.green.shade700, fontWeight: FontWeight.w600)),
                  Ltr(Fmt.money(x['balance'], symbol: false), style: Theme.of(context).textTheme.bodySmall),
                ]),
              ),
          ]);
        },
      ),
    );
  }
}

/// SO/ZM: their distributors with balance; tap for the ledger.
class MyDistributorsScreen extends StatelessWidget {
  const MyDistributorsScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('more.distributors'))),
      body: Loaded<List<Map<String, dynamic>>>(
        load: () => context.cache.distributors(refresh: true),
        builder: (context, items, _) => ListView(children: [
          for (final d in items)
            ListTile(
              title: Text(distName(d, lang)),
              subtitle: Text(d['ownerName'] ?? ''),
              trailing: Ltr(Fmt.money(d['balance']), style: TextStyle(color: (d['balance'] as num) > 0 ? Colors.red.shade700 : Colors.green.shade700)),
              onTap: () => context.push(LedgerScreen(distributorId: d['id'], title: distName(d, lang))),
            ),
        ]),
      ),
    );
  }
}

/// Dispatches on the way: confirm what arrived.
class ReceiveScreen extends StatelessWidget {
  const ReceiveScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('more.receive'))),
      body: Loaded<List<Map<String, dynamic>>>(
        load: () async => ((await context.api.get('/dispatches', {'status': 'dispatched', 'pageSize': 100}))['items'] as List).cast(),
        builder: (context, items, reload) => items.isEmpty
            ? const Empty()
            : ListView(children: [
                for (final d in items)
                  ListTile(
                    leading: const Icon(Icons.local_shipping_outlined),
                    title: Ltr('${d['invoiceNo']} · ${Fmt.date(d['dispatchDate'])}'),
                    subtitle: Text('${distName(d['distributor'], lang)}\n${d['vehicleNo'] ?? ''}'),
                    isThreeLine: true,
                    trailing: Ltr(Fmt.money(d['net'])),
                    onTap: () async {
                      await context.push(ReceiveDispatch(id: d['id']));
                      reload();
                    },
                  ),
              ]),
      ),
    );
  }
}

class ReceiveDispatch extends StatefulWidget {
  const ReceiveDispatch({super.key, required this.id});
  final String id;
  @override
  State<ReceiveDispatch> createState() => _ReceiveDispatchState();
}

class _ReceiveDispatchState extends State<ReceiveDispatch> {
  Map<String, dynamic>? _d;
  final _qty = <String, TextEditingController>{};
  final _note = TextEditingController();
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    context.api.get('/dispatches/${widget.id}').then((d) {
      if (!mounted) return;
      setState(() {
        _d = (d as Map).cast();
        for (final l in (d['lines'] as List)) {
          _qty[l['id']] = TextEditingController(text: '${l['qtyOuter']}');
        }
      });
    });
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    final r = await context.guard(() => context.api.post('/dispatches/${widget.id}/receive', {
          'lines': [for (final e in _qty.entries) {'lineId': e.key, 'qtyReceived': int.tryParse(e.value.text) ?? 0}],
          if (_note.text.trim().isNotEmpty) 'note': _note.text.trim(),
        }), success: context.tr('common.saved'));
    if (!mounted) return;
    setState(() => _busy = false);
    if (r != null) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final d = _d;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('dispatch.receive'))),
      body: d == null
          ? const Center(child: CircularProgressIndicator())
          : ListView(padding: const EdgeInsets.all(16), children: [
              Ltr('${d['invoiceNo']} · ${d['vehicleNo'] ?? ''} · ${d['driverName'] ?? ''}', style: Theme.of(context).textTheme.titleMedium),
              gap(8),
              Text(s.t('dispatch.receiveHint')),
              gap(),
              for (final l in (d['lines'] as List).cast<Map>())
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Row(children: [
                    Expanded(child: Text('${productName(l, lang)}${l['isFree'] == true ? ' (${s.t('common.free')})' : ''}\n${s.t('transfer.sent')}: ${l['qtyOuter']}')),
                    SizedBox(width: 90, child: TextField(controller: _qty[l['id']], keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: deco(s.t('transfer.received')))),
                  ]),
                ),
              TextField(controller: _note, decoration: deco(s.t('common.note'))),
              gap(24),
              SizedBox(height: 52, child: FilledButton(onPressed: _busy ? null : _save, child: Text(s.t('dispatch.receive')))),
            ]),
    );
  }
}

/// Return claims: list, raise a new one with photos, SO verification.
class ClaimsScreen extends StatelessWidget {
  const ClaimsScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final key = GlobalKey<LoadedState<List<Map<String, dynamic>>>>();
    return Scaffold(
      appBar: AppBar(title: Text(s.t('more.returns'))),
      floatingActionButton: context.session.can('claims.create')
          ? FloatingActionButton.extended(
              onPressed: () async {
                await context.push(const ReturnForm());
                key.currentState?.reload();
              },
              icon: const Icon(Icons.add),
              label: Text(s.t('claim.newReturn')),
            )
          : null,
      body: Loaded<List<Map<String, dynamic>>>(
        key: key,
        load: () async => ((await context.api.get('/claims', {'pageSize': 100}))['items'] as List).cast(),
        builder: (context, items, reload) => items.isEmpty
            ? const Empty()
            : ListView(padding: const EdgeInsets.only(bottom: 88), children: [
                for (final c in items)
                  ListTile(
                    title: Text('${distName(c['distributor'], lang)}\n${s.t('claim.type.${c['type']}')}'),
                    isThreeLine: true,
                    subtitle: Ltr('${c['claimNo']} · ${Fmt.money(c['claimedAmount'])}'),
                    trailing: Pill(s.t('status.${c['status']}'), statusColor(c['status'])),
                    onTap: c['status'] == 'submitted' && c['type'] == 'return' && context.session.can('claims.verify')
                        ? () async {
                            final note = await askText(context, s.t('claim.verify'), label: s.t('common.note'));
                            if (note == null || !context.mounted) return;
                            await context.guard(() => context.api.post('/claims/${c['id']}/verify', {'note': note}), success: s.t('common.saved'));
                            reload();
                          }
                        : null,
                  ),
              ]),
      ),
    );
  }
}

class ReturnForm extends StatefulWidget {
  const ReturnForm({super.key});
  @override
  State<ReturnForm> createState() => _ReturnFormState();
}

class _ReturnFormState extends State<ReturnForm> {
  List<Map<String, dynamic>> _dists = [];
  List<Map<String, dynamic>> _products = [];
  String? _dist;
  final List<Map<String, dynamic>> _lines = [];
  final List<String> _photos = [];
  bool _busy = false;

  Map<String, dynamic> _newLine() => {'productId': null, 'batch': TextEditingController(), 'outer': TextEditingController(), 'inner': TextEditingController(), 'reason': 'expired'};

  @override
  void initState() {
    super.initState();
    _lines.add(_newLine());
    Future.wait([context.cache.distributors(), context.cache.products()]).then((r) {
      if (mounted) setState(() => (_dists = r[0], _products = r[1], _dist = r[0].length == 1 ? r[0].first['id'] as String : null));
    });
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    final r = await context.guard(() => context.api.post('/claims/returns', {
          'distributorId': _dist,
          'photoFileIds': _photos,
          'lines': [
            for (final l in _lines)
              {
                'productId': l['productId'],
                'batchNo': (l['batch'] as TextEditingController).text.trim(),
                'qtyOuter': int.tryParse((l['outer'] as TextEditingController).text) ?? 0,
                'qtyInner': int.tryParse((l['inner'] as TextEditingController).text) ?? 0,
                'reason': l['reason'],
              },
          ],
        }), success: context.tr('common.saved'));
    if (!mounted) return;
    setState(() => _busy = false);
    if (r != null) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('claim.newReturn'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        if (_dists.length != 1)
          DropdownButtonFormField<String>(
            initialValue: _dist,
            isExpanded: true,
            decoration: deco(s.t('shop.distributor')),
            items: [for (final d in _dists) DropdownMenuItem(value: d['id'] as String, child: Text(distName(d, lang), overflow: TextOverflow.ellipsis))],
            onChanged: (v) => setState(() => _dist = v),
          ),
        for (final (i, l) in _lines.indexed)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(children: [
                DropdownButtonFormField<String>(
                  initialValue: l['productId'],
                  isExpanded: true,
                  decoration: deco(s.t('qty.product')),
                  items: [for (final p in _products) DropdownMenuItem(value: p['id'] as String, child: Text(productName(p, lang), overflow: TextOverflow.ellipsis))],
                  onChanged: (v) => setState(() => l['productId'] = v),
                ),
                gap(8),
                TextField(controller: l['batch'], textDirection: TextDirection.ltr, decoration: deco(s.t('stock.batchNo'))),
                gap(8),
                Row(children: [
                  Expanded(child: TextField(controller: l['outer'], keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: deco(s.t('qty.outer')))),
                  const SizedBox(width: 8),
                  Expanded(child: TextField(controller: l['inner'], keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: deco(s.t('qty.inner')))),
                ]),
                gap(8),
                Row(children: [
                  for (final r in ['expired', 'damaged'])
                    Padding(padding: const EdgeInsetsDirectional.only(end: 8), child: ChoiceChip(label: Text(s.t('reason.$r')), selected: l['reason'] == r, onSelected: (_) => setState(() => l['reason'] = r))),
                  const Spacer(),
                  if (_lines.length > 1) IconButton(onPressed: () => setState(() => _lines.removeAt(i)), icon: const Icon(Icons.delete_outline)),
                ]),
              ]),
            ),
          ),
        TextButton.icon(onPressed: () => setState(() => _lines.add(_newLine())), icon: const Icon(Icons.add), label: Text(s.t('common.addLine'))),
        OutlinedButton.icon(
          onPressed: () async {
            final id = await takePhoto(context);
            if (id != null) setState(() => _photos.add(id));
          },
          icon: const Icon(Icons.photo_camera),
          label: Text('${s.t('photo.camera')} (${_photos.length})'),
        ),
        gap(24),
        SizedBox(height: 52, child: FilledButton(onPressed: _busy || _dist == null ? null : _save, child: Text(s.t('common.save')))),
      ]),
    );
  }
}

/// Distributor's own warehouse stock, with a physical count.
class StockScreen extends StatelessWidget {
  const StockScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final key = GlobalKey<LoadedState<List<Map<String, dynamic>>>>();
    return Scaffold(
      appBar: AppBar(title: Text(s.t('more.stock'))),
      floatingActionButton: context.session.can('stock.count')
          ? FloatingActionButton.extended(
              onPressed: () async {
                await context.push(const CountScreen());
                key.currentState?.reload();
              },
              icon: const Icon(Icons.fact_check_outlined),
              label: Text(s.t('count.title')),
            )
          : null,
      body: Loaded<List<Map<String, dynamic>>>(
        key: key,
        load: () async => ((await context.api.get('/stock', {'kind': 'distributor'})) as List).cast(),
        builder: (context, rows, _) {
          final total = rows.fold<num>(0, (a, r) => a + (r['kg'] as num));
          return rows.isEmpty
              ? const Empty()
              : ListView(padding: const EdgeInsets.only(bottom: 88), children: [
                  ListTile(title: Text(s.t('common.total')), trailing: Ltr('${total.toStringAsFixed(1)} kg', style: Theme.of(context).textTheme.titleLarge)),
                  const Divider(),
                  for (final r in rows)
                    ListTile(
                      title: Text(productName(r, lang)),
                      subtitle: Ltr('${r['outer']} ${s.t('unit.${r['outerUnit']}')} + ${r['inner']} ${s.t('unit.${r['innerUnit']}')}'),
                      trailing: Ltr('${(r['kg'] as num).toStringAsFixed(1)} kg'),
                    ),
                ]);
        },
      ),
    );
  }
}

class CountScreen extends StatefulWidget {
  const CountScreen({super.key});
  @override
  State<CountScreen> createState() => _CountScreenState();
}

class _CountScreenState extends State<CountScreen> {
  List<Map<String, dynamic>> _products = [];
  final _system = <String, Map>{};
  final _outer = <String, TextEditingController>{};
  final _inner = <String, TextEditingController>{};
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    Future.wait([context.cache.products(), context.api.get('/stock', {'kind': 'distributor'})]).then((r) {
      if (!mounted) return;
      setState(() {
        _products = (r[0] as List).cast();
        for (final x in (r[1] as List)) {
          _system[x['productId']] = x;
        }
        for (final p in _products) {
          _outer[p['id']] = TextEditingController();
          _inner[p['id']] = TextEditingController();
        }
      });
    });
  }

  Future<void> _save() async {
    final lines = [
      for (final p in _products)
        if (_outer[p['id']]!.text.isNotEmpty || _inner[p['id']]!.text.isNotEmpty)
          {'productId': p['id'], 'qtyOuter': int.tryParse(_outer[p['id']]!.text) ?? 0, 'qtyInner': int.tryParse(_inner[p['id']]!.text) ?? 0},
    ];
    if (lines.isEmpty) return;
    setState(() => _busy = true);
    final r = await context.guard(
      () => context.api.post('/stock/distributor-count', {'distributorId': context.session.profile!.distributorId, 'lines': lines}),
      success: context.tr('count.done'),
    );
    if (!mounted) return;
    setState(() => _busy = false);
    if (r != null) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('count.title'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text(s.t('count.hint')),
        gap(),
        for (final p in _products)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(productName(p, lang)),
                  Ltr('${s.t('count.system')}: ${_system[p['id']]?['outer'] ?? 0} + ${_system[p['id']]?['inner'] ?? 0}', style: Theme.of(context).textTheme.bodySmall),
                ]),
              ),
              SizedBox(width: 70, child: TextField(controller: _outer[p['id']], keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: deco(s.t('unit.${p['outerUnit']}')))),
              const SizedBox(width: 6),
              SizedBox(width: 70, child: TextField(controller: _inner[p['id']], keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: deco(s.t('unit.${p['innerUnit']}')))),
            ]),
          ),
        gap(),
        SizedBox(height: 52, child: FilledButton(onPressed: _busy ? null : _save, child: Text(s.t('common.save')))),
      ]),
    );
  }
}

/// Distributor's salesmen: add, reset password, reset phone, block.
class TeamScreen extends StatelessWidget {
  const TeamScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final key = GlobalKey<LoadedState<List<Map<String, dynamic>>>>();
    final distId = context.session.profile!.distributorId;
    Future<void> secret(String title, String name, String pass) => showDialog(
          context: context,
          builder: (c) => AlertDialog(
            title: Text(title),
            content: Column(mainAxisSize: MainAxisSize.min, children: [
              Text(s.t('user.tempPasswordNote', {'name': name})),
              gap(),
              SelectableText(pass, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.bold)),
            ]),
            actions: [FilledButton(onPressed: () => Navigator.pop(c), child: Text(s.t('common.close')))],
          ),
        );
    return Scaffold(
      appBar: AppBar(title: Text(s.t('more.team'))),
      floatingActionButton: FloatingActionButton.extended(
        icon: const Icon(Icons.person_add),
        label: Text(s.t('team.add')),
        onPressed: () async {
          final name = TextEditingController();
          final phone = TextEditingController();
          final vehicle = TextEditingController();
          final ok = await showDialog<bool>(
            context: context,
            builder: (c) => AlertDialog(
              title: Text(s.t('team.add')),
              content: Column(mainAxisSize: MainAxisSize.min, children: [
                TextField(controller: name, decoration: deco(s.t('user.fullName'))),
                gap(8),
                TextField(controller: phone, keyboardType: TextInputType.phone, textDirection: TextDirection.ltr, decoration: deco(s.t('user.username'))),
                gap(8),
                TextField(controller: vehicle, textDirection: TextDirection.ltr, decoration: deco(s.t('user.vehicle'))),
              ]),
              actions: [
                TextButton(onPressed: () => Navigator.pop(c, false), child: Text(s.t('common.cancel'))),
                FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(s.t('common.save'))),
              ],
            ),
          );
          if (ok != true || !context.mounted) return;
          final r = await context.guard(() => context.api.post('/users', {
                'username': phone.text.trim(),
                'phone': phone.text.trim(),
                'fullName': name.text.trim(),
                'roleCode': 'salesman',
                'distributorId': distId,
                'language': 'ur',
                if (vehicle.text.trim().isNotEmpty) 'vehicleNo': vehicle.text.trim(),
              }));
          if (r != null && context.mounted) {
            await secret(s.t('user.tempPassword'), name.text, r['temporaryPassword']);
            key.currentState?.reload();
          }
        },
      ),
      body: Loaded<List<Map<String, dynamic>>>(
        key: key,
        load: () async => ((await context.api.get('/users', {'roleCode': 'salesman', 'pageSize': 100}))['items'] as List).cast(),
        builder: (context, items, reload) => items.isEmpty
            ? ListView(children: [Padding(padding: const EdgeInsets.all(48), child: Center(child: Text(s.t('team.none'))))])
            : ListView(padding: const EdgeInsets.only(bottom: 88), children: [
                for (final u in items)
                  ListTile(
                    leading: CircleAvatar(child: Text((u['fullName'] as String).characters.first)),
                    title: Text(u['fullName']),
                    subtitle: Ltr('${u['username']}${u['vehicleNo'] != null ? ' · ${u['vehicleNo']}' : ''}'),
                    trailing: PopupMenuButton<String>(
                      onSelected: (a) async {
                        if (a == 'password') {
                          final r = await context.guard(() => context.api.post('/users/${u['id']}/reset-password'));
                          if (r != null && context.mounted) await secret(s.t('user.tempPassword'), u['fullName'], r['temporaryPassword']);
                        } else if (a == 'device') {
                          await context.guard(() => context.api.post('/users/${u['id']}/reset-device'), success: s.t('common.saved'));
                        } else {
                          await context.guard(() => context.api.post('/users/${u['id']}/status', {'status': a}), success: s.t('common.saved'));
                          reload();
                        }
                      },
                      itemBuilder: (_) => [
                        PopupMenuItem(value: 'password', child: Text(s.t('user.resetPassword'))),
                        PopupMenuItem(value: 'device', child: Text(s.t('user.resetDevice'))),
                        if (u['status'] == 'active') PopupMenuItem(value: 'blocked', child: Text(s.t('user.block'))),
                        if (u['status'] != 'active') PopupMenuItem(value: 'active', child: Text(s.t('user.unblock'))),
                      ],
                    ),
                  ),
              ]),
      ),
    );
  }
}

/// Routes (areas) with their shops; add shops on a route.
class RoutesScreen extends StatelessWidget {
  const RoutesScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final distId = context.session.profile!.distributorId!;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('more.routes'))),
      body: Loaded<List<Map<String, dynamic>>>(
        load: () async => ((await context.api.get('/distributors/$distId/routes')) as List).cast(),
        builder: (context, routes, _) => ListView(children: [
          for (final r in routes)
            ListTile(
              title: Text('${r['code']} · ${nameOf(r, lang)}'),
              subtitle: Text((r['weekdays'] as List).map((d) => s.t('day.$d')).join(lang == 'ur' ? '، ' : ', ')),
              trailing: Ltr('${r['shopCount']}'),
              onTap: () => context.push(ShopsOnRoute(distributorId: distId, route: r)),
            ),
        ]),
      ),
    );
  }
}

class ShopsOnRoute extends StatelessWidget {
  const ShopsOnRoute({super.key, required this.distributorId, required this.route});
  final String distributorId;
  final Map route;
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final key = GlobalKey<LoadedState<List<Map<String, dynamic>>>>();
    return Scaffold(
      appBar: AppBar(title: Text('${route['code']} · ${nameOf(route, lang)}')),
      floatingActionButton: context.session.can('shops.manage')
          ? FloatingActionButton.extended(
              icon: const Icon(Icons.add_business),
              label: Text(s.t('shop.addHere')),
              onPressed: () async {
                final name = TextEditingController();
                final owner = TextEditingController();
                final phone = TextEditingController();
                final ok = await showDialog<bool>(
                  context: context,
                  builder: (c) => AlertDialog(
                    title: Text(s.t('shop.add')),
                    content: Column(mainAxisSize: MainAxisSize.min, children: [
                      TextField(controller: name, decoration: deco(s.t('shop.name'))),
                      gap(8),
                      TextField(controller: owner, decoration: deco(s.t('shop.owner'))),
                      gap(8),
                      TextField(controller: phone, keyboardType: TextInputType.phone, textDirection: TextDirection.ltr, decoration: deco(s.t('shop.whatsapp'))),
                    ]),
                    actions: [
                      TextButton(onPressed: () => Navigator.pop(c, false), child: Text(s.t('common.cancel'))),
                      FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(s.t('common.save'))),
                    ],
                  ),
                );
                if (ok != true || !context.mounted) return;
                await context.guard(() => context.api.post('/shops', {
                      'distributorId': distributorId,
                      'routeId': route['id'],
                      'shopName': name.text.trim(),
                      if (owner.text.trim().isNotEmpty) 'ownerName': owner.text.trim(),
                      if (phone.text.trim().isNotEmpty) 'phone': phone.text.trim(),
                      if (phone.text.trim().isNotEmpty) 'whatsapp': phone.text.trim(),
                    }), success: s.t('common.saved'));
                key.currentState?.reload();
              },
            )
          : null,
      body: Loaded<List<Map<String, dynamic>>>(
        key: key,
        load: () async => ((await context.api.get('/shops', {'routeId': route['id'], 'pageSize': 500}))['items'] as List).cast(),
        builder: (context, shops, _) => shops.isEmpty
            ? const Empty()
            : ListView(padding: const EdgeInsets.only(bottom: 88), children: [
                for (final sh in shops)
                  ListTile(
                    leading: CircleAvatar(child: Ltr('${sh['visitOrder']}')),
                    title: Text(nameOf(sh, lang, en: 'shopName', ur: 'shopNameUr')),
                    subtitle: Ltr('${sh['ownerName'] ?? ''} ${sh['phone'] ?? ''}'),
                    trailing: Ltr(Fmt.money(sh['balance'])),
                  ),
              ]),
      ),
    );
  }
}

class DistributorSettingsScreen extends StatefulWidget {
  const DistributorSettingsScreen({super.key});
  @override
  State<DistributorSettingsScreen> createState() => _DistributorSettingsScreenState();
}

class _DistributorSettingsScreenState extends State<DistributorSettingsScreen> {
  String? _timing;

  @override
  void initState() {
    super.initState();
    context.api.get('/distributors/${context.session.profile!.distributorId}').then((d) {
      if (mounted) setState(() => _timing = d['invoiceTiming']);
    });
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('more.settings'))),
      body: _timing == null
          ? const Center(child: CircularProgressIndicator())
          : ListView(padding: const EdgeInsets.all(16), children: [
              Text(s.t('dist.invoiceTiming'), style: Theme.of(context).textTheme.titleMedium),
              for (final t in ['delivery', 'booking'])
                ListTile(
                  leading: Icon(_timing == t ? Icons.radio_button_checked : Icons.radio_button_unchecked),
                  title: Text(s.t('invoice.$t')),
                  onTap: () async {
                    final r = await context.guard(
                      () => context.api.patch('/distributors/${context.session.profile!.distributorId}/settings', {'invoiceTiming': t}),
                      success: s.t('common.saved'),
                    );
                    if (r != null && mounted) setState(() => _timing = t);
                  },
                ),
            ]),
    );
  }
}

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../screens/login.dart';
import '../screens/phase5.dart';
import '../ui.dart';
import 'pricing.dart';
import 'receipt.dart';
import 'store.dart';

String _m(int paisa) => Fmt.money(paisa / 100, symbol: false);

String qtyText(Map p, int qtyInner, String lang) {
  final per = (p['innerPerOuter'] as num).toInt();
  final s = S.of(lang);
  final o = qtyInner ~/ per, i = qtyInner % per;
  return [
    if (o != 0) '$o ${s.t('unit.${p['outerUnit']}')}',
    if (i != 0 || o == 0) '$i ${s.t('unit.${p['innerUnit']}')}',
  ].join(' + ');
}

/// Salesman app: opens the encrypted phone store, then Route / My day / More tabs.
class SalesmanShell extends StatefulWidget {
  const SalesmanShell({super.key});
  @override
  State<SalesmanShell> createState() => _SalesmanShellState();
}

class _SalesmanShellState extends State<SalesmanShell> {
  late final SalesmanStore _store = SalesmanStore(context.session.api, context.session.profile!.id);
  late final Cache _cache = Cache(context.session.api);
  late final Future<void> _ready = _store.load().then((_) => _store.sync(quiet: true));
  int _tab = 0;

  @override
  void initState() {
    super.initState();
    _store.addListener(_onStore);
  }

  void _onStore() {
    if (_store.disabled && mounted) context.session.logout();
  }

  @override
  void dispose() {
    _store.removeListener(_onStore);
    _store.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    return MultiProvider(
      providers: [ChangeNotifierProvider.value(value: _store), Provider.value(value: _cache)],
      child: FutureBuilder(
        future: _ready,
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) return const Scaffold(body: Center(child: CircularProgressIndicator()));
          final tabs = <(String, IconData, Widget)>[
            ('sm.route', Icons.storefront_outlined, const RouteTab()),
            ('sm.day', Icons.today_outlined, const DayTab()),
            ('sm.more', Icons.menu, const SalesmanMore()),
          ];
          return Scaffold(
            body: SafeArea(child: Column(children: [const InboxBanner(), Expanded(child: IndexedStack(index: _tab, children: [for (final t in tabs) t.$3]))])),
            bottomNavigationBar: NavigationBar(
              selectedIndex: _tab,
              onDestinationSelected: (i) => setState(() => _tab = i),
              destinations: [for (final t in tabs) NavigationDestination(icon: Icon(t.$2), label: s.t(t.$1))],
            ),
          );
        },
      ),
    );
  }
}

/// Opens a page that can read the salesman store.
Future<T?> openSm<T>(BuildContext context, Widget page) {
  final store = context.read<SalesmanStore>();
  final cache = context.read<Cache>();
  return Navigator.push<T>(
    context,
    MaterialPageRoute(builder: (_) => MultiProvider(providers: [ChangeNotifierProvider.value(value: store), Provider.value(value: cache)], child: page)),
  );
}

/// Sync line shown on top of the main tabs.
class SyncBar extends StatelessWidget {
  const SyncBar({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final st = context.watch<SalesmanStore>();
    final last = st.lastSync == null ? '-' : '${st.lastSync!.hour.toString().padLeft(2, '0')}:${st.lastSync!.minute.toString().padLeft(2, '0')}';
    final (color, text) = st.syncing
        ? (Colors.blue, s.t('sm.syncing'))
        : st.failed > 0
            ? (Colors.red, s.t('sm.failed', {'n': st.failed}))
            : st.pending > 0
                ? (Colors.orange, s.t('sm.pending', {'n': st.pending}))
                : (Colors.green, s.t('sm.allSent'));
    return Material(
      color: color.withValues(alpha: 0.10),
      child: ListTile(
        dense: true,
        leading: st.syncing ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : Icon(Icons.cloud_sync, color: color),
        title: Text(text, style: TextStyle(color: color, fontWeight: FontWeight.w600)),
        subtitle: Text(st.lastError ?? s.t('sm.lastSync', {'t': last})),
        trailing: TextButton(
          onPressed: st.syncing ? null : () => st.failed > 0 ? st.retryFailed() : st.sync(),
          child: Text(s.t(st.failed > 0 ? 'sm.retry' : 'sm.sync')),
        ),
      ),
    );
  }
}

// ============================================================ Route tab
class RouteTab extends StatefulWidget {
  const RouteTab({super.key});
  @override
  State<RouteTab> createState() => _RouteTabState();
}

class _RouteTabState extends State<RouteTab> {
  String _q = '';

  Future<void> _startDay() async {
    final st = context.read<SalesmanStore>();
    final s = S.of(context.session.language);
    String? remarks;
    if (((st.snap!['unsettledDays'] as num?) ?? 0) > 0) {
      remarks = await askText(context, s.t('sm.unsettled', {'n': st.snap!['unsettledDays']}), label: s.t('sm.remarks'));
      if (remarks == null) return;
    }
    if (!mounted) return;
    await context.guard(() => st.startDay(remarks), success: s.t('sm.dayOpen'));
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final st = context.watch<SalesmanStore>();
    if (st.snap == null) {
      return Column(children: [
        const SyncBar(),
        Expanded(child: Center(child: Padding(padding: const EdgeInsets.all(32), child: Text(s.t('sm.noData'), textAlign: TextAlign.center)))),
      ]);
    }
    final today = st.todayRouteIds.toSet();
    final visited = st.visitedShops();
    final toDeliver = st.deliveries.map((d) => d['shopId']).toSet();
    bool match(Map sh) => _q.isEmpty || '${sh['shopName']} ${sh['shopNameUr'] ?? ''} ${sh['code']} ${sh['phone'] ?? ''}'.toLowerCase().contains(_q.toLowerCase());
    final all = [...st.shops, ...st.records.where((r) => r['type'] == 'shop').map((r) => r['shop'] as Map<String, dynamic>)];
    final mine = all.where((sh) => (today.contains(sh['routeId']) || toDeliver.contains(sh['id'])) && match(sh)).toList()
      ..sort((a, b) => ((a['visitOrder'] as num?) ?? 0).compareTo((b['visitOrder'] as num?) ?? 0));
    final others = _q.isEmpty ? <Map<String, dynamic>>[] : all.where((sh) => !mine.contains(sh) && match(sh)).toList();
    final routeNames = st.routes.where((r) => today.contains(r['id'])).map((r) => nameOf(r, lang)).join(', ');

    Widget tile(Map<String, dynamic> sh) {
      final bal = st.balance(sh['id']);
      final done = visited.contains(sh['id']);
      return ListTile(
        leading: CircleAvatar(
          backgroundColor: done ? Colors.green.withValues(alpha: 0.15) : null,
          child: Icon(done ? Icons.check : Icons.store, color: done ? Colors.green : null),
        ),
        title: Text(nameOf(sh, lang, en: 'shopName', ur: 'shopNameUr')),
        subtitle: Wrap(spacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
          Ltr('${sh['code'] ?? ''}'),
          if (toDeliver.contains(sh['id'])) Pill(s.t('sm.toDeliver'), Colors.blue),
          if (sh['status'] == 'pending') Pill(s.t('shop.status.pending'), Colors.orange),
        ]),
        trailing: Ltr(_m(bal), style: TextStyle(fontWeight: FontWeight.bold, color: bal > 0 ? Colors.red.shade700 : null)),
        onTap: () => openSm(context, ShopScreen(shopId: sh['id'])),
      );
    }

    return RefreshIndicator(
      onRefresh: () => st.sync(),
      child: ListView(children: [
        const SyncBar(),
        if (!st.dayStarted)
          Card(
            margin: const EdgeInsets.all(12),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Text(s.t('sm.startHint')),
                if (((st.snap!['unsettledDays'] as num?) ?? 0) > 0)
                  Padding(padding: const EdgeInsets.only(top: 8), child: Text(s.t('sm.unsettled', {'n': st.snap!['unsettledDays']}), style: const TextStyle(color: Colors.orange))),
                gap(),
                FilledButton.icon(onPressed: _startDay, icon: const Icon(Icons.play_arrow), label: Text(s.t('sm.startDay'))),
              ]),
            ),
          ),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
          child: TextField(decoration: deco(s.t('sm.search')).copyWith(prefixIcon: const Icon(Icons.search), isDense: true), onChanged: (v) => setState(() => _q = v.trim())),
        ),
        ListTile(
          title: Text('${s.t('sm.todayRoute')} (${mine.length})', style: Theme.of(context).textTheme.titleSmall),
          subtitle: routeNames.isEmpty ? null : Text(routeNames),
          trailing: TextButton.icon(onPressed: () => openSm(context, const NewShopScreen()), icon: const Icon(Icons.add_business), label: Text(s.t('sm.newShop'))),
        ),
        for (final sh in mine) tile(sh),
        if (others.isNotEmpty) ListTile(title: Text(s.t('sm.otherShops'), style: Theme.of(context).textTheme.titleSmall)),
        for (final sh in others) tile(sh),
        if (mine.isEmpty && others.isEmpty) Padding(padding: const EdgeInsets.all(32), child: Center(child: Text(s.t('common.noData')))),
        gap(80),
      ]),
    );
  }
}

// ============================================================ Shop
class ShopScreen extends StatelessWidget {
  const ShopScreen({super.key, required this.shopId});
  final String shopId;

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final st = context.watch<SalesmanStore>();
    final sh = st.shop(shopId)!;
    final bal = st.balance(shopId);
    final dels = st.deliveries.where((d) => d['shopId'] == shopId).toList();
    final todays = st.records.where((r) => r['shopId'] == shopId && r['receipt'] != null).toList().reversed.toList();
    final offRoute = !st.todayRouteIds.contains(sh['routeId']);
    void go(Widget page) {
      if (!st.dayStarted) return context.toast(s.t('sm.needDay'), error: true);
      openSm(context, page);
    }

    Widget action(IconData icon, String key, VoidCallback onTap, {Color? color}) => SizedBox(
          width: 108,
          child: Card(
            child: InkWell(
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 6),
                child: Column(children: [Icon(icon, size: 30, color: color ?? Theme.of(context).colorScheme.primary), gap(6), Text(s.t(key), textAlign: TextAlign.center)]),
              ),
            ),
          ),
        );
    return Scaffold(
      appBar: AppBar(title: Text(nameOf(sh, lang, en: 'shopName', ur: 'shopNameUr'))),
      body: ListView(padding: const EdgeInsets.all(12), children: [
        Card(
          child: ListTile(
            title: Text(s.t('common.balance')),
            subtitle: Wrap(spacing: 8, children: [
              if ((sh['ownerName'] ?? '').toString().isNotEmpty) Text('${sh['ownerName']}'),
              if ((sh['phone'] ?? '').toString().isNotEmpty) Ltr('${sh['phone']}'),
              if (sh['creditMode'] != null && sh['creditMode'] != 'off') Text('${s.t('shop.creditLimit')}: ${Fmt.money(sh['creditLimit'] ?? 0, symbol: false)}'),
              if (offRoute) Pill(s.t('sm.offRoute'), Colors.orange),
            ]),
            trailing: Ltr(_m(bal), style: Theme.of(context).textTheme.headlineSmall?.copyWith(color: bal > 0 ? Colors.red.shade700 : Colors.green.shade700)),
          ),
        ),
        gap(),
        Wrap(alignment: WrapAlignment.center, spacing: 4, runSpacing: 4, children: [
          action(Icons.local_shipping, 'act.sale', () => go(BillScreen(shopId: shopId, kind: 'van_sale'))),
          action(Icons.edit_note, 'act.booking', () => go(BillScreen(shopId: shopId, kind: 'booking'))),
          for (final d in dels) action(Icons.inventory, 'act.deliver', () => go(DeliverScreen(booking: d)), color: Colors.blue),
          action(Icons.payments, 'act.recovery', () => go(RecoveryScreen(shopId: shopId))),
          action(Icons.assignment_return, 'act.return', () => go(ReturnScreen(shopId: shopId))),
          action(Icons.do_not_disturb_on, 'act.noSale', () async {
            if (!st.dayStarted) return context.toast(s.t('sm.needDay'), error: true);
            final reason = await showModalBottomSheet<String>(
              context: context,
              builder: (c) => SafeArea(
                child: Wrap(children: [
                  ListTile(title: Text(s.t('noSale.title'), style: Theme.of(c).textTheme.titleMedium)),
                  for (final k in ['closed', 'stock', 'money', 'other']) ListTile(title: Text(s.t('noSale.$k')), onTap: () => Navigator.pop(c, s.t('noSale.$k'))),
                ]),
              ),
            );
            if (reason == null || !context.mounted) return;
            final pos = await currentPosition();
            await st.add('visit', {'shopId': shopId, 'outcome': 'no_sale', 'reason': reason, 'lat': pos?.lat, 'lng': pos?.lng}, {'shopId': shopId, 'title': '${s.t('act.noSale')}: $reason'});
            if (context.mounted) context.toast(s.t('sm.saved'));
          }, color: Colors.grey),
        ]),
        if (todays.isNotEmpty) ...[
          gap(),
          Text(s.t('sm.history'), style: Theme.of(context).textTheme.titleSmall),
          for (final r in todays) HistoryTile(record: r),
        ],
      ]),
    );
  }
}

/// One record of today (bill, receipt, return…), tap to see the receipt again.
class HistoryTile extends StatelessWidget {
  const HistoryTile({super.key, required this.record});
  final Map<String, dynamic> record;
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final st = context.watch<SalesmanStore>();
    final ev = st.outbox.where((e) => e['id'] == record['eventId']).firstOrNull;
    final (icon, color) = record['synced'] == true
        ? (Icons.cloud_done, Colors.green)
        : ev?['status'] == 'error'
            ? (Icons.error, Colors.red)
            : (Icons.cloud_upload, Colors.orange);
    final rc = record['receipt'] as Map?;
    return ListTile(
      dense: true,
      leading: Icon(icon, color: color),
      title: Text('${record['title'] ?? s.t('rcpt.${record['type']}')}'),
      subtitle: Text([if (rc != null) rc['docNo'], if (ev?['error'] != null) ev!['error']].join(' · ')),
      trailing: record['amount'] == null ? null : Ltr(_m((record['amount'] as num).toInt())),
      onTap: rc == null ? null : () => openSm(context, ReceiptScreen(data: receiptFromJson(rc, st), reprint: true)),
    );
  }
}

// ============================================================ Bill (van sale / booking)
class _Line {
  _Line(this.productId);
  final String productId;
  int outer = 0, inner = 0;
}

class BillScreen extends StatefulWidget {
  const BillScreen({super.key, required this.shopId, required this.kind});
  final String shopId;
  final String kind; // van_sale | booking
  @override
  State<BillScreen> createState() => _BillScreenState();
}

class _BillScreenState extends State<BillScreen> {
  final List<_Line> _lines = [];
  String? _approver;
  bool _zmPct = true, _distPct = true;
  final _zm = TextEditingController(), _dist = TextEditingController(), _paid = TextEditingController(), _note = TextEditingController();
  String _method = 'cash';
  bool _saving = false;

  num? _num(TextEditingController c) => num.tryParse(c.text.trim());

  PricedBill? _price(SalesmanStore st) {
    final input = [for (final l in _lines) if (l.outer + l.inner > 0) LineIn(l.productId, l.outer, l.inner)];
    if (input.isEmpty) return null;
    final zm = _approver != null && (_num(_zm) ?? 0) > 0 ? (_zmPct ? Disc(percent: _num(_zm)) : Disc(amount: _num(_zm))) : null;
    final di = (_num(_dist) ?? 0) > 0 ? (_distPct ? Disc(percent: _num(_dist)) : Disc(amount: _num(_dist))) : null;
    return priceBill(input, st.prices, st.schemes, zmSo: zm, dist: di);
  }

  Future<void> _addProduct(SalesmanStore st) async {
    final lang = context.session.language;
    final picked = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (c) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.7,
        builder: (c, sc) => ListView(controller: sc, children: [
          // Van sale: what is on the vehicle comes first.
          for (final p in [...st.products.where((p) => !_lines.any((l) => l.productId == p['id']))]
            ..sort((a, b) => widget.kind == 'van_sale' ? (st.vehicleQty(b['id']) > 0 ? 1 : 0) - (st.vehicleQty(a['id']) > 0 ? 1 : 0) : 0))
            ListTile(
              title: Text(productName(p, lang)),
              subtitle: Text('${Fmt.money(p['priceOuter'], symbol: false)} / ${S.of(lang).t('unit.${p['outerUnit']}')} · ${Fmt.money(p['priceInner'], symbol: false)} / ${S.of(lang).t('unit.${p['innerUnit']}')}'),
              trailing: widget.kind == 'van_sale' ? Ltr(qtyText(p, st.vehicleQty(p['id']), lang)) : null,
              onTap: () => Navigator.pop(c, p['id'] as String),
            ),
        ]),
      ),
    );
    if (picked != null) setState(() => _lines.add(_Line(picked)));
  }

  Future<void> _save(SalesmanStore st, PricedBill b) async {
    final s = S.of(context.session.language);
    final lang = context.session.language;
    final van = widget.kind == 'van_sale';
    final charged = van || st.snap!['distributor']['invoiceTiming'] == 'booking';
    final paid = toPaisaD(_num(_paid) ?? 0);
    final sh = st.shop(widget.shopId)!;
    final prev = st.balance(widget.shopId);
    setState(() => _saving = true);
    final pos = await currentPosition();
    final billId = st.newId();
    final billNo = st.nextNo('bill');
    final zmSo = _approver != null && b.zmSoDiscount > 0
        ? {'authorisedBy': _approver, if (_zmPct) 'percent': _num(_zm) else 'amount': _num(_zm), if (_note.text.trim().isNotEmpty) 'note': _note.text.trim()}
        : null;
    final dist = b.distDiscount > 0 ? {if (_distPct) 'percent': _num(_dist) else 'amount': _num(_dist)} : null;
    final stockOut = <String, int>{};
    if (van) {
      for (final l in b.lines) {
        stockOut[l.productId] = (stockOut[l.productId] ?? 0) + l.qtyTotal;
      }
    }
    final receiptNo = paid > 0 ? st.nextNo('receipt') : null;
    final data = ReceiptData(
      kind: van ? 'rcpt.bill' : 'rcpt.booking',
      docNo: billNo,
      shop: sh,
      lines: [
        for (final l in b.lines)
          (productName(st.product(l.productId)!, lang), qtyText(st.product(l.productId)!, l.qtyTotal, lang), l.isFree ? 0 : l.gross),
      ],
      deductions: [(s.t('bill.schemes'), b.schemeDiscount), (s.t('bill.zmSo'), b.zmSoDiscount), (s.t('bill.dist'), b.distDiscount)],
      netToday: b.net,
      prevBalance: prev,
      received: paid,
      newBalance: prev + (charged ? b.net : 0) - paid,
      note: charged ? null : s.t('bill.chargeAtDelivery'),
    );
    await st.add(
      'bill',
      {
        'billNo': billNo, 'kind': widget.kind, 'shopId': widget.shopId, 'clientNet': b.net / 100, 'paidNow': paid / 100,
        'lines': [for (final l in _lines) if (l.outer + l.inner > 0) {'productId': l.productId, 'qtyOuter': l.outer, 'qtyInner': l.inner}],
        'zmSo': zmSo, 'dist': dist, 'lat': pos?.lat, 'lng': pos?.lng,
      },
      {
        'shopId': widget.shopId, 'billId': billId, 'kind': widget.kind, 'title': '${s.t(van ? 'act.sale' : 'act.booking')} · ${nameOf(sh, lang, en: 'shopName', ur: 'shopNameUr')}',
        'amount': b.net, 'balanceDelta': charged ? b.net : 0, 'stockOut': stockOut, 'receipt': receiptToJson(data),
      },
      id: billId,
    );
    if (receiptNo != null) {
      await st.add('receipt', {'receiptNo': receiptNo, 'shopId': widget.shopId, 'billId': billId, 'amount': paid / 100, 'method': _method},
          {'shopId': widget.shopId, 'title': '${s.t('rec.title')} $receiptNo', 'cash': _method == 'cash' ? paid : 0, 'amount': paid, 'balanceDelta': -paid});
    }
    await st.add('visit', {'shopId': widget.shopId, 'outcome': van ? 'sale' : 'booking', 'lat': pos?.lat, 'lng': pos?.lng}, {'shopId': widget.shopId});
    if (!mounted) return;
    Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => ChangeNotifierProvider.value(value: st, child: ReceiptScreen(data: data))));
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final st = context.watch<SalesmanStore>();
    final van = widget.kind == 'van_sale';
    final sh = st.shop(widget.shopId)!;
    final b = _price(st);
    final cap = (st.snap!['salesman']['discountCapPct'] as num?);
    final after = b == null ? 0 : b.gross - b.schemeDiscount;
    final distPct = b == null || after == 0 ? 0 : b.distDiscount * 100 / after;
    final overCap = cap != null && distPct > cap + 0.001;
    final appr = st.approvers.where((a) => a['id'] == _approver).firstOrNull;
    final limits = (st.snap!['discountLimits'] as Map?) ?? {};
    final maxPct = appr == null ? null : (limits[appr['role'] == 'zm' ? 'zmMaxPct' : 'soMaxPct'] as num?);
    final zmPct = b == null || after == 0 ? 0 : b.zmSoDiscount * 100 / after;
    final overMax = maxPct != null && zmPct > maxPct + 0.001;
    final charged = van || st.snap!['distributor']['invoiceTiming'] == 'booking';
    final paid = toPaisaD(_num(_paid) ?? 0);
    final prev = st.balance(widget.shopId);
    final newBal = prev + (charged && b != null ? b.net : 0) - paid;
    final limit = toPaisaD(sh['creditLimit'] ?? 0);
    final mode = sh['creditMode'] ?? 'off';
    final overCredit = mode != 'off' && charged && newBal > limit;
    final short = van && _lines.any((l) {
      final p = st.product(l.productId)!;
      return l.outer * (p['innerPerOuter'] as num).toInt() + l.inner > st.vehicleQty(l.productId);
    });
    final canSave = b != null && !_saving && !(overCredit && mode == 'block') && !overCap;

    Widget qtyField(int value, String label, ValueChanged<int> on) => SizedBox(
          width: 88,
          child: TextFormField(
            initialValue: value == 0 ? '' : '$value',
            keyboardType: TextInputType.number,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            textAlign: TextAlign.center,
            decoration: deco(label).copyWith(isDense: true),
            onChanged: (v) => setState(() => on(int.tryParse(v) ?? 0)),
          ),
        );
    Widget amountRow(String label, int paisa, {bool bold = false, bool minus = false}) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 2),
          child: Row(children: [
            Expanded(child: Text(label, style: bold ? const TextStyle(fontWeight: FontWeight.bold) : null)),
            Ltr('${minus ? '-' : ''}${_m(paisa)}', style: bold ? const TextStyle(fontWeight: FontWeight.bold, fontSize: 16) : null),
          ]),
        );
    Widget discRow(TextEditingController c, bool pct, ValueChanged<bool> onPct) => Row(children: [
          Expanded(child: TextField(controller: c, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: deco(pct ? s.t('bill.percent') : s.t('bill.rupees')).copyWith(isDense: true), onChanged: (_) => setState(() {}))),
          const SizedBox(width: 8),
          SegmentedButton<bool>(
            segments: [ButtonSegment(value: true, label: Text(s.t('bill.percent'))), ButtonSegment(value: false, label: Text(s.t('bill.rupees')))],
            selected: {pct},
            onSelectionChanged: (v) => setState(() => onPct(v.first)),
          ),
        ]);

    return Scaffold(
      appBar: AppBar(title: Text('${s.t(van ? 'bill.vanSale' : 'bill.booking')} · ${nameOf(sh, lang, en: 'shopName', ur: 'shopNameUr')}')),
      body: ListView(padding: const EdgeInsets.all(12), children: [
        for (final l in _lines)
          Builder(builder: (context) {
            final p = st.product(l.productId)!;
            final onV = st.vehicleQty(l.productId);
            final need = l.outer * (p['innerPerOuter'] as num).toInt() + l.inner;
            return Card(
              child: Padding(
                padding: const EdgeInsets.all(10),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Expanded(child: Text(productName(p, lang), style: const TextStyle(fontWeight: FontWeight.w600))),
                    IconButton(icon: const Icon(Icons.close), onPressed: () => setState(() => _lines.remove(l))),
                  ]),
                  Row(children: [
                    qtyField(l.outer, s.t('unit.${p['outerUnit']}'), (v) => l.outer = v),
                    const SizedBox(width: 8),
                    qtyField(l.inner, s.t('unit.${p['innerUnit']}'), (v) => l.inner = v),
                    const Spacer(),
                    if (van) Text(s.t('bill.onVehicle', {'q': qtyText(p, onV, lang)}), style: TextStyle(fontSize: 12, color: need > onV ? Colors.red : Colors.grey.shade700)),
                  ]),
                ]),
              ),
            );
          }),
        OutlinedButton.icon(onPressed: () => _addProduct(st), icon: const Icon(Icons.add), label: Text(s.t('bill.addProduct'))),
        if (short) Padding(padding: const EdgeInsets.only(top: 6), child: Text(s.t('bill.notEnough'), style: const TextStyle(color: Colors.orange))),
        if (b != null) ...[
          for (final f in b.lines.where((x) => x.isFree))
            ListTile(dense: true, leading: const Icon(Icons.card_giftcard, color: Colors.green), title: Text(productName(st.product(f.productId)!, lang)), trailing: Text('${qtyText(st.product(f.productId)!, f.qtyTotal, lang)} · ${s.t('common.free')}')),
          gap(),
          // ZM/SO discount: given on the phone instruction of the SO or ZM, paid by the company.
          ExpansionTile(
            tilePadding: EdgeInsets.zero,
            initiallyExpanded: _approver != null,
            title: Text(s.t('bill.zmSo')),
            children: [
              if (st.approvers.isEmpty) Text(s.t('bill.noApprover')),
              if (st.approvers.isNotEmpty) ...[
                DropdownButtonFormField<String?>(
                  initialValue: _approver,
                  decoration: deco(s.t('bill.approvedBy')).copyWith(isDense: true),
                  items: [
                    DropdownMenuItem(value: null, child: Text(s.t('common.none'))),
                    for (final a in st.approvers) DropdownMenuItem(value: a['id'] as String, child: Text('${(a['role'] as String).toUpperCase()} · ${nameOf(a, lang, en: 'name', ur: 'nameUr')}')),
                  ],
                  onChanged: (v) => setState(() => _approver = v),
                ),
                gap(8),
                if (_approver != null) ...[
                  discRow(_zm, _zmPct, (v) => _zmPct = v),
                  gap(8),
                  TextField(controller: _note, decoration: deco(s.t('bill.note')).copyWith(isDense: true)),
                  if (overMax) Text(s.t('bill.overMax', {'r': (appr!['role'] as String).toUpperCase(), 'p': maxPct}), style: const TextStyle(color: Colors.orange)),
                ],
              ],
              gap(8),
            ],
          ),
          ExpansionTile(
            tilePadding: EdgeInsets.zero,
            title: Text(s.t('bill.dist')),
            children: [
              discRow(_dist, _distPct, (v) => _distPct = v),
              if (overCap) Text(s.t('bill.overCap', {'p': cap}), style: const TextStyle(color: Colors.red)),
              gap(8),
            ],
          ),
          const Divider(),
          amountRow(s.t('money.gross'), b.gross),
          if (b.schemeDiscount > 0) amountRow(s.t('bill.schemes'), b.schemeDiscount, minus: true),
          if (b.zmSoDiscount > 0) amountRow(s.t('bill.zmSo'), b.zmSoDiscount, minus: true),
          if (b.distDiscount > 0) amountRow(s.t('bill.dist'), b.distDiscount, minus: true),
          amountRow(s.t('bill.netToday'), b.net, bold: true),
          amountRow(s.t('bill.prevBalance'), prev),
          if (!charged) Text(s.t('bill.chargeAtDelivery'), style: const TextStyle(color: Colors.blue)),
          gap(),
          Row(children: [
            Expanded(child: TextField(controller: _paid, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: deco(s.t('bill.received')).copyWith(isDense: true), onChanged: (_) => setState(() {}))),
            const SizedBox(width: 8),
            Expanded(child: MethodPicker(value: _method, onChanged: (v) => setState(() => _method = v))),
          ]),
          gap(8),
          amountRow(s.t('bill.newBalance'), newBal, bold: true),
          if (overCredit)
            Text(s.t(mode == 'block' ? 'bill.creditBlock' : 'bill.creditWarn', {'l': _m(limit)}), style: TextStyle(color: mode == 'block' ? Colors.red : Colors.orange, fontWeight: FontWeight.w600)),
        ],
        gap(80),
      ]),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: FilledButton.icon(
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
            onPressed: canSave ? () => _save(st, b) : null,
            icon: _saving ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.save),
            label: Text(s.t(van ? 'bill.save' : 'bill.saveBooking')),
          ),
        ),
      ),
    );
  }
}

class MethodPicker extends StatelessWidget {
  const MethodPicker({super.key, required this.value, required this.onChanged});
  final String value;
  final ValueChanged<String> onChanged;
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    return DropdownButtonFormField<String>(
      initialValue: value,
      decoration: deco(s.t('bill.method')).copyWith(isDense: true),
      items: [
        DropdownMenuItem(value: 'cash', child: Text(s.t('sm.cash'))),
        for (final m in ['jazzcash', 'easypaisa', 'bank']) DropdownMenuItem(value: m, child: Text(s.t('method.$m'))),
      ],
      onChanged: (v) => onChanged(v ?? 'cash'),
    );
  }
}

// ============================================================ Delivery of a booking
class DeliverScreen extends StatefulWidget {
  const DeliverScreen({super.key, required this.booking});
  final Map<String, dynamic> booking;
  @override
  State<DeliverScreen> createState() => _DeliverScreenState();
}

class _DeliverScreenState extends State<DeliverScreen> {
  late final List<Map<String, dynamic>> _paidLines = (widget.booking['lines'] as List).cast<Map<String, dynamic>>().where((l) => l['isFree'] != true).toList();
  late final Map<String, int> _qty = {for (final l in _paidLines) l['productId'] as String: (l['qtyTotal'] as num).toInt()};
  bool _refused = false;
  final _reason = TextEditingController(), _paid = TextEditingController();
  String _method = 'cash';
  bool _saving = false;

  /// Same arithmetic as the server (applyDelivery).
  ({int deliveredNet, double ratio, Map<String, int> out}) _calc() {
    final net = toPaisaD(widget.booking['net']);
    var paidGross = 0, deliveredGross = 0;
    for (final l in _paidLines) {
      final g = toPaisaD(l['gross'] ?? 0);
      final total = (l['qtyTotal'] as num).toInt();
      final q = _refused ? 0 : (_qty[l['productId']] ?? total).clamp(0, total);
      paidGross += g;
      deliveredGross += jsRound(g * q / total);
    }
    final ratio = paidGross == 0 ? 0.0 : deliveredGross / paidGross;
    final out = <String, int>{};
    for (final l in (widget.booking['lines'] as List).cast<Map>()) {
      final total = (l['qtyTotal'] as num).toInt();
      final q = l['isFree'] == true ? (total * ratio).floor() : (_refused ? 0 : (_qty[l['productId']] ?? total).clamp(0, total));
      out[l['productId']] = (out[l['productId']] ?? 0) + q;
    }
    return (deliveredNet: paidGross == 0 ? 0 : jsRound(net * deliveredGross / paidGross), ratio: ratio, out: out);
  }

  Future<void> _save(SalesmanStore st) async {
    final s = S.of(context.session.language);
    final lang = context.session.language;
    final b = widget.booking;
    final c = _calc();
    final net = toPaisaD(b['net']);
    final atBooking = b['invoiceTiming'] == 'booking';
    final delta = atBooking ? -(net - c.deliveredNet) : c.deliveredNet;
    final paid = toPaisaD(num.tryParse(_paid.text.trim()) ?? 0);
    final sh = st.shop(b['shopId'])!;
    final prev = st.balance(b['shopId']);
    setState(() => _saving = true);
    final pos = await currentPosition();
    final data = ReceiptData(
      kind: 'rcpt.delivery',
      docNo: b['billNo'],
      shop: sh,
      lines: [
        for (final l in (b['lines'] as List).cast<Map>())
          if ((c.out[l['productId']] ?? 0) > 0 || l['isFree'] != true)
            (
              productName(st.product(l['productId'])!, lang),
              qtyText(st.product(l['productId'])!, l['isFree'] == true ? ((l['qtyTotal'] as num) * c.ratio).floor() : (_refused ? 0 : _qty[l['productId']]!), lang),
              l['isFree'] == true ? 0 : jsRound(toPaisaD(l['gross'] ?? 0) * (_refused ? 0 : _qty[l['productId']]!) / (l['qtyTotal'] as num)),
            ),
      ],
      netToday: c.deliveredNet,
      prevBalance: prev,
      received: paid,
      newBalance: prev + delta - paid,
      note: _reason.text.trim().isEmpty ? null : _reason.text.trim(),
    );
    final lines = [for (final l in _paidLines) {'productId': l['productId'], 'qtyDelivered': _refused ? 0 : _qty[l['productId']]}];
    await st.add('delivery', {'billId': b['id'], 'outcome': _refused ? 'refused' : 'delivered', 'reason': _reason.text.trim().isEmpty ? null : _reason.text.trim(), 'lines': lines},
        {'shopId': b['shopId'], 'billId': b['id'], 'title': '${s.t('act.deliver')} ${b['billNo']}', 'amount': c.deliveredNet, 'balanceDelta': delta, 'stockOut': c.out, 'receipt': receiptToJson(data)});
    if (paid > 0) {
      final no = st.nextNo('receipt');
      await st.add('receipt', {'receiptNo': no, 'shopId': b['shopId'], 'billId': b['id'], 'amount': paid / 100, 'method': _method},
          {'shopId': b['shopId'], 'title': '${s.t('rec.title')} $no', 'cash': _method == 'cash' ? paid : 0, 'amount': paid, 'balanceDelta': -paid});
    }
    await st.add('visit', {'shopId': b['shopId'], 'outcome': 'delivery', 'lat': pos?.lat, 'lng': pos?.lng}, {'shopId': b['shopId']});
    if (!mounted) return;
    Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => ChangeNotifierProvider.value(value: st, child: ReceiptScreen(data: data))));
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final st = context.watch<SalesmanStore>();
    final b = widget.booking;
    final c = _calc();
    final short = _refused || c.deliveredNet < toPaisaD(b['net']);
    return Scaffold(
      appBar: AppBar(title: Text(s.t('del.title', {'no': b['billNo']}))),
      body: ListView(padding: const EdgeInsets.all(12), children: [
        SwitchListTile(value: _refused, title: Text(s.t('del.refuse')), onChanged: (v) => setState(() => _refused = v)),
        for (final l in (b['lines'] as List).cast<Map>())
          Builder(builder: (context) {
            final p = st.product(l['productId'])!;
            final total = (l['qtyTotal'] as num).toInt();
            if (l['isFree'] == true) {
              return ListTile(leading: const Icon(Icons.card_giftcard, color: Colors.green), title: Text(productName(p, lang)), trailing: Text('${qtyText(p, (total * c.ratio).floor(), lang)} · ${s.t('common.free')}'));
            }
            return ListTile(
              title: Text(productName(p, lang)),
              subtitle: Text('${s.t('load.booked')}: ${qtyText(p, total, lang)}'),
              trailing: SizedBox(
                width: 100,
                child: TextFormField(
                  enabled: !_refused,
                  initialValue: '$total',
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  decoration: deco(s.t('unit.${p['innerUnit']}')).copyWith(isDense: true),
                  onChanged: (v) => setState(() => _qty[l['productId']] = (int.tryParse(v) ?? 0).clamp(0, total)),
                ),
              ),
            );
          }),
        if (short) TextField(controller: _reason, decoration: deco(s.t('del.reason'))),
        const Divider(),
        ListTile(title: Text(s.t('bill.netToday')), trailing: Ltr(_m(c.deliveredNet), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16))),
        Row(children: [
          Expanded(child: TextField(controller: _paid, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: deco(s.t('bill.received')).copyWith(isDense: true))),
          const SizedBox(width: 8),
          Expanded(child: MethodPicker(value: _method, onChanged: (v) => setState(() => _method = v))),
        ]),
      ]),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: FilledButton.icon(
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
            onPressed: _saving || (short && _reason.text.trim().isEmpty && _refused) ? null : () => _save(st),
            icon: const Icon(Icons.check),
            label: Text(s.t('bill.save')),
          ),
        ),
      ),
    );
  }
}

// ============================================================ Recovery
class RecoveryScreen extends StatefulWidget {
  const RecoveryScreen({super.key, required this.shopId});
  final String shopId;
  @override
  State<RecoveryScreen> createState() => _RecoveryScreenState();
}

class _RecoveryScreenState extends State<RecoveryScreen> {
  final _amount = TextEditingController(), _ref = TextEditingController();
  String _method = 'cash';
  bool _saving = false;

  Future<void> _save(SalesmanStore st) async {
    final s = S.of(context.session.language);
    final paid = toPaisaD(num.tryParse(_amount.text.trim()) ?? 0);
    if (paid <= 0) return context.toast(s.t('common.invalidNumber'), error: true);
    setState(() => _saving = true);
    final pos = await currentPosition();
    final prev = st.balance(widget.shopId);
    final no = st.nextNo('receipt');
    final data = ReceiptData(kind: 'rcpt.receipt', docNo: no, shop: st.shop(widget.shopId)!, prevBalance: prev, received: paid, newBalance: prev - paid, note: _method == 'cash' ? null : s.t('method.$_method'));
    await st.add('receipt', {'receiptNo': no, 'shopId': widget.shopId, 'amount': paid / 100, 'method': _method, 'reference': _ref.text.trim().isEmpty ? null : _ref.text.trim()},
        {'shopId': widget.shopId, 'title': '${s.t('rec.title')} $no', 'cash': _method == 'cash' ? paid : 0, 'amount': paid, 'balanceDelta': -paid, 'receipt': receiptToJson(data)});
    await st.add('visit', {'shopId': widget.shopId, 'outcome': 'recovery', 'lat': pos?.lat, 'lng': pos?.lng}, {'shopId': widget.shopId});
    if (!mounted) return;
    Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => ChangeNotifierProvider.value(value: st, child: ReceiptScreen(data: data))));
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final st = context.watch<SalesmanStore>();
    return Scaffold(
      appBar: AppBar(title: Text(s.t('rec.title'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        ListTile(title: Text(s.t('bill.prevBalance')), trailing: Ltr(_m(st.balance(widget.shopId)), style: Theme.of(context).textTheme.titleLarge)),
        TextField(controller: _amount, autofocus: true, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: deco(s.t('rec.amount'))),
        gap(),
        MethodPicker(value: _method, onChanged: (v) => setState(() => _method = v)),
        if (_method != 'cash') ...[gap(), TextField(controller: _ref, decoration: deco(s.t('payment.reference')))],
      ]),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: FilledButton.icon(style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)), onPressed: _saving ? null : () => _save(st), icon: const Icon(Icons.save), label: Text(s.t('bill.save'))),
        ),
      ),
    );
  }
}

// ============================================================ Return
class ReturnScreen extends StatefulWidget {
  const ReturnScreen({super.key, required this.shopId});
  final String shopId;
  @override
  State<ReturnScreen> createState() => _ReturnScreenState();
}

class _ReturnScreenState extends State<ReturnScreen> {
  final List<({String productId, int qty, String reason})> _lines = [];
  String _settlement = 'credit';
  bool _saving = false;

  Future<void> _add(SalesmanStore st) async {
    final s = S.of(context.session.language);
    final lang = context.session.language;
    String? pid;
    String reason = 'expired';
    final qty = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (d) => StatefulBuilder(
        builder: (d, set) => AlertDialog(
          title: Text(s.t('ret.title')),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            DropdownButtonFormField<String>(
              isExpanded: true,
              decoration: deco(s.t('qty.product')),
              items: [for (final p in st.products) DropdownMenuItem(value: p['id'] as String, child: Text(productName(p, lang), overflow: TextOverflow.ellipsis))],
              onChanged: (v) => set(() => pid = v),
            ),
            gap(),
            TextField(controller: qty, keyboardType: TextInputType.number, decoration: deco(pid == null ? s.t('qty.inner') : s.t('unit.${st.product(pid!)!['innerUnit']}'))),
            gap(),
            SegmentedButton<String>(
              segments: [ButtonSegment(value: 'expired', label: Text(s.t('reason.expired'))), ButtonSegment(value: 'damaged', label: Text(s.t('reason.damaged')))],
              selected: {reason},
              onSelectionChanged: (v) => set(() => reason = v.first),
            ),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(d), child: Text(s.t('common.cancel'))),
            FilledButton(onPressed: () => Navigator.pop(d, pid != null && (int.tryParse(qty.text) ?? 0) > 0), child: Text(s.t('common.add'))),
          ],
        ),
      ),
    );
    if (ok == true) setState(() => _lines.add((productId: pid!, qty: int.parse(qty.text), reason: reason)));
  }

  int _amount(SalesmanStore st) => _settlement == 'replace' ? 0 : _lines.fold(0, (a, l) => a + (st.prices[l.productId]?.priceInner ?? 0) * l.qty);

  Future<void> _save(SalesmanStore st) async {
    final s = S.of(context.session.language);
    final lang = context.session.language;
    setState(() => _saving = true);
    final pos = await currentPosition();
    final amount = _amount(st);
    final prev = st.balance(widget.shopId);
    final no = st.nextNo('return');
    final data = ReceiptData(
      kind: 'rcpt.return',
      docNo: no,
      shop: st.shop(widget.shopId)!,
      lines: [for (final l in _lines) ('${productName(st.product(l.productId)!, lang)} (${s.t('reason.${l.reason}')})', qtyText(st.product(l.productId)!, l.qty, lang), _settlement == 'credit' ? (st.prices[l.productId]?.priceInner ?? 0) * l.qty : 0)],
      prevBalance: prev,
      newBalance: prev - amount,
      note: s.t(_settlement == 'credit' ? 'ret.credit' : 'ret.replace'),
    );
    final stockOut = <String, int>{};
    if (_settlement == 'replace') {
      for (final l in _lines) {
        stockOut[l.productId] = (stockOut[l.productId] ?? 0) + l.qty;
      }
    }
    await st.add('return', {'returnNo': no, 'shopId': widget.shopId, 'settlement': _settlement, 'lines': [for (final l in _lines) {'productId': l.productId, 'qtyInner': l.qty, 'reason': l.reason}]},
        {'shopId': widget.shopId, 'title': '${s.t('act.return')} $no', 'amount': amount, 'balanceDelta': -amount, 'stockOut': stockOut, 'returned': {for (final l in _lines) l.productId: l.qty}, 'receipt': receiptToJson(data)});
    await st.add('visit', {'shopId': widget.shopId, 'outcome': 'return', 'lat': pos?.lat, 'lng': pos?.lng}, {'shopId': widget.shopId});
    if (!mounted) return;
    Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => ChangeNotifierProvider.value(value: st, child: ReceiptScreen(data: data))));
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final st = context.watch<SalesmanStore>();
    return Scaffold(
      appBar: AppBar(title: Text(s.t('ret.title'))),
      body: ListView(padding: const EdgeInsets.all(12), children: [
        for (final l in _lines)
          ListTile(
            title: Text(productName(st.product(l.productId)!, lang)),
            subtitle: Text('${qtyText(st.product(l.productId)!, l.qty, lang)} · ${s.t('reason.${l.reason}')}'),
            trailing: IconButton(icon: const Icon(Icons.close), onPressed: () => setState(() => _lines.remove(l))),
          ),
        OutlinedButton.icon(onPressed: () => _add(st), icon: const Icon(Icons.add), label: Text(s.t('bill.addProduct'))),
        gap(),
        RadioGroup<String>(
          groupValue: _settlement,
          onChanged: (v) => setState(() => _settlement = v ?? 'credit'),
          child: Column(children: [
            RadioListTile(value: 'credit', title: Text(s.t('ret.credit'))),
            RadioListTile(value: 'replace', title: Text(s.t('ret.replace'))),
          ]),
        ),
        if (_settlement == 'credit') ListTile(title: Text(s.t('money.amount')), trailing: Ltr(_m(_amount(st)), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16))),
      ]),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: FilledButton.icon(style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)), onPressed: _saving || _lines.isEmpty ? null : () => _save(st), icon: const Icon(Icons.save), label: Text(s.t('bill.save'))),
        ),
      ),
    );
  }
}

// ============================================================ New shop
class NewShopScreen extends StatefulWidget {
  const NewShopScreen({super.key});
  @override
  State<NewShopScreen> createState() => _NewShopScreenState();
}

class _NewShopScreenState extends State<NewShopScreen> {
  final _name = TextEditingController(), _nameUr = TextEditingController(), _owner = TextEditingController(), _phone = TextEditingController(), _address = TextEditingController();
  String? _route;
  bool _saving = false;

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final st = context.watch<SalesmanStore>();
    _route ??= st.todayRouteIds.firstOrNull;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('sm.newShop'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        TextField(controller: _name, decoration: deco(s.t('shop.name'))),
        gap(),
        TextField(controller: _nameUr, decoration: deco(s.t('shop.nameUr'))),
        gap(),
        TextField(controller: _owner, decoration: deco(s.t('shop.owner'))),
        gap(),
        TextField(controller: _phone, keyboardType: TextInputType.phone, decoration: deco(s.t('common.phone'))),
        gap(),
        TextField(controller: _address, decoration: deco(s.t('common.address'))),
        gap(),
        DropdownButtonFormField<String>(
          initialValue: _route,
          decoration: deco(s.t('shop.route')),
          items: [for (final r in st.routes.where((r) => r['mine'] == true)) DropdownMenuItem(value: r['id'] as String, child: Text('${r['code']} · ${nameOf(r, lang)}'))],
          onChanged: (v) => setState(() => _route = v),
        ),
      ]),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: FilledButton.icon(
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
            onPressed: _saving
                ? null
                : () async {
                    if (_name.text.trim().isEmpty) return context.toast(s.t('common.required'), error: true);
                    setState(() => _saving = true);
                    final pos = await currentPosition();
                    final id = st.newId();
                    final payload = {
                      'shopName': _name.text.trim(), 'shopNameUr': _nameUr.text.trim().isEmpty ? null : _nameUr.text.trim(), 'ownerName': _owner.text.trim(),
                      'phone': _phone.text.trim(), 'whatsapp': _phone.text.trim(), 'address': _address.text.trim(), 'routeId': _route, 'lat': pos?.lat, 'lng': pos?.lng,
                    };
                    await st.add('shop', payload, {'shop': {...payload, 'id': id, 'status': 'pending', 'balance': 0, 'creditMode': 'off', 'creditLimit': 0, 'visitOrder': 9999}}, id: id);
                    if (!context.mounted) return;
                    context.toast(s.t('sm.shopSaved'));
                    Navigator.pop(context);
                  },
            icon: const Icon(Icons.save),
            label: Text(s.t('common.save')),
          ),
        ),
      ),
    );
  }
}

// ============================================================ My day
class DayTab extends StatelessWidget {
  const DayTab({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final st = context.watch<SalesmanStore>();
    if (st.snap == null) return const SyncBar();
    final today = st.snap!['date'] as String;
    final recs = st.records.where((r) => (r['at'] as String).startsWith(today) || r['synced'] != true).toList();
    final sales = st.todayTotal('vanSales', (r) => r['type'] == 'bill' && r['kind'] == 'van_sale', 'amount');
    final bookings = st.todayTotal('bookings', (r) => r['type'] == 'bill' && r['kind'] == 'booking', 'amount');
    final cash = st.todayTotal('cash', (r) => r['type'] == 'receipt', 'cash');
    final stock = st.products.where((p) => st.vehicleQty(p['id']) != 0).toList();
    Widget stat(String k, int v) => Expanded(
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(10),
              child: Column(children: [Text(s.t(k), style: const TextStyle(fontSize: 12)), gap(4), Ltr(_m(v), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16))]),
            ),
          ),
        );
    return RefreshIndicator(
      onRefresh: () => st.sync(),
      child: ListView(children: [
        const SyncBar(),
        Padding(
          padding: const EdgeInsets.all(8),
          child: Row(children: [stat('sm.sales', sales), stat('sm.bookings', bookings), stat('sm.collected', cash)]),
        ),
        const MyTargetCard(),
        ListTile(title: Text(s.t('sm.vehicleStock'), style: Theme.of(context).textTheme.titleSmall)),
        for (final p in stock) ListTile(dense: true, title: Text(productName(p, lang)), trailing: Ltr(qtyText(p, st.vehicleQty(p['id']), lang))),
        if (stock.isEmpty) Padding(padding: const EdgeInsets.all(16), child: Text(s.t('common.noData'))),
        ListTile(title: Text('${s.t('sm.history')} (${recs.where((r) => r['title'] != null).length})', style: Theme.of(context).textTheme.titleSmall)),
        for (final r in recs.reversed.where((r) => r['title'] != null)) HistoryTile(record: r),
        gap(40),
      ]),
    );
  }
}

class SalesmanMore extends StatelessWidget {
  const SalesmanMore({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final session = context.watch<SessionController>();
    final st = context.watch<SalesmanStore>();
    final p = session.profile!;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('sm.more'))),
      body: ListView(children: [
        ListTile(
          leading: const CircleAvatar(child: Icon(Icons.person)),
          title: Text(p.displayName(session.language)),
          subtitle: Text([p.roleName(session.language), if (st.snap != null) nameOf(st.snap!['distributor'], session.language, en: 'name', ur: 'nameUr')].join(' · ')),
        ),
        const Divider(),
        ListTile(leading: const Icon(Icons.print), title: Text(s.t('sm.printer')), subtitle: Text('${st.printer['name'] ?? '-'}'), onTap: () => openSm(context, const PrinterScreen())),
        ListTile(leading: const Icon(Icons.sync), title: Text(s.t('sm.sync')), onTap: () => st.sync()),
        ListTile(leading: const Icon(Icons.mail_outline), title: Text(s.t('more.inbox')), onTap: () => openSm(context, const InboxScreen())),
        ListTile(leading: const Icon(Icons.support_agent), title: Text(s.t('more.help')), onTap: () => openSm(context, const HelpScreen())),
        ListTile(
          leading: const Icon(Icons.translate),
          title: Text(s.t('more.language')),
          trailing: Text(s.t('lang.toggle')),
          onTap: () => session.setLanguage(session.isUrdu ? 'en' : 'ur'),
        ),
        ListTile(
          leading: const Icon(Icons.lock_outline),
          title: Text(s.t('password.change')),
          onTap: () => openSm(context, const ChangePasswordScreen(voluntary: true)),
        ),
        ListTile(
          leading: const Icon(Icons.logout),
          title: Text(s.t('logout')),
          // Unsent records stay on the phone (encrypted) for the next sign-in of the same salesman.
          onTap: () async {
            if (st.pending + st.failed > 0) await st.sync();
            await session.logout();
          },
        ),
      ]),
    );
  }
}

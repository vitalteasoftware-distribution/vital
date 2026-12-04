import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/rendering.dart';
import 'package:material_ui/material_ui.dart';
import 'package:print_bluetooth_thermal/print_bluetooth_thermal.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:vital_core/vital_core.dart';

import '../ui.dart';
import 'escpos.dart';
import 'store.dart';

/// What goes on a receipt (SRS 8.7). Amounts in paisa. Zero discount lines are never printed.
class ReceiptData {
  ReceiptData({
    required this.kind,
    required this.docNo,
    required this.shop,
    this.lines = const [],
    this.deductions = const [],
    this.netToday,
    this.prevBalance,
    this.received,
    this.newBalance,
    this.note,
    DateTime? at,
  }) : at = at ?? DateTime.now();
  final String kind; // rcpt.bill | rcpt.booking | rcpt.delivery | rcpt.receipt | rcpt.return
  final String docNo;
  final Map<String, dynamic> shop;
  final List<(String name, String qty, int amount)> lines;
  final List<(String label, int amount)> deductions;
  final int? netToday, prevBalance, received, newBalance;
  final String? note;
  final DateTime at;
}

Map<String, dynamic> receiptToJson(ReceiptData d) => {
      'kind': d.kind, 'docNo': d.docNo, 'shopId': d.shop['id'], 'at': d.at.toIso8601String(), 'note': d.note,
      'lines': [for (final l in d.lines) [l.$1, l.$2, l.$3]],
      'deductions': [for (final x in d.deductions) [x.$1, x.$2]],
      'netToday': d.netToday, 'prevBalance': d.prevBalance, 'received': d.received, 'newBalance': d.newBalance,
    };

ReceiptData receiptFromJson(Map j, SalesmanStore st) => ReceiptData(
      kind: j['kind'], docNo: j['docNo'], shop: st.shop(j['shopId']) ?? {'id': j['shopId'], 'shopName': ''}, note: j['note'], at: DateTime.parse(j['at']),
      lines: [for (final l in (j['lines'] as List)) (l[0] as String, l[1] as String, (l[2] as num).toInt())],
      deductions: [for (final x in (j['deductions'] as List)) (x[0] as String, (x[1] as num).toInt())],
      netToday: (j['netToday'] as num?)?.toInt(), prevBalance: (j['prevBalance'] as num?)?.toInt(),
      received: (j['received'] as num?)?.toInt(), newBalance: (j['newBalance'] as num?)?.toInt(),
    );

const kReceiptWidth = 288.0; // logical px; printed at 384 or 576 dots

String _m(int paisa) => Fmt.money(paisa / 100, symbol: false);

class ReceiptView extends StatelessWidget {
  const ReceiptView({super.key, required this.data, required this.lang});
  final ReceiptData data;
  final String lang;

  @override
  Widget build(BuildContext context) {
    final store = context.read<SalesmanStore>();
    final s = S.of(lang);
    final snap = store.snap!;
    final company = (snap['company'] as Map?) ?? {};
    final dist = snap['distributor'] as Map;
    final urdu = lang == 'ur';
    final style = TextStyle(color: Colors.black, fontSize: urdu ? 11 : 11.5, fontFamily: urdu ? 'NotoNastaliqUrdu' : null, height: urdu ? 1.7 : 1.3);
    final bold = style.copyWith(fontWeight: FontWeight.bold);
    Widget row(String a, String b, {TextStyle? st}) => Row(children: [
          Expanded(child: Text(a, style: st ?? style)),
          Directionality(textDirection: TextDirection.ltr, child: Text(b, style: st ?? style)),
        ]);
    final d = data;
    final t = d.at;
    return Directionality(
      textDirection: urdu ? TextDirection.rtl : TextDirection.ltr,
      child: Container(
        width: kReceiptWidth,
        color: Colors.white,
        padding: const EdgeInsets.fromLTRB(6, 8, 6, 12),
        child: DefaultTextStyle(
          style: style,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text((urdu ? company['nameUr'] : company['nameEn']) ?? 'Vital Tea', textAlign: TextAlign.center, style: bold.copyWith(fontSize: 15)),
            Text(nameOf(dist, lang, en: 'name', ur: 'nameUr'), textAlign: TextAlign.center, style: bold),
            if ((dist['phone'] ?? '').toString().isNotEmpty) Directionality(textDirection: TextDirection.ltr, child: Text('${dist['phone']}', textAlign: TextAlign.center)),
            const Divider(color: Colors.black, height: 10),
            row('${s.t(d.kind)}:', d.docNo, st: bold),
            Directionality(
              textDirection: TextDirection.ltr,
              child: Text('${Fmt.date(t.toIso8601String())} ${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}', textAlign: TextAlign.center),
            ),
            Text('${s.t('rcpt.shop')}: ${nameOf(d.shop, lang, en: 'shopName', ur: 'shopNameUr')}', style: bold),
            const Divider(color: Colors.black, height: 10),
            for (final l in d.lines) ...[
              Text(l.$1),
              row('   ${l.$2}', l.$3 == 0 ? s.t('common.free') : _m(l.$3)),
            ],
            if (d.lines.isNotEmpty) const Divider(color: Colors.black, height: 8),
            for (final x in d.deductions.where((x) => x.$2 != 0)) row(x.$1, '-${_m(x.$2)}'),
            if (d.netToday != null) row(s.t('bill.netToday'), _m(d.netToday!), st: bold),
            if (d.prevBalance != null) row(s.t('bill.prevBalance'), _m(d.prevBalance!)),
            if (d.received != null && d.received! > 0) row(s.t('bill.received'), _m(d.received!)),
            if (d.newBalance != null) row(s.t('bill.newBalance'), _m(d.newBalance!), st: bold.copyWith(fontSize: 13)),
            if (d.note != null) Text(d.note!),
            const Divider(color: Colors.black, height: 10),
            Text('${s.t('rcpt.salesman')}: ${nameOf(snap['salesman'], lang, en: 'name', ur: 'nameUr')}'),
            if (((urdu ? company['receiptFooterUr'] : company['receiptFooterEn']) ?? '').toString().isNotEmpty)
              Text((urdu ? company['receiptFooterUr'] : company['receiptFooterEn']), textAlign: TextAlign.center),
          ]),
        ),
      ),
    );
  }
}

/// Plain-text receipt for WhatsApp.
String receiptText(ReceiptData d, String lang, Map snap) {
  final s = S.of(lang);
  final b = StringBuffer()
    ..writeln('*${nameOf(snap['distributor'], lang, en: 'name', ur: 'nameUr')}*')
    ..writeln('${s.t(d.kind)}: ${d.docNo} · ${Fmt.date(d.at.toIso8601String())}')
    ..writeln(nameOf(d.shop, lang, en: 'shopName', ur: 'shopNameUr'));
  for (final l in d.lines) {
    b.writeln('${l.$1} — ${l.$2} — ${l.$3 == 0 ? s.t('common.free') : _m(l.$3)}');
  }
  for (final x in d.deductions.where((x) => x.$2 != 0)) {
    b.writeln('${x.$1}: -${_m(x.$2)}');
  }
  if (d.netToday != null) b.writeln('${s.t('bill.netToday')}: ${_m(d.netToday!)}');
  if (d.prevBalance != null) b.writeln('${s.t('bill.prevBalance')}: ${_m(d.prevBalance!)}');
  if (d.received != null && d.received! > 0) b.writeln('${s.t('bill.received')}: ${_m(d.received!)}');
  if (d.newBalance != null) b.writeln('*${s.t('bill.newBalance')}: ${_m(d.newBalance!)}*');
  return b.toString();
}

/// Pakistani mobile to international form for wa.me (0300... -> 92300...).
String? waNumber(String? phone) {
  if (phone == null) return null;
  var d = phone.replaceAll(RegExp(r'\D'), '');
  if (d.startsWith('0')) d = '92${d.substring(1)}';
  if (d.startsWith('3') && d.length == 10) d = '92$d';
  return d.length >= 11 ? d : null;
}

/// Shows the receipt with Print / WhatsApp / Share. Prints automatically if the shop wants paper.
class ReceiptScreen extends StatefulWidget {
  const ReceiptScreen({super.key, required this.data, this.reprint = false});
  final ReceiptData data;
  final bool reprint;
  @override
  State<ReceiptScreen> createState() => _ReceiptScreenState();
}

class _ReceiptScreenState extends State<ReceiptScreen> {
  final _key = GlobalKey();
  bool _busy = false;

  Future<ui.Image> _capture(int dots) async {
    final boundary = _key.currentContext!.findRenderObject() as RenderRepaintBoundary;
    return boundary.toImage(pixelRatio: dots / kReceiptWidth);
  }

  Future<void> _print() async {
    final s = S.of(context.session.language);
    if (kIsWeb) return context.toast(s.t('prn.webOnly'), error: true);
    final store = context.read<SalesmanStore>();
    final mac = store.printer['mac'] as String?;
    if (mac == null) return context.toast(s.t('rcpt.noPrinter'), error: true);
    setState(() => _busy = true);
    try {
      final img = await _capture((store.printer['dots'] as int?) ?? Paper.mm58.dots);
      final rgba = (await img.toByteData(format: ui.ImageByteFormat.rawRgba))!.buffer.asUint8List();
      final bytes = rasterToEscPos(rgba, img.width, img.height);
      if (!await PrintBluetoothThermal.connectionStatus) await PrintBluetoothThermal.connect(macPrinterAddress: mac);
      final ok = await PrintBluetoothThermal.writeBytes(bytes);
      if (mounted) context.toast(s.t(ok ? 'rcpt.printed' : 'rcpt.printFailed'), error: !ok);
    } catch (_) {
      if (mounted) context.toast(s.t('rcpt.printFailed'), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _whatsapp() async {
    final s = S.of(context.session.language);
    final n = waNumber(widget.data.shop['whatsapp'] ?? widget.data.shop['phone']);
    if (n == null) return context.toast(s.t('rcpt.noWhatsapp'), error: true);
    final text = receiptText(widget.data, context.session.language, context.read<SalesmanStore>().snap!);
    await launchUrl(Uri.parse('https://wa.me/$n?text=${Uri.encodeComponent(text)}'), mode: LaunchMode.externalApplication);
  }

  Future<void> _share() async {
    final img = await _capture(576);
    final png = (await img.toByteData(format: ui.ImageByteFormat.png))!.buffer.asUint8List();
    await SharePlus.instance.share(ShareParams(files: [XFile.fromData(png, mimeType: 'image/png', name: '${widget.data.docNo}.png')], text: widget.data.docNo));
  }

  @override
  void initState() {
    super.initState();
    final pref = widget.data.shop['receiptPref'] ?? 'both';
    if (pref != 'whatsapp' && !kIsWeb && !widget.reprint) WidgetsBinding.instance.addPostFrameCallback((_) => _print());
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    return Scaffold(
      appBar: AppBar(title: Ltr(widget.data.docNo)),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Center(
          child: Material(
            elevation: 2,
            child: RepaintBoundary(key: _key, child: ReceiptView(data: widget.data, lang: context.lang)),
          ),
        ),
      ]),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(children: [
            Expanded(child: FilledButton.icon(onPressed: _busy ? null : _print, icon: const Icon(Icons.print), label: Text(s.t('rcpt.print')))),
            const SizedBox(width: 8),
            Expanded(child: OutlinedButton.icon(onPressed: _whatsapp, icon: const Icon(Icons.chat), label: Text(s.t('rcpt.whatsapp')))),
            IconButton(tooltip: s.t('rcpt.share'), onPressed: _share, icon: const Icon(Icons.share)),
            IconButton(tooltip: s.t('rcpt.done'), onPressed: () => Navigator.popUntil(context, (r) => r.isFirst), icon: const Icon(Icons.check_circle, color: Colors.green)),
          ]),
        ),
      ),
    );
  }
}

/// Choose the paired Bluetooth printer and paper width; test print.
class PrinterScreen extends StatefulWidget {
  const PrinterScreen({super.key});
  @override
  State<PrinterScreen> createState() => _PrinterScreenState();
}

class _PrinterScreenState extends State<PrinterScreen> {
  List<BluetoothInfo> _paired = [];
  bool _loading = !kIsWeb;

  @override
  void initState() {
    super.initState();
    if (!kIsWeb) {
      PrintBluetoothThermal.pairedBluetooths.then((p) {
        if (mounted) setState(() => (_paired = p, _loading = false));
      }).catchError((_) {
        if (mounted) setState(() => _loading = false);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final store = context.watch<SalesmanStore>();
    final dots = (store.printer['dots'] as int?) ?? Paper.mm58.dots;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('sm.printer'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        if (kIsWeb) Text(s.t('prn.webOnly')),
        Text(s.t('prn.paper'), style: Theme.of(context).textTheme.titleSmall),
        SegmentedButton<int>(
          segments: [for (final p in [Paper.mm58, Paper.mm80]) ButtonSegment(value: p.dots, label: Text(p.label))],
          selected: {dots},
          onSelectionChanged: (v) => store.setPrinter({...store.printer, 'dots': v.first}),
        ),
        gap(16),
        Text(s.t('prn.paired'), style: Theme.of(context).textTheme.titleSmall),
        if (_loading) const LinearProgressIndicator(),
        if (!_loading && _paired.isEmpty && !kIsWeb) Text(s.t('prn.none')),
        for (final p in _paired)
          ListTile(
            leading: const Icon(Icons.print),
            title: Text(p.name),
            subtitle: Ltr(p.macAdress),
            trailing: store.printer['mac'] == p.macAdress ? Pill(s.t('prn.selected'), Colors.green) : null,
            onTap: () => store.setPrinter({...store.printer, 'mac': p.macAdress, 'name': p.name}),
          ),
      ]),
    );
  }
}

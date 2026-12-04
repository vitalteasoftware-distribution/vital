import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:file_selector/file_selector.dart';
import 'package:flutter/rendering.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import 'package:vital_core/vital_core.dart';

import 'common.dart';

/// A4 in PDF points. Pages are laid out at this size and captured at 3x for print quality.
const kA4 = Size(595, 842);

/// Builds the pages of a document in a language. Each page is drawn by Flutter itself, so Urdu
/// Nastaliq is shaped correctly; the pages are then captured as images into a PDF.
typedef PageBuilder = List<Widget> Function(S s, String lang);

Future<void> showPrintPreview(BuildContext context, {required String title, required String fileName, required PageBuilder pages}) {
  return showDialog(context: context, builder: (_) => _PrintPreview(title: title, fileName: fileName, pages: pages));
}

class _PrintPreview extends StatefulWidget {
  const _PrintPreview({required this.title, required this.fileName, required this.pages});
  final String title;
  final String fileName;
  final PageBuilder pages;
  @override
  State<_PrintPreview> createState() => _PrintPreviewState();
}

class _PrintPreviewState extends State<_PrintPreview> {
  late String _lang = context.session.language;
  final _keys = <GlobalKey>[];
  bool _busy = false;

  Future<List<int>> _pdf() async {
    final doc = pw.Document(title: widget.title, creator: 'Vital Tea Office');
    for (final k in _keys) {
      final boundary = k.currentContext!.findRenderObject() as RenderRepaintBoundary;
      final image = await boundary.toImage(pixelRatio: 3);
      final png = (await image.toByteData(format: ui.ImageByteFormat.png))!.buffer.asUint8List();
      doc.addPage(pw.Page(pageFormat: PdfPageFormat.a4, margin: pw.EdgeInsets.zero, build: (_) => pw.Image(pw.MemoryImage(png), fit: pw.BoxFit.fill)));
    }
    return doc.save();
  }

  Future<void> _run(Future<void> Function(List<int> bytes) action) async {
    setState(() => _busy = true);
    try {
      await action(await _pdf());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final ps = S.of(_lang);
    final pages = widget.pages(ps, _lang);
    while (_keys.length < pages.length) {
      _keys.add(GlobalKey());
    }
    _keys.length = pages.length;
    final urdu = _lang == 'ur';
    final pageTheme = ThemeData(
      useMaterial3: true,
      brightness: Brightness.light,
      fontFamily: urdu ? 'NotoNastaliqUrdu' : null,
    );
    return Dialog(
      insetPadding: const EdgeInsets.all(24),
      child: SizedBox(
        width: kA4.width + 80,
        child: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Row(children: [
              Expanded(child: Text(widget.title, style: Theme.of(context).textTheme.titleMedium)),
              SegmentedButton<String>(
                segments: const [ButtonSegment(value: 'en', label: Text('English')), ButtonSegment(value: 'ur', label: Text('اردو'))],
                selected: {_lang},
                onSelectionChanged: (v) => setState(() => _lang = v.first),
              ),
              const SizedBox(width: 12),
              OutlinedButton.icon(
                onPressed: _busy
                    ? null
                    : () => _run((bytes) async {
                          final loc = await getSaveLocation(suggestedName: '${widget.fileName}.pdf', acceptedTypeGroups: const [
                            XTypeGroup(label: 'PDF', extensions: ['pdf']),
                          ]);
                          if (loc != null) await XFile.fromData(Uint8List.fromList(bytes), name: '${widget.fileName}.pdf').saveTo(loc.path);
                        }),
                icon: const Icon(Icons.picture_as_pdf_outlined),
                label: Text(s.t('common.savePdf')),
              ),
              const SizedBox(width: 8),
              FilledButton.icon(
                onPressed: _busy ? null : () => _run((bytes) => Printing.layoutPdf(name: widget.fileName, onLayout: (_) async => Uint8List.fromList(bytes))),
                icon: const Icon(Icons.print),
                label: Text(s.t('common.print')),
              ),
              IconButton(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.close)),
            ]),
          ),
          const Divider(height: 1),
          Expanded(
            child: Container(
              color: Colors.grey.shade300,
              child: ListView(padding: const EdgeInsets.all(24), children: [
                for (final (i, p) in pages.indexed)
                  Center(
                    child: Padding(
                      padding: const EdgeInsets.only(bottom: 24),
                      child: RepaintBoundary(
                        key: _keys[i],
                        child: Theme(
                          data: pageTheme,
                          child: Directionality(
                            textDirection: urdu ? TextDirection.rtl : TextDirection.ltr,
                            child: DefaultTextStyle(
                              style: TextStyle(fontSize: urdu ? 8.5 : 9, color: Colors.black, fontFamily: urdu ? 'NotoNastaliqUrdu' : null, height: urdu ? 1.6 : 1.3),
                              child: Container(width: kA4.width, height: kA4.height, color: Colors.white, padding: const EdgeInsets.all(32), child: p),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
              ]),
            ),
          ),
        ]),
      ),
    );
  }
}

/// Splits rows into pages.
List<List<T>> paginate<T>(List<T> rows, int perPage) {
  if (rows.isEmpty) return [[]];
  return [for (var i = 0; i < rows.length; i += perPage) rows.sublist(i, i + perPage > rows.length ? rows.length : i + perPage)];
}

/// Small building blocks for printed documents.
class Doc {
  static Widget header(String company, String docTitle, List<(String, String)> facts) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Text(company, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Color(0xFF1F6B3A)))),
          Text(docTitle, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.bold)),
        ]),
        const SizedBox(height: 8),
        Wrap(spacing: 24, runSpacing: 4, children: [
          for (final f in facts)
            Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
              Text(f.$1, style: const TextStyle(fontSize: 7, color: Colors.black54)),
              Directionality(textDirection: TextDirection.ltr, child: Text(f.$2, style: const TextStyle(fontWeight: FontWeight.w600))),
            ]),
        ]),
        const SizedBox(height: 8),
        const Divider(color: Colors.black54, height: 1),
        const SizedBox(height: 6),
      ]);

  static Widget block(String title, List<String> lines) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(title, style: const TextStyle(fontSize: 7, color: Colors.black54)),
        for (final l in lines.where((x) => x.isNotEmpty)) Text(l, style: const TextStyle(fontWeight: FontWeight.w600)),
      ]);

  /// Table with fixed column flex; numeric columns are kept left-to-right and aligned to the end.
  static Widget table(List<(String, int, bool)> cols, List<List<String>> rows, {List<String>? footer}) {
    Widget cell(String t, bool num, {bool bold = false}) => Padding(
          padding: const EdgeInsets.symmetric(horizontal: 3, vertical: 2.5),
          child: num
              ? Directionality(textDirection: TextDirection.ltr, child: Text(t, textAlign: TextAlign.right, style: TextStyle(fontWeight: bold ? FontWeight.bold : null)))
              : Text(t, style: TextStyle(fontWeight: bold ? FontWeight.bold : null)),
        );
    Widget row(List<String> values, {bool head = false, bool bold = false}) => Container(
          decoration: BoxDecoration(
            color: head ? const Color(0xFFE8F0EA) : null,
            border: const Border(bottom: BorderSide(color: Colors.black26, width: 0.5)),
          ),
          child: Row(children: [
            for (final (i, c) in cols.indexed) Expanded(flex: c.$2, child: cell(values[i], c.$3 && !head, bold: head || bold)),
          ]),
        );
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      row([for (final c in cols) c.$1], head: true),
      for (final r in rows) row(r),
      if (footer != null) row(footer, bold: true),
    ]);
  }

  static Widget totals(List<(String, String)> items) => Align(
        alignment: AlignmentDirectional.centerEnd,
        child: SizedBox(
          width: 220,
          child: Column(children: [
            for (final (i, t) in items.indexed)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 1.5),
                child: Row(children: [
                  Expanded(child: Text(t.$1, style: TextStyle(fontWeight: i == items.length - 1 ? FontWeight.bold : null))),
                  Directionality(textDirection: TextDirection.ltr, child: Text(t.$2, style: TextStyle(fontWeight: i == items.length - 1 ? FontWeight.bold : null))),
                ]),
              ),
          ]),
        ),
      );

  static Widget footer(String text, int page, int pages) => Column(children: [
        const Divider(color: Colors.black26, height: 1),
        const SizedBox(height: 4),
        Row(children: [
          Expanded(child: Text(text, style: const TextStyle(fontSize: 7, color: Colors.black54))),
          Directionality(textDirection: TextDirection.ltr, child: Text('$page / $pages', style: const TextStyle(fontSize: 7, color: Colors.black54))),
        ]),
      ]);
}

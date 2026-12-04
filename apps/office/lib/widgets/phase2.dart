import 'dart:typed_data';

import 'package:file_selector/file_selector.dart';
import 'package:material_ui/material_ui.dart';
import 'package:vital_core/vital_core.dart';

import 'common.dart';

/// Coloured chip for any document status.
Widget statusChip(S s, String? status) {
  final color = switch (status) {
    'draft' => Colors.grey,
    'submitted' || 'received' => Colors.blue,
    'ready' || 'verified' || 'deposited' => Colors.indigo,
    'part_dispatched' || 'in_transit' || 'dispatched' || 'part_approved' => Colors.orange,
    'cleared' || 'credited' || 'approved' => Colors.green,
    'received_short' || 'bounced' || 'rejected' => Colors.red,
    'cancelled' => Colors.grey,
    _ => Colors.blueGrey,
  };
  // 'received' means different things for transfers/claims vs cheques; both read well as "Received".
  return StatusChip(s.t('status.$status'), color: color);
}

/// "12 ctn + 6 pcs" style text from an {outer, inner} map or inner quantity.
String qtyText(S s, Map? split, {String? outerUnit, String? innerUnit}) {
  if (split == null) return '';
  final o = split['outer'] ?? 0;
  final i = split['inner'] ?? 0;
  final ou = outerUnit != null ? s.t('unit.$outerUnit') : '';
  final iu = innerUnit != null ? s.t('unit.$innerUnit') : '';
  if (i == 0) return '$o $ou'.trim();
  if (o == 0) return '$i $iu'.trim();
  return '$o $ou + $i $iu';
}

String productLabel(Map m, String lang) {
  final ur = m['productNameUr'];
  return '${m['productCode'] ?? ''} · ${lang == 'ur' && ur is String && ur.isNotEmpty ? ur : m['productName'] ?? ''}';
}

/// Picks a photo or PDF and uploads it; returns the stored file id.
Future<String?> pickAndUpload(BuildContext context) async {
  final f = await openFile(acceptedTypeGroups: const [
    XTypeGroup(label: 'Photo / PDF', extensions: ['jpg', 'jpeg', 'png', 'pdf']),
  ]);
  if (f == null || !context.mounted) return null;
  final bytes = await f.readAsBytes();
  if (!context.mounted) return null;
  final r = await context.guard(() => context.api.upload('/files', f.name, bytes, {}));
  return r?['id'] as String?;
}

/// Shows an uploaded proof (image inline; PDF offered for saving).
Future<void> showProof(BuildContext context, String fileId) async {
  final s = context.sRead;
  final Uint8List? bytes = await context.guard(() => context.api.getBytes('/files/$fileId'));
  if (bytes == null || !context.mounted) return;
  final isPdf = bytes.length > 4 && String.fromCharCodes(bytes.sublist(0, 4)) == '%PDF';
  await showDialog(
    context: context,
    builder: (c) => AlertDialog(
      content: SizedBox(
        width: 720,
        height: 560,
        child: isPdf ? const Center(child: Icon(Icons.picture_as_pdf, size: 96)) : InteractiveViewer(child: Image.memory(bytes)),
      ),
      actions: [
        if (isPdf)
          TextButton(
            onPressed: () async {
              final loc = await getSaveLocation(suggestedName: 'proof.pdf');
              if (loc != null) await XFile.fromData(bytes, name: 'proof.pdf').saveTo(loc.path);
            },
            child: Text(s.t('common.savePdf')),
          ),
        FilledButton(onPressed: () => Navigator.pop(c), child: Text(s.t('common.close'))),
      ],
    ),
  );
}

/// Asks for a required reason; returns null if cancelled.
Future<String?> askReason(BuildContext context, String title) async {
  final s = context.sRead;
  final c = TextEditingController();
  final key = GlobalKey<FormState>();
  return showDialog<String>(
    context: context,
    builder: (d) => AlertDialog(
      title: Text(title),
      content: SizedBox(
        width: 420,
        child: Form(
          key: key,
          child: TextFormField(
            controller: c,
            autofocus: true,
            maxLines: 2,
            decoration: InputDecoration(labelText: s.t('common.reason'), border: const OutlineInputBorder()),
            validator: (v) => (v ?? '').trim().isEmpty ? s.t('common.required') : null,
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(d), child: Text(s.t('common.cancel'))),
        FilledButton(onPressed: () => key.currentState!.validate() ? Navigator.pop(d, c.text.trim()) : null, child: Text(s.t('common.confirm'))),
      ],
    ),
  );
}

/// Label/value pair used on detail pages.
Widget kv(BuildContext context, String k, String v, {bool ltr = false, bool bold = false}) => Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(k, style: Theme.of(context).textTheme.labelSmall),
        ltr ? Ltr(v, style: bold ? const TextStyle(fontWeight: FontWeight.bold) : null) : Text(v, style: bold ? const TextStyle(fontWeight: FontWeight.bold) : null),
      ],
    );

/// Simple read-only table for detail pages.
Widget simpleTable(List<String> headers, List<List<Widget>> rows, {Set<int> numeric = const {}}) => SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: DataTable(
        headingTextStyle: const TextStyle(fontWeight: FontWeight.w600),
        columns: [for (final (i, h) in headers.indexed) DataColumn(label: Text(h), numeric: numeric.contains(i))],
        rows: [for (final r in rows) DataRow(cells: [for (final c in r) DataCell(c)])],
      ),
    );

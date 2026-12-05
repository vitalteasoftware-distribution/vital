import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:vital_core/vital_core.dart';

/// Product photos kept on the phone so the product grid works without signal.
/// Downloaded after each sync; files are named by their server file id (ids never change content).
class ProductImages extends ChangeNotifier {
  ProductImages._();
  static final instance = ProductImages._();

  final Map<String, Uint8List> _mem = {};
  Directory? _dir;
  bool _busy = false;

  Future<Directory?> _folder() async {
    if (kIsWeb) return null;
    return _dir ??= await Directory('${(await getApplicationSupportDirectory()).path}/product_images').create(recursive: true);
  }

  Uint8List? get(String? id) => id == null ? null : _mem[id];

  /// Loads what is on disk and downloads the rest. Safe to call often; failures are retried next sync.
  Future<void> ensure(ApiClient api, Iterable<String?> ids) async {
    if (_busy) return;
    _busy = true;
    var changed = false;
    try {
      final dir = await _folder();
      for (final id in ids.whereType<String>().toSet()) {
        if (_mem.containsKey(id)) continue;
        final f = dir == null ? null : File('${dir.path}/$id');
        if (f != null && await f.exists()) {
          _mem[id] = await f.readAsBytes();
          changed = true;
          continue;
        }
        try {
          final bytes = await api.getBytes('/files/$id');
          _mem[id] = bytes;
          changed = true;
          if (f != null) await f.writeAsBytes(bytes, flush: true);
        } catch (_) {
          // No signal or no access: show the name tile for now.
        }
      }
    } finally {
      _busy = false;
      if (changed) notifyListeners();
    }
  }
}

/// "Vital Tea 170 Grm Pack" -> "170 g"; falls back to the pack weight.
String sizeLabel(Map p) {
  final m = RegExp(r'(\d+)\s*(grm|gm|g)\b', caseSensitive: false).firstMatch('${p['nameEn'] ?? p['productName'] ?? ''}');
  if (m != null) return '${int.parse(m.group(1)!)} g';
  final w = (p['innerWeightG'] as num?) ?? 0;
  return w >= 1000 ? '${(w / 1000).toStringAsFixed(w % 1000 == 0 ? 0 : 1)} kg' : '${w.round()} g';
}

/// Product photo, or a coloured tile with the size when there is no photo.
class ProductPhoto extends StatelessWidget {
  const ProductPhoto({super.key, required this.product, this.size = 96, this.showSize = true});
  final Map product;
  final double size;
  final bool showSize;

  static const _colors = [Color(0xFF1F6B3A), Color(0xFFB71C1C), Color(0xFFE65100), Color(0xFF4E342E), Color(0xFF283593), Color(0xFF00695C)];

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: ProductImages.instance,
      builder: (context, _) {
        final bytes = ProductImages.instance.get(product['imageFileId'] as String?);
        final label = sizeLabel(product);
        final Widget body = bytes != null
            ? Image.memory(bytes, fit: BoxFit.contain, gaplessPlayback: true)
            : Container(
                decoration: BoxDecoration(color: _colors['${product['code']}'.hashCode.abs() % _colors.length], borderRadius: BorderRadius.circular(8)),
                alignment: Alignment.center,
                padding: const EdgeInsets.all(4),
                child: FittedBox(
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    const Icon(Icons.emoji_food_beverage, color: Colors.white70),
                    Text(label, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 22)),
                  ]),
                ),
              );
        return SizedBox(
          width: size,
          height: size,
          child: Stack(children: [
            Positioned.fill(child: body),
            // The size is printed on every photo: several sizes share one picture.
            if (showSize && bytes != null)
              PositionedDirectional(
                bottom: 2,
                end: 2,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                  decoration: BoxDecoration(color: const Color(0xFF1F6B3A), borderRadius: BorderRadius.circular(10)),
                  child: Text(label, textDirection: TextDirection.ltr, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 12)),
                ),
              ),
          ]),
        );
      },
    );
  }
}

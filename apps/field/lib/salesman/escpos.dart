/// ESC/POS for Bluetooth thermal printers. The receipt is printed as an image (raster), so Urdu
/// Nastaliq prints exactly as shown on screen on any ESC/POS printer, 58 mm (384 dots) or 80 mm (576).
library;

import 'dart:typed_data';

class Paper {
  const Paper(this.label, this.dots);
  final String label;
  final int dots;
  static const mm58 = Paper('58 mm', 384);
  static const mm80 = Paper('80 mm', 576);
}

/// Converts an RGBA image to ESC/POS: initialise, raster image (GS v 0) in bands, feed, cut.
List<int> rasterToEscPos(Uint8List rgba, int width, int height, {int threshold = 160, bool cut = true, int bandRows = 96}) {
  final out = <int>[0x1B, 0x40]; // ESC @ initialise
  final bytesPerRow = (width + 7) >> 3;
  for (var top = 0; top < height; top += bandRows) {
    final rows = (top + bandRows > height) ? height - top : bandRows;
    out.addAll([0x1D, 0x76, 0x30, 0x00, bytesPerRow & 0xFF, (bytesPerRow >> 8) & 0xFF, rows & 0xFF, (rows >> 8) & 0xFF]);
    for (var y = top; y < top + rows; y++) {
      for (var bx = 0; bx < bytesPerRow; bx++) {
        var byte = 0;
        for (var bit = 0; bit < 8; bit++) {
          final x = bx * 8 + bit;
          if (x >= width) continue;
          final i = (y * width + x) * 4;
          final a = rgba[i + 3];
          final lum = (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
          if (a > 128 && lum < threshold) byte |= 0x80 >> bit;
        }
        out.add(byte);
      }
    }
  }
  out.addAll([0x1B, 0x64, 0x04]); // feed 4 lines
  if (cut) out.addAll([0x1D, 0x56, 0x42, 0x00]); // partial cut (ignored by printers without a cutter)
  return out;
}

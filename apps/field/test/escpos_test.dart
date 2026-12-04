import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:vital_field/salesman/escpos.dart';

void main() {
  test('black and white pixels become raster bits with the right header', () {
    // 10 x 2 image: first pixel of row 0 black, last pixel of row 1 black, rest white.
    final img = Uint8List(10 * 2 * 4)..fillRange(0, 10 * 2 * 4, 255);
    void black(int x, int y) {
      final i = (y * 10 + x) * 4;
      img[i] = img[i + 1] = img[i + 2] = 0;
    }

    black(0, 0);
    black(9, 1);
    final bytes = rasterToEscPos(img, 10, 2, cut: false);
    expect(bytes.sublist(0, 2), [0x1B, 0x40]);
    expect(bytes.sublist(2, 10), [0x1D, 0x76, 0x30, 0x00, 2, 0, 2, 0]); // 2 bytes per row, 2 rows
    expect(bytes.sublist(10, 14), [0x80, 0x00, 0x00, 0x40]);
    expect(bytes.sublist(14), [0x1B, 0x64, 0x04]);
  });

  test('tall images are sent in bands', () {
    final img = Uint8List(8 * 200 * 4)..fillRange(0, 8 * 200 * 4, 255);
    final bytes = rasterToEscPos(img, 8, 200, bandRows: 96);
    final headers = <int>[];
    for (var i = 0; i < bytes.length - 3; i++) {
      if (bytes[i] == 0x1D && bytes[i + 1] == 0x76 && bytes[i + 2] == 0x30) headers.add(bytes[i + 6]);
    }
    expect(headers, [96, 96, 8]);
  });
}

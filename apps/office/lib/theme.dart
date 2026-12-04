import 'package:material_ui/material_ui.dart';

const kBrandGreen = Color(0xFF1F6B3A);

ThemeData buildTheme(bool urdu) {
  final base = ThemeData(
    useMaterial3: true,
    colorScheme: ColorScheme.fromSeed(seedColor: kBrandGreen),
    visualDensity: VisualDensity.compact,
  );
  if (!urdu) return base;
  // Nastaliq is tall: use it with slightly smaller sizes and more line height.
  return base.copyWith(
    textTheme: base.textTheme.apply(fontFamily: 'NotoNastaliqUrdu', fontSizeFactor: 0.92, heightFactor: 1.0),
    primaryTextTheme: base.primaryTextTheme.apply(fontFamily: 'NotoNastaliqUrdu', fontSizeFactor: 0.92),
  );
}

/// Formatting helpers shared by all screens.
class Fmt {
  /// Rs 1,25,000.50 style is common in Pakistan, but staff are used to 125,000.50 — use western grouping.
  static String money(num? v, {bool symbol = true}) {
    if (v == null) return '';
    final neg = v < 0;
    final fixed = v.abs().toStringAsFixed(v % 1 == 0 ? 0 : 2);
    final parts = fixed.split('.');
    final b = StringBuffer();
    final s = parts[0];
    for (var i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 == 0) b.write(',');
      b.write(s[i]);
    }
    final out = parts.length > 1 ? '$b.${parts[1]}' : '$b';
    return '${neg ? '-' : ''}${symbol ? 'Rs ' : ''}$out';
  }

  static String date(String? iso) {
    if (iso == null || iso.isEmpty) return '';
    final d = DateTime.tryParse(iso);
    if (d == null) return iso;
    final l = d.toLocal();
    return '${l.day.toString().padLeft(2, '0')}-${l.month.toString().padLeft(2, '0')}-${l.year}';
  }

  static String dateTime(String? iso) {
    if (iso == null || iso.isEmpty) return '';
    final d = DateTime.tryParse(iso)?.toLocal();
    if (d == null) return iso;
    return '${date(iso)} ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
  }

  /// YYYY-MM-DD for the API.
  static String apiDate(DateTime d) =>
      '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
}

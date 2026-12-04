import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

extension Ctx on BuildContext {
  SessionController get session => read<SessionController>();
  ApiClient get api => read<SessionController>().api;
  S get s => S.of(watch<SessionController>().language);
  String get lang => watch<SessionController>().language;
  String tr(String key, [Map<String, Object?> p = const {}]) => S.of(read<SessionController>().language).t(key, p);
  Cache get cache => read<Cache>();

  void toast(String msg, {bool error = false}) => ScaffoldMessenger.of(this).showSnackBar(
        SnackBar(content: Text(msg), backgroundColor: error ? Theme.of(this).colorScheme.error : null, behavior: SnackBarBehavior.floating),
      );

  /// Runs an API call; shows the server's translated error message on failure.
  Future<T?> guard<T>(Future<T> Function() fn, {String? success}) async {
    try {
      final r = await fn();
      if (success != null && mounted) toast(success);
      return r;
    } on ApiException catch (e) {
      if (mounted) toast(e.message, error: true);
      return null;
    }
  }

  Future<T?> push<T>(Widget page) {
    final cache = read<Cache>();
    return Navigator.push<T>(this, MaterialPageRoute(builder: (_) => Provider.value(value: cache, child: page)));
  }
}

/// Lists loaded once per session (products with today's price, distributors in my area).
class Cache {
  Cache(this.api);
  final ApiClient api;
  List<Map<String, dynamic>>? _products;
  List<Map<String, dynamic>>? _dists;

  Future<List<Map<String, dynamic>>> products() async =>
      _products ??= ((await api.get('/products', {'pageSize': 500, 'active': 'true'}))['items'] as List).cast();
  Future<List<Map<String, dynamic>>> distributors({bool refresh = false}) async {
    if (_dists == null || refresh) {
      _dists = ((await api.get('/distributors', {'pageSize': 500, 'status': 'active'}))['items'] as List).cast();
    }
    return _dists!;
  }
}

String nameOf(Map? m, String lang, {String en = 'nameEn', String ur = 'nameUr'}) {
  if (m == null) return '';
  final u = m[ur];
  return lang == 'ur' && u is String && u.isNotEmpty ? u : '${m[en] ?? ''}';
}

String distName(Map d, String lang) => '${d['code']} · ${nameOf(d, lang, en: 'businessName', ur: 'businessNameUr')}';
String productName(Map p, String lang) => '${p['productCode'] ?? p['code']} · ${lang == 'ur' && (p['productNameUr'] ?? p['nameUr'] ?? '') != '' ? p['productNameUr'] ?? p['nameUr'] : p['productName'] ?? p['nameEn']}';

/// Numbers, codes and phones stay left-to-right inside Urdu.
class Ltr extends StatelessWidget {
  const Ltr(this.text, {super.key, this.style});
  final String text;
  final TextStyle? style;
  @override
  Widget build(BuildContext context) => Directionality(textDirection: TextDirection.ltr, child: Text(text, style: style));
}

class Pill extends StatelessWidget {
  const Pill(this.label, this.color, {super.key});
  final String label;
  final Color color;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(14)),
        child: Text(label, style: TextStyle(color: color, fontWeight: FontWeight.w600, fontSize: 12)),
      );
}

Color statusColor(String? st) => switch (st) {
      'verified' || 'cleared' || 'credited' || 'received' || 'dispatched' => Colors.green,
      'deposited' || 'submitted' || 'planned' || 'ready' => Colors.blue,
      'part_dispatched' || 'part_approved' || 'short' || 'in_transit' => Colors.orange,
      'missed' || 'rejected' || 'bounced' || 'received_short' => Colors.red,
      _ => Colors.grey,
    };

/// Pull-to-refresh list driven by a loader.
class Loaded<T> extends StatefulWidget {
  const Loaded({super.key, required this.load, required this.builder});
  final Future<T> Function() load;
  final Widget Function(BuildContext context, T data, Future<void> Function() reload) builder;
  @override
  State<Loaded<T>> createState() => LoadedState<T>();
}

class LoadedState<T> extends State<Loaded<T>> {
  late Future<T> _f = widget.load();
  Future<void> reload() async {
    setState(() => _f = widget.load());
    await _f;
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<T>(
        future: _f,
        builder: (context, snap) {
          if (snap.hasError) {
            final msg = snap.error is ApiException ? (snap.error as ApiException).message : '${snap.error}';
            return RefreshIndicator(onRefresh: reload, child: ListView(children: [Padding(padding: const EdgeInsets.all(32), child: Text(msg, textAlign: TextAlign.center))]));
          }
          if (!snap.hasData) return const Center(child: CircularProgressIndicator());
          return RefreshIndicator(onRefresh: reload, child: widget.builder(context, snap.data as T, reload));
        },
      );
}

class Empty extends StatelessWidget {
  const Empty({super.key});
  @override
  Widget build(BuildContext context) => ListView(children: [Padding(padding: const EdgeInsets.all(48), child: Center(child: Text(context.s.t('common.noData'))))]);
}

InputDecoration deco(String label, {String? hint}) => InputDecoration(labelText: label, hintText: hint, border: const OutlineInputBorder());

Widget gap([double h = 12]) => SizedBox(height: h);

/// Takes a photo (camera or gallery), compresses it and uploads it. Returns the stored file id.
Future<String?> takePhoto(BuildContext context) async {
  final s = S.of(context.session.language);
  final source = await showModalBottomSheet<ImageSource>(
    context: context,
    builder: (c) => SafeArea(
      child: Wrap(children: [
        ListTile(leading: const Icon(Icons.photo_camera), title: Text(s.t('photo.camera')), onTap: () => Navigator.pop(c, ImageSource.camera)),
        ListTile(leading: const Icon(Icons.photo_library), title: Text(s.t('photo.gallery')), onTap: () => Navigator.pop(c, ImageSource.gallery)),
      ]),
    ),
  );
  if (source == null) return null;
  final x = await ImagePicker().pickImage(source: source, maxWidth: 1600, imageQuality: 70);
  if (x == null || !context.mounted) return null;
  final bytes = await x.readAsBytes();
  if (!context.mounted) return null;
  final r = await context.guard(() => context.api.upload('/files', x.name.isEmpty ? 'photo.jpg' : x.name, bytes, {}));
  return r?['id'] as String?;
}

/// Asks for a reason; null when cancelled.
Future<String?> askText(BuildContext context, String title, {String? label}) async {
  final s = S.of(context.session.language);
  final c = TextEditingController();
  return showDialog<String>(
    context: context,
    builder: (d) => AlertDialog(
      title: Text(title),
      content: TextField(controller: c, autofocus: true, maxLines: 2, decoration: deco(label ?? s.t('common.reason'))),
      actions: [
        TextButton(onPressed: () => Navigator.pop(d), child: Text(s.t('common.cancel'))),
        FilledButton(onPressed: () => c.text.trim().isEmpty ? null : Navigator.pop(d, c.text.trim()), child: Text(s.t('common.save'))),
      ],
    ),
  );
}

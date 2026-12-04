import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

extension Ctx on BuildContext {
  SessionController get session => read<SessionController>();
  ApiClient get api => read<SessionController>().api;
  S get s => S.of(watch<SessionController>().language);
  S get sRead => S.of(read<SessionController>().language);
  String tr(String key, [Map<String, Object?> p = const {}]) => sRead.t(key, p);

  void toast(String msg, {bool error = false}) {
    ScaffoldMessenger.of(this).showSnackBar(SnackBar(
      content: Text(msg),
      backgroundColor: error ? Theme.of(this).colorScheme.error : null,
      behavior: SnackBarBehavior.floating,
      width: 480,
    ));
  }

  /// Runs an API call and shows the server's (translated) error message if it fails.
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
}

/// Name in the selected language with English fallback.
String nameOf(Map m, String lang, {String en = 'nameEn', String ur = 'nameUr'}) {
  final u = m[ur];
  return lang == 'ur' && u is String && u.isNotEmpty ? u : '${m[en] ?? ''}';
}

Future<bool> confirmDialog(BuildContext context, String message) async {
  final s = context.sRead;
  final ok = await showDialog<bool>(
    context: context,
    builder: (c) => AlertDialog(
      content: Text(message),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c, false), child: Text(s.t('common.cancel'))),
        FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(s.t('common.confirm'))),
      ],
    ),
  );
  return ok == true;
}

/// Shows a one-time secret (temporary password) with a copy button.
Future<void> showSecretDialog(BuildContext context, String title, String note, String secret) {
  final s = context.sRead;
  return showDialog(
    context: context,
    barrierDismissible: false,
    builder: (c) => AlertDialog(
      title: Text(title),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(note),
        const SizedBox(height: 16),
        Directionality(
          textDirection: TextDirection.ltr,
          child: SelectableText(secret, style: const TextStyle(fontSize: 22, fontFamily: 'monospace', fontWeight: FontWeight.bold)),
        ),
      ]),
      actions: [
        TextButton.icon(
          icon: const Icon(Icons.copy),
          label: Text(s.t('common.copy')),
          onPressed: () {
            Clipboard.setData(ClipboardData(text: secret));
            c.toast(s.t('common.copied'));
          },
        ),
        FilledButton(onPressed: () => Navigator.pop(c), child: Text(s.t('common.close'))),
      ],
    ),
  );
}

/// Page header with title and action buttons.
class PageHeader extends StatelessWidget {
  const PageHeader({super.key, required this.title, this.actions = const []});
  final String title;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(24, 20, 24, 12),
        child: Row(children: [
          Expanded(child: Text(title, style: Theme.of(context).textTheme.headlineSmall)),
          ...actions.map((a) => Padding(padding: const EdgeInsetsDirectional.only(start: 8), child: a)),
        ]),
      );
}

class StatusChip extends StatelessWidget {
  const StatusChip(this.label, {super.key, this.color});
  final String label;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final c = color ?? Theme.of(context).colorScheme.primary;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(color: c.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(12)),
      child: Text(label, style: TextStyle(color: c, fontSize: 12, fontWeight: FontWeight.w600)),
    );
  }
}

/// Keeps numbers, codes and phone numbers left-to-right inside Urdu screens.
class Ltr extends StatelessWidget {
  const Ltr(this.text, {super.key, this.style, this.align});
  final String text;
  final TextStyle? style;
  final TextAlign? align;

  @override
  Widget build(BuildContext context) =>
      Directionality(textDirection: TextDirection.ltr, child: Text(text, style: style, textAlign: align));
}

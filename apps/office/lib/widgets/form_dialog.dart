import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import 'common.dart';

/// A dialog with a validated form. [save] returns true when the dialog should close.
class FormDialog extends StatefulWidget {
  const FormDialog({super.key, required this.title, required this.fields, required this.save, this.width = 560});
  final String title;
  final List<Widget> Function(BuildContext context, StateSetter setState) fields;
  final Future<bool> Function() save;
  final double width;

  static Future<bool?> show(BuildContext context, FormDialog dialog) =>
      showDialog<bool>(context: context, barrierDismissible: false, builder: (_) => dialog);

  @override
  State<FormDialog> createState() => _FormDialogState();
}

class _FormDialogState extends State<FormDialog> {
  final _key = GlobalKey<FormState>();
  bool _busy = false;

  Future<void> _submit() async {
    if (!_key.currentState!.validate()) return;
    setState(() => _busy = true);
    final ok = await widget.save();
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    return AlertDialog(
      title: Text(widget.title),
      content: SizedBox(
        width: widget.width,
        child: Form(
          key: _key,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                for (final f in widget.fields(context, setState)) Padding(padding: const EdgeInsets.only(bottom: 12), child: f),
              ],
            ),
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: _busy ? null : () => Navigator.pop(context, false), child: Text(s.t('common.cancel'))),
        FilledButton(
          onPressed: _busy ? null : _submit,
          child: _busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : Text(s.t('common.save')),
        ),
      ],
    );
  }
}

/// Text field helper. [ltr] keeps codes/phones/numbers left-to-right in Urdu.
Widget textField(
  BuildContext context,
  TextEditingController c,
  String label, {
  bool required = false,
  bool number = false,
  bool integer = false,
  bool signed = false,
  bool ltr = false,
  bool obscure = false,
  bool enabled = true,
  String? hint,
  String? Function(String)? validator,
}) {
  final s = context.sRead;
  return TextFormField(
    controller: c,
    enabled: enabled,
    obscureText: obscure,
    textDirection: (ltr || number) ? TextDirection.ltr : null,
    keyboardType: number ? TextInputType.numberWithOptions(decimal: !integer, signed: signed) : null,
    inputFormatters: number ? [FilteringTextInputFormatter.allow(RegExp(signed ? r'[-0-9.]' : r'[0-9.]'))] : null,
    decoration: InputDecoration(labelText: required ? '$label *' : label, hintText: hint, border: const OutlineInputBorder(), isDense: true),
    validator: (v) {
      final t = (v ?? '').trim();
      if (required && t.isEmpty) return s.t('common.required');
      if (number && t.isNotEmpty) {
        final n = num.tryParse(t);
        if (n == null || (integer && n % 1 != 0)) return s.t('common.invalidNumber');
      }
      return validator?.call(t);
    },
  );
}

Widget dropdown<T>(
  String label,
  T? value,
  Map<T, String> items,
  ValueChanged<T?> onChanged, {
  bool required = false,
  bool allowEmpty = false,
  String emptyLabel = '—',
  BuildContext? context,
}) {
  return DropdownButtonFormField<T>(
    initialValue: items.containsKey(value) ? value : null,
    isExpanded: true,
    decoration: InputDecoration(labelText: required ? '$label *' : label, border: const OutlineInputBorder(), isDense: true),
    items: [
      if (allowEmpty) DropdownMenuItem<T>(value: null, child: Text(emptyLabel)),
      for (final e in items.entries) DropdownMenuItem<T>(value: e.key, child: Text(e.value, overflow: TextOverflow.ellipsis)),
    ],
    onChanged: onChanged,
    validator: (v) => required && v == null ? (context?.sRead.t('common.required') ?? 'Required') : null,
  );
}

/// Two fields side by side.
Widget pair(Widget a, Widget b) => Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Expanded(child: a),
      const SizedBox(width: 12),
      Expanded(child: b),
    ]);

String? numOrNull(TextEditingController c) => c.text.trim().isEmpty ? null : c.text.trim();
num? parseNum(TextEditingController c) => num.tryParse(c.text.trim());
String? textOrNull(TextEditingController c) => c.text.trim().isEmpty ? null : c.text.trim();

/// Date picker field returning YYYY-MM-DD.
class DateField extends StatelessWidget {
  const DateField({super.key, required this.label, required this.value, required this.onChanged, this.required = false});
  final String label;
  final String? value;
  final ValueChanged<String?> onChanged;
  final bool required;

  @override
  Widget build(BuildContext context) {
    return FormField<String>(
      initialValue: value,
      validator: (_) => required && value == null ? context.sRead.t('common.required') : null,
      builder: (state) => InkWell(
        onTap: () async {
          final now = DateTime.now();
          final picked = await showDatePicker(
            context: context,
            initialDate: value != null ? DateTime.parse(value!) : now,
            firstDate: DateTime(2020),
            lastDate: DateTime(now.year + 5),
          );
          if (picked != null) {
            onChanged('${picked.year}-${picked.month.toString().padLeft(2, '0')}-${picked.day.toString().padLeft(2, '0')}');
            state.didChange(value);
          }
        },
        child: InputDecorator(
          decoration: InputDecoration(
            labelText: required ? '$label *' : label,
            border: const OutlineInputBorder(),
            isDense: true,
            errorText: state.errorText,
            suffixIcon: const Icon(Icons.calendar_today, size: 18),
          ),
          child: Ltr(value ?? ''),
        ),
      ),
    );
  }
}

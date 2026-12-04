import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});
  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final _table = GlobalKey<PagedTableState>();

  Future<void> _edit(Map<String, dynamic> row) async {
    final s = context.sRead;
    final value = row['value'];
    final ctrl = TextEditingController(text: const JsonEncoder.withIndent('  ').convert(value));
    var boolValue = value == true;
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: row['key'],
        fields: (c, set) => [
          Align(alignment: AlignmentDirectional.centerStart, child: Text(row['description'] ?? '')),
          if (value is bool)
            SwitchListTile(title: Text(s.t('settings.value')), value: boolValue, onChanged: (v) => set(() => boolValue = v))
          else
            TextFormField(
              controller: ctrl,
              maxLines: value is Map ? 10 : 1,
              textDirection: TextDirection.ltr,
              style: const TextStyle(fontFamily: 'monospace'),
              decoration: InputDecoration(labelText: s.t('settings.editJson'), border: const OutlineInputBorder()),
              validator: (v) {
                try {
                  jsonDecode(v ?? '');
                  return null;
                } catch (_) {
                  return s.t('settings.badJson');
                }
              },
            ),
        ],
        save: () async {
          final v = value is bool ? boolValue : jsonDecode(ctrl.text);
          return await context.guard(() => context.api.put('/settings/${row['key']}', {'value': v})) != null;
        },
      ),
    );
    if (ok == true) _table.currentState?.reload();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    context.watch<SessionController>();
    final canManage = context.session.can('settings.manage');
    return Column(children: [
      PageHeader(title: s.t('nav.settings')),
      Expanded(
        child: PagedTable(
          key: _table,
          searchable: false,
          load: (_, _, _) => context.api.get('/settings'),
          onTap: canManage ? _edit : null,
          columns: [
            Col('Key', (r) => Ltr(r['key'])),
            Col(s.t('common.details'), (r) => SizedBox(width: 340, child: Ltr(r['description'] ?? ''))),
            Col(s.t('settings.value'), (r) => SizedBox(
                  width: 320,
                  child: Ltr('${jsonEncode(r['value'])}${r['isDefault'] == true ? '  ${s.t('settings.default')}' : ''}'),
                )),
          ],
        ),
      ),
    ]);
  }
}

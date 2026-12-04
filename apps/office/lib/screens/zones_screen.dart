import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../lookups.dart';
import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';

class ZonesScreen extends StatefulWidget {
  const ZonesScreen({super.key});
  @override
  State<ZonesScreen> createState() => _ZonesScreenState();
}

class _ZonesScreenState extends State<ZonesScreen> {
  final _zones = GlobalKey<PagedTableState>();
  final _depots = GlobalKey<PagedTableState>();

  Future<void> _refresh() async {
    await context.read<Lookups>().loadBasics();
    _zones.currentState?.reload();
    _depots.currentState?.reload();
  }

  Future<void> _edit({required bool depot, Map<String, dynamic>? row}) async {
    final s = context.sRead;
    final code = TextEditingController(text: row?['code'] ?? '');
    final en = TextEditingController(text: row?['nameEn'] ?? '');
    final ur = TextEditingController(text: row?['nameUr'] ?? '');
    final address = TextEditingController(text: row?['address'] ?? '');
    var active = row?['active'] as bool? ?? true;
    var central = row?['isCentral'] as bool? ?? false;
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t(depot ? (row == null ? 'depot.add' : 'depot.edit') : (row == null ? 'zone.add' : 'zone.edit')),
        fields: (c, set) => [
          textField(c, code, s.t('common.code'), required: true, ltr: true),
          textField(c, en, s.t('common.nameEn'), required: true),
          textField(c, ur, s.t('common.nameUr')),
          if (depot) textField(c, address, s.t('common.address')),
          if (depot) SwitchListTile(title: Text(s.t('depot.central')), value: central, onChanged: (v) => set(() => central = v)),
          SwitchListTile(title: Text(s.t('common.active')), value: active, onChanged: (v) => set(() => active = v)),
        ],
        save: () async {
          final body = {
            'code': code.text.trim(),
            'nameEn': en.text.trim(),
            'nameUr': textOrNull(ur),
            'active': active,
            if (depot) 'address': textOrNull(address),
            if (depot) 'isCentral': central,
          };
          final path = depot ? '/depots' : '/zones';
          final r = await context.guard(() => row == null ? context.api.post(path, body) : context.api.patch('$path/${row['id']}', body));
          return r != null;
        },
      ),
    );
    if (ok == true) {
      await _refresh();
      if (mounted) context.toast(context.tr('common.saved'));
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final canManage = context.session.can('org.manage');
    Widget activeChip(Map r) => StatusChip(s.t(r['active'] == true ? 'common.active' : 'common.inactive'),
        color: r['active'] == true ? Colors.green : Colors.grey);
    return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Expanded(
        child: Column(children: [
          PageHeader(title: s.t('zone.title'), actions: [
            if (canManage) FilledButton.icon(onPressed: () => _edit(depot: false), icon: const Icon(Icons.add), label: Text(s.t('zone.add'))),
          ]),
          Expanded(
            child: PagedTable(
              key: _zones,
              searchable: false,
              load: (_, _, _) => context.api.get('/zones'),
              onTap: canManage ? (r) => _edit(depot: false, row: r) : null,
              columns: [
                Col(s.t('common.code'), (r) => Ltr(r['code'])),
                Col(s.t('common.name'), (r) => Text(nameOf(r, lang))),
                Col(s.t('common.status'), activeChip),
              ],
            ),
          ),
        ]),
      ),
      const VerticalDivider(width: 1),
      Expanded(
        child: Column(children: [
          PageHeader(title: s.t('depot.title'), actions: [
            if (canManage) FilledButton.icon(onPressed: () => _edit(depot: true), icon: const Icon(Icons.add), label: Text(s.t('depot.add'))),
          ]),
          Expanded(
            child: PagedTable(
              key: _depots,
              searchable: false,
              load: (_, _, _) => context.api.get('/depots'),
              onTap: canManage ? (r) => _edit(depot: true, row: r) : null,
              columns: [
                Col(s.t('common.code'), (r) => Ltr(r['code'])),
                Col(s.t('common.name'), (r) => Text(nameOf(r, lang))),
                Col('', (r) => r['isCentral'] == true ? StatusChip(s.t('depot.central')) : Text(s.t('depot.depot'))),
                Col(s.t('common.status'), activeChip),
              ],
            ),
          ),
        ]),
      ),
    ]);
  }
}

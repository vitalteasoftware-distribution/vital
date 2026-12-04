import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../lookups.dart';
import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';

const _links = {
  'zm': ['zone'],
  'so': ['zone', 'supervisor'],
  'depot_keeper': ['depot'],
  'distributor': ['distributor'],
  'salesman': ['distributor', 'vehicle', 'discountCap'],
};

class UsersScreen extends StatefulWidget {
  const UsersScreen({super.key});
  @override
  State<UsersScreen> createState() => _UsersScreenState();
}

class _UsersScreenState extends State<UsersScreen> {
  final _table = GlobalKey<PagedTableState>();
  String? _role;
  String? _status;

  Future<void> _edit([Map<String, dynamic>? row]) async {
    final s = context.sRead;
    final lang = context.session.language;
    final l = context.read<Lookups>();
    final username = TextEditingController(text: row?['username']);
    final full = TextEditingController(text: row?['fullName']);
    final fullUr = TextEditingController(text: row?['fullNameUr']);
    final phone = TextEditingController(text: row?['phone']);
    final vehicle = TextEditingController(text: row?['vehicleNo']);
    final cap = TextEditingController(text: row?['discountCapPct']?.toString() ?? '');
    String? role = row?['role']?['code'];
    String language = row?['language'] ?? 'ur';
    String? zone = row?['zoneId'];
    String? depot = row?['depotId'];
    String? dist = row?['distributorId'];
    String? sup = row?['supervisorId'];
    final dists = await l.distributors();
    var zms = zone == null ? <Map<String, dynamic>>[] : await l.usersByRole('zm', zoneId: zone);
    if (!mounted) return;
    bool needs(String k) => _links[role]?.contains(k) ?? false;
    Map<String, dynamic>? created;
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t(row == null ? 'user.add' : 'user.edit'),
        width: 620,
        fields: (c, set) => [
          pair(textField(c, username, s.t('user.username'), required: true, ltr: true, enabled: row == null),
              textField(c, phone, s.t('common.phone'), ltr: true)),
          pair(textField(c, full, s.t('user.fullName'), required: true), textField(c, fullUr, s.t('user.fullNameUr'))),
          pair(
            dropdown<String>(s.t('user.role'), role, {for (final r in l.roles) r['code'] as String: nameOf(r, lang)}, (v) => set(() => role = v),
                required: true, context: c),
            dropdown<String>(s.t('user.language'), language, {'ur': 'اردو', 'en': 'English'}, (v) => language = v!),
          ),
          if (needs('zone'))
            dropdown<String>(s.t('user.zone'), zone, {for (final z in l.zones) z['id'] as String: nameOf(z, lang)}, (v) async {
              zone = v;
              final list = v == null ? <Map<String, dynamic>>[] : await l.usersByRole('zm', zoneId: v);
              set(() {
                zms = list;
                sup = null;
              });
            }, required: true, context: c),
          if (needs('supervisor'))
            dropdown<String>(s.t('user.supervisor'), sup, {for (final u in zms) u['id'] as String: nameOf(u, lang, en: 'fullName', ur: 'fullNameUr')},
                (v) => sup = v, allowEmpty: true),
          if (needs('depot'))
            dropdown<String>(s.t('user.depot'), depot, {for (final d in l.depots) d['id'] as String: nameOf(d, lang)}, (v) => depot = v,
                required: true, context: c),
          if (needs('distributor'))
            dropdown<String>(s.t('user.distributor'), dist,
                {for (final d in dists) d['id'] as String: '${d['code']} · ${nameOf(d, lang, en: 'businessName', ur: 'businessNameUr')}'},
                (v) => dist = v, required: true, context: c),
          if (needs('vehicle'))
            pair(textField(c, vehicle, s.t('user.vehicle'), ltr: true), textField(c, cap, s.t('user.discountCap'), number: true)),
        ],
        save: () async {
          final body = {
            'fullName': full.text.trim(),
            'fullNameUr': textOrNull(fullUr),
            'phone': textOrNull(phone),
            'roleCode': role,
            'language': language,
            'zoneId': needs('zone') ? zone : null,
            'supervisorId': needs('supervisor') ? sup : null,
            'depotId': needs('depot') ? depot : null,
            'distributorId': needs('distributor') ? dist : null,
            'vehicleNo': needs('vehicle') ? textOrNull(vehicle) : null,
            'discountCapPct': needs('discountCap') ? parseNum(cap) : null,
          };
          final r = await context.guard(() => row == null
              ? context.api.post('/users', {...body, 'username': username.text.trim()})
              : context.api.patch('/users/${row['id']}', body));
          if (r != null && row == null) created = r as Map<String, dynamic>;
          return r != null;
        },
      ),
    );
    if (ok == true) {
      _table.currentState?.reload();
      if (created != null && mounted) {
        final u = created!['user'] as Map;
        await showSecretDialog(context, s.t('user.tempPassword'), s.t('user.tempPasswordNote', {'name': u['fullName']}),
            created!['temporaryPassword'] as String);
      }
    }
  }

  Future<void> _action(String action, Map<String, dynamic> row) async {
    final s = context.sRead;
    final name = row['fullName'];
    switch (action) {
      case 'edit':
        return _edit(row);
      case 'password':
        final r = await context.guard(() => context.api.post('/users/${row['id']}/reset-password'));
        if (r != null && mounted) {
          await showSecretDialog(context, s.t('user.tempPassword'), s.t('user.tempPasswordNote', {'name': name}), r['temporaryPassword']);
        }
      case 'device':
        if (await confirmDialog(context, s.t('user.resetDeviceConfirm', {'name': name})) && mounted) {
          await context.guard(() => context.api.post('/users/${row['id']}/reset-device'), success: s.t('common.saved'));
          _table.currentState?.reload();
        }
      case 'block':
        if (await confirmDialog(context, s.t('user.blockConfirm', {'name': name})) && mounted) {
          await context.guard(() => context.api.post('/users/${row['id']}/status', {'status': 'blocked'}), success: s.t('common.saved'));
          _table.currentState?.reload();
        }
      case 'unblock':
        await context.guard(() => context.api.post('/users/${row['id']}/status', {'status': 'active'}), success: s.t('common.saved'));
        _table.currentState?.reload();
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final l = context.read<Lookups>();
    final session = context.session;
    final canManage = session.can('users.manage');
    final canReset = session.can('devices.reset') || canManage;
    return Column(children: [
      PageHeader(title: s.t('nav.users'), actions: [
        if (canManage) FilledButton.icon(onPressed: () => _edit(), icon: const Icon(Icons.person_add), label: Text(s.t('user.add'))),
      ]),
      Expanded(
        child: PagedTable(
          key: _table,
          load: (p, ps, q) => context.api.get('/users', {'page': p, 'pageSize': ps, 'q': q, 'roleCode': _role, 'status': _status}),
          filters: [
            SizedBox(
              width: 200,
              child: dropdown<String>(s.t('user.role'), _role, {for (final r in l.roles) r['code'] as String: nameOf(r, lang)}, (v) {
                setState(() => _role = v);
                _table.currentState?.reload(page: 1);
              }, allowEmpty: true, emptyLabel: s.t('common.all')),
            ),
            SizedBox(
              width: 160,
              child: dropdown<String>(s.t('common.status'), _status,
                  {'active': s.t('common.active'), 'blocked': s.t('user.blocked'), 'inactive': s.t('common.inactive')}, (v) {
                setState(() => _status = v);
                _table.currentState?.reload(page: 1);
              }, allowEmpty: true, emptyLabel: s.t('common.all')),
            ),
          ],
          columns: [
            Col(s.t('login.username'), (r) => Ltr(r['username'])),
            Col(s.t('user.fullName'), (r) => Text(nameOf(r, lang, en: 'fullName', ur: 'fullNameUr'))),
            Col(s.t('user.role'), (r) => Text(nameOf(r['role'], lang))),
            Col(s.t('common.phone'), (r) => Ltr(r['phone'] ?? '')),
            Col(s.t('user.device'), (r) => Text(r['device'] == null ? '—' : '${r['device']['name'] ?? r['device']['platform']}')),
            Col(s.t('user.lastLogin'), (r) => Ltr(Fmt.dateTime(r['lastLoginAt']))),
            Col(s.t('common.status'), (r) => switch (r['status']) {
                  'active' => StatusChip(s.t('common.active'), color: Colors.green),
                  'blocked' => StatusChip(s.t('user.blocked'), color: Colors.red),
                  _ => StatusChip(s.t('common.inactive'), color: Colors.grey),
                }),
            Col(s.t('common.actions'), (r) => PopupMenuButton<String>(
                  icon: const Icon(Icons.more_vert),
                  onSelected: (a) => _action(a, r),
                  itemBuilder: (_) => [
                    if (canManage) PopupMenuItem(value: 'edit', child: Text(s.t('common.edit'))),
                    if (canReset) PopupMenuItem(value: 'password', child: Text(s.t('user.resetPassword'))),
                    if (canReset) PopupMenuItem(value: 'device', child: Text(s.t('user.resetDevice'))),
                    if (canManage && r['status'] == 'active') PopupMenuItem(value: 'block', child: Text(s.t('user.block'))),
                    if (canManage && r['status'] != 'active') PopupMenuItem(value: 'unblock', child: Text(s.t('user.unblock'))),
                  ],
                )),
          ],
        ),
      ),
    ]);
  }
}

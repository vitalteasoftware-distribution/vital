import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../lookups.dart';
import '../widgets/common.dart';
import 'audit_screen.dart';
import 'distributors_screen.dart';
import 'home_screen.dart';
import 'imports_screen.dart';
import 'login_screen.dart';
import 'products_screen.dart';
import 'settings_screen.dart';
import 'shops_screen.dart';
import 'users_screen.dart';
import 'zones_screen.dart';

class _Section {
  const _Section(this.key, this.icon, this.permission, this.builder);
  final String key;
  final IconData icon;
  final String? permission;
  final Widget Function() builder;
}

final _sections = <_Section>[
  _Section('nav.home', Icons.dashboard_outlined, null, () => const HomeScreen()),
  _Section('nav.distributors', Icons.store_mall_directory_outlined, 'org.view', () => const DistributorsScreen()),
  _Section('nav.shops', Icons.storefront_outlined, 'shops.view', () => const ShopsScreen()),
  _Section('nav.zones', Icons.map_outlined, 'org.view', () => const ZonesScreen()),
  _Section('nav.users', Icons.people_outline, 'users.view', () => const UsersScreen()),
  _Section('nav.products', Icons.inventory_2_outlined, 'products.view', () => const ProductsScreen()),
  _Section('nav.imports', Icons.upload_file_outlined, 'imports.run', () => const ImportsScreen()),
  _Section('nav.settings', Icons.settings_outlined, 'settings.view', () => const SettingsScreen()),
  _Section('nav.audit', Icons.history_outlined, 'audit.view', () => const AuditScreen()),
];

class Shell extends StatefulWidget {
  const Shell({super.key});
  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int _index = 0;
  late final Lookups _lookups = Lookups(context.api);
  late final Future<void> _ready = _lookups.loadBasics();

  @override
  Widget build(BuildContext context) {
    final session = context.watch<SessionController>();
    final s = context.s;
    final visible = _sections.where((x) => x.permission == null || session.can(x.permission!)).toList();
    final current = visible[_index.clamp(0, visible.length - 1)];
    final p = session.profile!;
    return Provider.value(
      value: _lookups,
      child: Scaffold(
        appBar: AppBar(
          title: Text(s.t('app.office')),
          backgroundColor: Theme.of(context).colorScheme.primaryContainer,
          actions: [
            TextButton(onPressed: () => session.setLanguage(session.isUrdu ? 'en' : 'ur'), child: Text(s.t('lang.toggle'))),
            PopupMenuButton<String>(
              tooltip: p.username,
              icon: Row(mainAxisSize: MainAxisSize.min, children: [
                const Icon(Icons.account_circle),
                const SizedBox(width: 6),
                Text('${p.displayName(session.language)} · ${p.roleName(session.language)}'),
              ]),
              onSelected: (v) {
                if (v == 'password') {
                  Navigator.push(context, MaterialPageRoute(builder: (_) => const ChangePasswordScreen()));
                } else if (v == 'logout') {
                  session.logout();
                }
              },
              itemBuilder: (_) => [
                PopupMenuItem(value: 'password', child: Text(s.t('password.change'))),
                PopupMenuItem(value: 'logout', child: Text(s.t('logout'))),
              ],
            ),
            const SizedBox(width: 8),
          ],
        ),
        body: FutureBuilder(
          future: _ready,
          builder: (context, snap) {
            if (snap.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
            return Row(children: [
              NavigationRail(
                selectedIndex: visible.indexOf(current),
                labelType: NavigationRailLabelType.all,
                minWidth: 96,
                onDestinationSelected: (i) => setState(() => _index = i),
                destinations: [
                  for (final x in visible) NavigationRailDestination(icon: Icon(x.icon), label: Text(s.t(x.key), textAlign: TextAlign.center)),
                ],
              ),
              const VerticalDivider(width: 1),
              Expanded(child: KeyedSubtree(key: ValueKey(current.key), child: current.builder())),
            ]);
          },
        ),
      ),
    );
  }
}

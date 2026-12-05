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
import 'orders_screen.dart';
import 'dispatches_screen.dart';
import 'schemes_screen.dart';
import 'stock_screen.dart';
import 'transfers_screen.dart';
import 'payments_screen.dart';
import 'claims_screen.dart';
import 'reports_screen.dart';
import 'plans_screen.dart';
import 'control_screens.dart';

class _Section {
  const _Section(this.key, this.icon, this.permission, this.builder, {this.group});
  final String key;
  final IconData icon;
  final String? permission;
  final Widget Function() builder;
  final String? group;
}

final _sections = <_Section>[
  _Section('nav.home', Icons.home_outlined, null, () => const HomeScreen()),
  _Section('nav.dashboard', Icons.dashboard_outlined, 'dashboard.view', () => const DashboardScreen()),
  _Section('plan.title', Icons.today_outlined, 'plans.view', () => const PlansScreen(), group: 'group.sales'),
  _Section('nav.orders', Icons.receipt_long_outlined, 'orders.view', () => const OrdersScreen(), group: 'group.sales'),
  _Section('nav.dispatches', Icons.local_shipping_outlined, 'orders.view', () => const DispatchesScreen(), group: 'group.sales'),
  _Section('nav.schemes', Icons.local_offer_outlined, 'products.view', () => const SchemesScreen(), group: 'group.sales'),
  _Section('nav.stock', Icons.warehouse_outlined, 'stock.view', () => const StockScreen(), group: 'group.stock'),
  _Section('nav.transfers', Icons.swap_horiz, 'stock.view', () => const TransfersScreen(), group: 'group.stock'),
  _Section('nav.payments', Icons.payments_outlined, 'payments.view', () => const PaymentsScreen(), group: 'group.money'),
  _Section('nav.claims', Icons.assignment_return_outlined, 'claims.view', () => const ClaimsScreen(), group: 'group.money'),
  _Section('nav.reports', Icons.bar_chart_outlined, 'reports.view', () => const ReportsScreen(), group: 'group.money'),
  _Section('nav.targets', Icons.flag_outlined, 'targets.view', () => const TargetsScreen(), group: 'group.control'),
  _Section('nav.dailyReports', Icons.assignment_outlined, 'dailyreports.view', () => const DailyReportsScreen(), group: 'group.control'),
  _Section('nav.helpdesk', Icons.support_agent, 'tickets.create', () => const HelpDeskScreen(), group: 'group.control'),
  _Section('nav.announcements', Icons.campaign_outlined, 'announcements.manage', () => const AnnouncementsScreen(), group: 'group.control'),
  _Section('nav.monitoring', Icons.monitor_heart_outlined, 'monitoring.view', () => const MonitoringScreen(), group: 'group.control'),
  _Section('nav.territory', Icons.compare_arrows, 'territory.transfer', () => const TerritoryScreen(), group: 'group.control'),
  _Section('nav.distributors', Icons.store_mall_directory_outlined, 'org.view', () => const DistributorsScreen(), group: 'group.setup'),
  _Section('nav.shops', Icons.storefront_outlined, 'shops.view', () => const ShopsScreen(), group: 'group.setup'),
  _Section('nav.products', Icons.inventory_2_outlined, 'products.view', () => const ProductsScreen(), group: 'group.setup'),
  _Section('nav.zones', Icons.map_outlined, 'org.view', () => const ZonesScreen(), group: 'group.setup'),
  _Section('nav.users', Icons.people_outline, 'users.view', () => const UsersScreen(), group: 'group.admin'),
  _Section('nav.imports', Icons.upload_file_outlined, 'imports.run', () => const ImportsScreen(), group: 'group.admin'),
  _Section('nav.settings', Icons.settings_outlined, 'settings.view', () => const SettingsScreen(), group: 'group.admin'),
  _Section('nav.audit', Icons.history_outlined, 'audit.view', () => const AuditScreen(), group: 'group.admin'),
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
            const InboxButton(),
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
              SizedBox(
                width: 210,
                child: ListView(padding: const EdgeInsets.symmetric(vertical: 8), children: [
                  for (final (i, x) in visible.indexed) ...[
                    if (x.group != null && (i == 0 || visible[i - 1].group != x.group))
                      Padding(
                        padding: const EdgeInsetsDirectional.fromSTEB(20, 14, 12, 4),
                        child: Text(s.t(x.group!), style: Theme.of(context).textTheme.labelMedium?.copyWith(color: Theme.of(context).colorScheme.primary)),
                      ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 1),
                      child: ListTile(
                        dense: true,
                        selected: x == current,
                        selectedTileColor: Theme.of(context).colorScheme.secondaryContainer,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
                        leading: Icon(x.icon, size: 20),
                        title: Text(s.t(x.key)),
                        onTap: () => setState(() => _index = i),
                      ),
                    ),
                  ],
                ]),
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

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../ui.dart';
import '../salesman/screens.dart';
import 'distributor_home.dart';
import 'more.dart';
import 'orders.dart';
import 'payments.dart';
import 'phase5.dart';
import 'plan.dart';

/// Bottom tabs by role: SO/ZM start on the day's plan, distributors on their account summary.
class HomeShell extends StatefulWidget {
  const HomeShell({super.key});
  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _tab = 0;
  late final Cache _cache = Cache(context.session.api);

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final session = context.watch<SessionController>();
    if (session.profile!.roleCode == 'salesman') return const SalesmanShell();
    final isDist = session.profile!.roleCode == 'distributor';
    final tabs = <(String, IconData, Widget)>[
      isDist ? ('tab.home', Icons.home_outlined, const DistributorHome()) : ('tab.plan', Icons.today_outlined, const PlanScreen()),
      ('tab.orders', Icons.receipt_long_outlined, const OrdersScreen()),
      ('tab.payments', Icons.payments_outlined, const PaymentsScreen()),
      ('tab.more', Icons.menu, const MoreScreen()),
    ];
    return Provider.value(
      value: _cache,
      child: Scaffold(
        body: SafeArea(child: Column(children: [const InboxBanner(), Expanded(child: IndexedStack(index: _tab, children: [for (final t in tabs) t.$3]))])),
        bottomNavigationBar: NavigationBar(
          selectedIndex: _tab,
          onDestinationSelected: (i) => setState(() => _tab = i),
          destinations: [for (final t in tabs) NavigationDestination(icon: Icon(t.$2), label: s.t(t.$1))],
        ),
      ),
    );
  }
}

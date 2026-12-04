import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../lookups.dart';
import '../widgets/common.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  late final Future<Map<String, num?>> _stats = _load();
  late final Future<List<(String, num, IconData)>> _todo = _loadTodo();

  /// Work waiting for this user, by permission.
  Future<List<(String, num, IconData)>> _loadTodo() async {
    final api = context.api;
    final session = context.session;
    Future<num> total(String path, Map<String, dynamic> q) async {
      try {
        return (await api.get(path, {...q, 'pageSize': 1}))['total'] as num;
      } catch (_) {
        return 0;
      }
    }

    return [
      if (session.can('orders.approve')) ('todo.ordersToApprove', await total('/orders', {'status': 'submitted'}), Icons.fact_check_outlined),
      if (session.can('dispatch.manage')) ('todo.ordersToDispatch', await total('/orders', {'status': 'ready,part_dispatched'}), Icons.local_shipping_outlined),
      if (session.can('payments.verify')) ('todo.paymentsToVerify', await total('/payments', {'status': 'submitted'}), Icons.payments_outlined),
      if (session.can('payments.verify')) ('todo.chequesDue', await total('/payments', {'chequesDueInDays': 7}), Icons.event_note_outlined),
      if (session.can('claims.view')) ('todo.claimsOpen', await total('/claims', {'status': 'submitted,verified,received'}), Icons.assignment_return_outlined),
      if (session.can('orders.view')) ('todo.inTransit', await total('/dispatches', {'status': 'dispatched'}), Icons.route_outlined),
    ];
  }

  Future<Map<String, num?>> _load() async {
    final api = context.api;
    final session = context.session;
    Future<num?> count(String perm, String path) async {
      if (!session.can(perm)) return null;
      try {
        final r = await api.get(path, {'pageSize': 1});
        return r is List ? r.length : r['total'] as num;
      } catch (_) {
        return null;
      }
    }

    final l = context.read<Lookups>();
    num? outstanding;
    if (session.can('ledger.view')) {
      try {
        final r = await api.get('/distributors', {'pageSize': 500});
        outstanding = (r['items'] as List).fold<num>(0, (a, d) => a + (d['balance'] as num));
      } catch (_) {}
    }
    return {
      'home.zones': l.zones.length,
      'home.depots': l.depots.length,
      'home.distributors': await count('org.view', '/distributors'),
      'home.shops': await count('shops.view', '/shops'),
      'home.users': await count('users.view', '/users'),
      'home.products': await count('products.view', '/products'),
      'home.outstanding': outstanding,
    };
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final session = context.watch<SessionController>();
    final p = session.profile!;
    return ListView(padding: const EdgeInsets.all(24), children: [
      Text(s.t('home.welcome', {'name': p.displayName(session.language)}), style: Theme.of(context).textTheme.headlineSmall),
      const SizedBox(height: 8),
      Text(s.t('home.role', {'role': p.roleName(session.language)})),
      const SizedBox(height: 24),
      FutureBuilder(
        future: _stats,
        builder: (context, snap) {
          if (!snap.hasData) return const LinearProgressIndicator();
          return Wrap(spacing: 16, runSpacing: 16, children: [
            for (final e in snap.data!.entries)
              if (e.value != null)
                SizedBox(
                  width: e.key == 'home.outstanding' ? 300 : 180,
                  child: Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(s.t(e.key), style: Theme.of(context).textTheme.labelLarge),
                        const SizedBox(height: 8),
                        Ltr(e.key == 'home.outstanding' ? Fmt.money(e.value) : '${e.value}', style: Theme.of(context).textTheme.headlineMedium),
                      ]),
                    ),
                  ),
                ),
          ]);
        },
      ),
      const SizedBox(height: 24),
      FutureBuilder(
        future: _todo,
        builder: (context, snap) {
          final items = snap.data ?? [];
          if (items.isEmpty) return const SizedBox();
          return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(s.t('home.todo'), style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 8),
            Wrap(spacing: 16, runSpacing: 16, children: [
              for (final (k, n, icon) in items)
                SizedBox(
                  width: 220,
                  child: Card(
                    color: n > 0 ? Theme.of(context).colorScheme.tertiaryContainer : null,
                    child: ListTile(leading: Icon(icon), title: Text(s.t(k)), trailing: Ltr('$n', style: Theme.of(context).textTheme.titleLarge)),
                  ),
                ),
            ]),
            const SizedBox(height: 24),
          ]);
        },
      ),
      Card(
        color: Theme.of(context).colorScheme.surfaceContainerHighest,
        child: Padding(padding: const EdgeInsets.all(16), child: Text(s.t('home.phaseNote'))),
      ),
    ]);
  }
}

import 'package:material_ui/material_ui.dart';
import 'package:vital_core/vital_core.dart';

import '../ui.dart';
import 'more.dart';
import 'plan.dart';

/// Distributor's start screen: balance, credit, today's plan, and what needs attention.
class DistributorHome extends StatelessWidget {
  const DistributorHome({super.key});

  Future<Map<String, dynamic>> _load(BuildContext context) async {
    final api = context.api;
    final id = context.session.profile!.distributorId!;
    final r = await Future.wait([
      api.get('/distributors/$id'),
      api.get('/distributors/$id/ledger'),
      api.get('/deposit-plans'),
      api.get('/dispatches', {'status': 'dispatched', 'pageSize': 1}),
      api.get('/payments', {'status': 'submitted,received,deposited', 'pageSize': 1}),
      api.get('/orders', {'status': 'submitted,ready,part_dispatched', 'pageSize': 1}),
    ]);
    return {
      'dist': r[0],
      'balance': r[1]['closingBalance'],
      'plan': ((r[2]['lines'] as List).cast<Map<String, dynamic>>()).firstOrNull,
      'toReceive': r[3]['total'],
      'pendingPayments': r[4]['total'],
      'openOrders': r[5]['total'],
    };
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('field.title'))),
      body: Loaded<Map<String, dynamic>>(
        load: () => _load(context),
        builder: (context, d, reload) {
          final dist = d['dist'] as Map;
          final bal = d['balance'] as num;
          final plan = d['plan'] as Map<String, dynamic>?;
          Widget tile(String k, Object v, IconData icon, [VoidCallback? onTap]) => Card(
                child: ListTile(leading: Icon(icon), title: Text(s.t(k)), trailing: Ltr('$v', style: Theme.of(context).textTheme.titleLarge), onTap: onTap),
              );
          return ListView(padding: const EdgeInsets.all(12), children: [
            Text(distName(dist, lang), style: Theme.of(context).textTheme.titleLarge),
            gap(),
            Card(
              color: bal > 0 ? Colors.orange.shade50 : Colors.green.shade50,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(s.t(bal > 0 ? 'dhome.owes' : 'dhome.advance')),
                  Ltr(Fmt.money(bal.abs()), style: Theme.of(context).textTheme.headlineMedium),
                  if (dist['creditMode'] != 'off') Ltr('${s.t('dhome.limit')}: ${Fmt.money(dist['creditLimit'])}'),
                ]),
              ),
            ),
            if (plan != null)
              Card(
                child: ListTile(
                  leading: const Icon(Icons.today_outlined),
                  title: Text(s.t('plan.title')),
                  subtitle: Ltr('${Fmt.money(plan['plannedAmount'])} → ${Fmt.money((plan['deposited'] as num) + (plan['verified'] as num))}'),
                  trailing: Pill(s.t('plan.status.${plan['status']}'), statusColor(plan['status'])),
                  onTap: () async {
                    await context.push(PlanEditor(date: Fmt.apiDate(DateTime.now()), line: plan));
                    reload();
                  },
                ),
              ),
            tile('dhome.toReceive', d['toReceive'], Icons.local_shipping_outlined, () async {
              await context.push(const ReceiveScreen());
              reload();
            }),
            tile('dhome.openOrders', d['openOrders'], Icons.receipt_long_outlined),
            tile('dhome.pendingPayments', d['pendingPayments'], Icons.hourglass_top),
            ListTile(
              leading: const Icon(Icons.menu_book_outlined),
              title: Text(s.t('more.ledger')),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => context.push(LedgerScreen(distributorId: dist['id'], title: distName(dist, lang))),
            ),
          ]);
        },
      ),
    );
  }
}

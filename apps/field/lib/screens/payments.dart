import 'package:material_ui/material_ui.dart';
import 'package:vital_core/vital_core.dart';

import '../ui.dart';

const _methods = ['bank', 'jazzcash', 'easypaisa', 'online', 'cheque', 'cash'];

class PaymentsScreen extends StatelessWidget {
  const PaymentsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final key = GlobalKey<LoadedState<List<Map<String, dynamic>>>>();
    return Scaffold(
      appBar: AppBar(title: Text(s.t('tab.payments'))),
      floatingActionButton: context.session.can('payments.create')
          ? FloatingActionButton.extended(
              onPressed: () async {
                await context.push(const PaymentForm());
                key.currentState?.reload();
              },
              icon: const Icon(Icons.add),
              label: Text(s.t('payment.new')),
            )
          : null,
      body: Loaded<List<Map<String, dynamic>>>(
        key: key,
        load: () async => ((await context.api.get('/payments', {'pageSize': 100}))['items'] as List).cast(),
        builder: (context, items, _) => items.isEmpty
            ? const Empty()
            : ListView.separated(
                padding: const EdgeInsets.only(bottom: 88),
                itemCount: items.length,
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (context, i) {
                  final p = items[i];
                  return ListTile(
                    title: Text('${distName(p['distributor'], lang)}\n${s.t('method.${p['method']}')}'),
                    isThreeLine: true,
                    subtitle: Ltr('${p['paymentNo']} · ${Fmt.date(p['paymentDate'])}${p['reference'] != null ? ' · ${p['reference']}' : ''}'),
                    trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                      Ltr(Fmt.money(p['amount']), style: const TextStyle(fontWeight: FontWeight.bold)),
                      Pill(s.t('status.${p['status']}'), statusColor(p['status'])),
                    ]),
                  );
                },
              ),
      ),
    );
  }
}

/// Record a deposit with a photo of the slip or screenshot.
class PaymentForm extends StatefulWidget {
  const PaymentForm({super.key});
  @override
  State<PaymentForm> createState() => _PaymentFormState();
}

class _PaymentFormState extends State<PaymentForm> {
  List<Map<String, dynamic>> _dists = [];
  String? _dist;
  String _method = 'bank';
  final _amount = TextEditingController();
  final _bank = TextEditingController();
  final _ref = TextEditingController();
  String? _chequeDate;
  String? _photo;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    context.cache.distributors().then((d) {
      if (mounted) setState(() => (_dists = d, _dist = d.length == 1 ? d.first['id'] as String : null));
    });
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    final r = await context.guard(() => context.api.post('/payments', {
          'distributorId': _dist,
          'method': _method,
          'amount': num.tryParse(_amount.text.trim()),
          if (_bank.text.trim().isNotEmpty) 'bankName': _bank.text.trim(),
          if (_ref.text.trim().isNotEmpty) 'reference': _ref.text.trim(),
          'chequeDate': ?_chequeDate,
          'proofFileId': ?_photo,
        }), success: context.tr('common.saved'));
    if (!mounted) return;
    setState(() => _busy = false);
    if (r != null) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    return Scaffold(
      appBar: AppBar(title: Text(s.t('payment.new'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        if (_dists.length != 1)
          DropdownButtonFormField<String>(
            initialValue: _dist,
            isExpanded: true,
            decoration: deco(s.t('shop.distributor')),
            items: [for (final d in _dists) DropdownMenuItem(value: d['id'] as String, child: Text(distName(d, lang), overflow: TextOverflow.ellipsis))],
            onChanged: (v) => setState(() => _dist = v),
          ),
        gap(),
        Wrap(spacing: 8, runSpacing: 4, children: [
          for (final m in _methods) ChoiceChip(label: Text(s.t('method.$m')), selected: _method == m, onSelected: (_) => setState(() => _method = m)),
        ]),
        gap(),
        TextField(controller: _amount, keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: deco(s.t('money.amount')), style: const TextStyle(fontSize: 22)),
        gap(),
        if (_method != 'cash') ...[
          TextField(controller: _ref, textDirection: TextDirection.ltr, decoration: deco(s.t('payment.reference'))),
          gap(),
        ],
        if (['bank', 'cheque', 'online'].contains(_method)) ...[TextField(controller: _bank, decoration: deco(s.t('payment.bank'))), gap()],
        if (_method == 'cheque')
          OutlinedButton.icon(
            onPressed: () async {
              final d = await showDatePicker(context: context, firstDate: DateTime.now().subtract(const Duration(days: 30)), lastDate: DateTime.now().add(const Duration(days: 180)));
              if (d != null) setState(() => _chequeDate = Fmt.apiDate(d));
            },
            icon: const Icon(Icons.event),
            label: Text(_chequeDate == null ? s.t('payment.chequeDate') : Fmt.date(_chequeDate)),
          ),
        if (_method != 'cash') ...[
          gap(),
          SizedBox(
            height: 56,
            child: OutlinedButton.icon(
              onPressed: () async {
                final id = await takePhoto(context);
                if (id != null) setState(() => _photo = id);
              },
              icon: Icon(_photo == null ? Icons.photo_camera : Icons.check_circle, color: _photo == null ? null : Colors.green),
              label: Text(_photo == null ? s.t('payment.proof') : s.t('photo.attached')),
            ),
          ),
        ],
        gap(24),
        SizedBox(height: 52, child: FilledButton(onPressed: _busy || _dist == null ? null : _save, child: Text(s.t('common.save')))),
      ]),
    );
  }
}

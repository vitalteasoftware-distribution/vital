import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../ui.dart';
import 'images.dart';
import 'store.dart';

String _m(int paisa) => Fmt.money(paisa / 100, symbol: false);

/// Quantities chosen for one product.
class Qty {
  Qty([this.outer = 0, this.inner = 0]);
  int outer, inner;
  bool get isEmpty => outer == 0 && inner == 0;
}

String qtyLabel(S s, Map p, Qty q) => [
      if (q.outer > 0) '${q.outer} ${s.t('pick.ctn')}',
      if (q.inner > 0) '${q.inner} ${s.t('unit.${p['innerUnit']}')}',
    ].join(' + ');

/// Big number pad: the salesman types how many.
Future<int?> askQty(BuildContext context, {required String title, required Widget leading, int initial = 0, String? hint}) {
  final s = S.of(context.session.language);
  var text = initial == 0 ? '' : '$initial';
  return showModalBottomSheet<int>(
    context: context,
    isScrollControlled: true,
    builder: (c) => StatefulBuilder(
      builder: (c, set) {
        Widget key(String k, {VoidCallback? onTap, Widget? child, Color? color}) => Expanded(
              child: Padding(
                padding: const EdgeInsets.all(4),
                child: SizedBox(
                  height: 60,
                  child: FilledButton.tonal(
                    style: FilledButton.styleFrom(backgroundColor: color, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
                    onPressed: onTap ?? () => set(() => text = (text + k).replaceFirst(RegExp(r'^0+(?=\d)'), '').substring(0, (text + k).length.clamp(0, 5))),
                    child: child ?? Text(k, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.bold)),
                  ),
                ),
              ),
            );
        final n = int.tryParse(text) ?? 0;
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Row(children: [
                leading,
                const SizedBox(width: 12),
                Expanded(child: Text(title, style: Theme.of(c).textTheme.titleMedium)),
              ]),
              if (hint != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text(hint, style: const TextStyle(color: Colors.grey))),
              Container(
                margin: const EdgeInsets.symmetric(vertical: 10),
                padding: const EdgeInsets.symmetric(vertical: 8),
                width: double.infinity,
                decoration: BoxDecoration(border: Border.all(color: Theme.of(c).colorScheme.primary, width: 2), borderRadius: BorderRadius.circular(12)),
                child: Text(text.isEmpty ? '0' : text, textAlign: TextAlign.center, textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 40, fontWeight: FontWeight.w900)),
              ),
              Directionality(
                textDirection: TextDirection.ltr,
                child: Column(children: [
                  for (final row in [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']]) Row(children: [for (final k in row) key(k)]),
                  Row(children: [
                    key('del', onTap: () => set(() => text = text.isEmpty ? '' : text.substring(0, text.length - 1)), child: const Icon(Icons.backspace_outlined)),
                    key('0'),
                    key('ok', onTap: () => Navigator.pop(c, n), color: Theme.of(c).colorScheme.primary, child: const Icon(Icons.check, color: Colors.white, size: 30)),
                  ]),
                ]),
              ),
              TextButton(onPressed: () => Navigator.pop(c), child: Text(s.t('common.cancel'))),
            ]),
          ),
        );
      },
    ),
  );
}

/// Tap a photo → choose CTN or Loose → type the quantity. Returns the new quantities, or null when cancelled.
Future<Qty?> pickUnitAndQty(BuildContext context, Map p, Qty current, {bool showVehicle = false, bool allowCtn = true}) async {
  final s = S.of(context.session.language);
  final lang = context.session.language;
  final st = context.read<SalesmanStore>();
  final per = (p['innerPerOuter'] as num).toInt();
  final onV = st.vehicleQty(p['id']);
  final unit = await showModalBottomSheet<String>(
    context: context,
    builder: (c) {
      Widget choice(String key, String title, String sub, IconData icon, int have) => Expanded(
            child: Padding(
              padding: const EdgeInsets.all(6),
              child: InkWell(
                borderRadius: BorderRadius.circular(16),
                onTap: () => Navigator.pop(c, key),
                child: Ink(
                  padding: const EdgeInsets.symmetric(vertical: 18, horizontal: 8),
                  decoration: BoxDecoration(
                    color: Theme.of(c).colorScheme.primaryContainer,
                    borderRadius: BorderRadius.circular(16),
                    border: have > 0 ? Border.all(color: Theme.of(c).colorScheme.primary, width: 2) : null,
                  ),
                  child: Column(children: [
                    Icon(icon, size: 40, color: Theme.of(c).colorScheme.primary),
                    const SizedBox(height: 6),
                    Text(title, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
                    Text(sub, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12)),
                    if (have > 0) Padding(padding: const EdgeInsets.only(top: 4), child: Pill('$have', Theme.of(c).colorScheme.primary)),
                  ]),
                ),
              ),
            ),
          );
      return SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Row(children: [
              ProductPhoto(product: p, size: 72),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(nameOf(p, lang), style: Theme.of(c).textTheme.titleMedium),
                  if (showVehicle) Text(s.t('bill.onVehicle', {'q': _vq(s, p, onV)}), style: TextStyle(color: onV > 0 ? Colors.green.shade700 : Colors.red)),
                ]),
              ),
            ]),
            const SizedBox(height: 8),
            Row(children: [
              if (allowCtn) choice('ctn', s.t('pick.ctn'), '$per ${s.t('unit.${p['innerUnit']}')}\nRs ${Fmt.money(p['priceOuter'], symbol: false)}', Icons.inventory_2, current.outer),
              choice('loose', s.t('pick.loose'), '1 ${s.t('unit.${p['innerUnit']}')}\nRs ${Fmt.money(p['priceInner'], symbol: false)}', Icons.local_mall, current.inner),
            ]),
            if (!current.isEmpty) TextButton.icon(onPressed: () => Navigator.pop(c, 'remove'), icon: const Icon(Icons.delete_outline, color: Colors.red), label: Text(s.t('common.remove'), style: const TextStyle(color: Colors.red))),
          ]),
        ),
      );
    },
  );
  if (unit == null || !context.mounted) return null;
  if (unit == 'remove') return Qty();
  final ctn = unit == 'ctn';
  final n = await askQty(
    context,
    title: '${nameOf(p, lang)} · ${ctn ? s.t('pick.ctn') : s.t('pick.loose')}',
    leading: ProductPhoto(product: p, size: 48, showSize: false),
    initial: ctn ? current.outer : current.inner,
    hint: ctn ? '1 ${s.t('pick.ctn')} = $per ${s.t('unit.${p['innerUnit']}')}' : null,
  );
  if (n == null) return null;
  return ctn ? Qty(n, current.inner) : Qty(current.outer, n);
}

String _vq(S s, Map p, int q) {
  final per = (p['innerPerOuter'] as num).toInt();
  final o = q ~/ per, i = q % per;
  return [if (o != 0) '$o ${s.t('pick.ctn')}', if (i != 0 || o == 0) '$i ${s.t('unit.${p['innerUnit']}')}'].join(' + ');
}

/// Grid of product photos. Tapping one asks CTN or Loose, then the quantity.
/// Returns the chosen quantities by product id when the salesman taps Done.
class ProductGridScreen extends StatefulWidget {
  const ProductGridScreen({super.key, required this.title, required this.initial, this.vanSale = false, this.looseOnly = false});
  final String title;
  final Map<String, Qty> initial;
  final bool vanSale;
  final bool looseOnly;
  @override
  State<ProductGridScreen> createState() => _ProductGridScreenState();
}

class _ProductGridScreenState extends State<ProductGridScreen> {
  late final Map<String, Qty> _q = {for (final e in widget.initial.entries) e.key: Qty(e.value.outer, e.value.inner)};
  String _search = '';
  // Van sale opens with what is on the vehicle; the chip shows everything.
  late bool _onVehicle = widget.vanSale;

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.lang;
    final st = context.watch<SalesmanStore>();
    var products = st.products.where((p) => _search.isEmpty || '${p['nameEn']} ${p['nameUr'] ?? ''} ${p['code']}'.toLowerCase().contains(_search.toLowerCase())).toList();
    if (_onVehicle) products = products.where((p) => st.vehicleQty(p['id']) > 0).toList();
    final chosen = _q.entries.where((e) => !e.value.isEmpty).toList();
    final total = chosen.fold<int>(0, (a, e) {
      final p = st.product(e.key);
      return p == null ? a : a + e.value.outer * toPaisaD(p['priceOuter']) + e.value.inner * toPaisaD(p['priceInner']);
    });
    return Scaffold(
      appBar: AppBar(title: Text(widget.title)),
      body: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(8, 8, 8, 0),
          child: Row(children: [
            Expanded(child: TextField(decoration: deco(s.t('pick.search')).copyWith(prefixIcon: const Icon(Icons.search), isDense: true), onChanged: (v) => setState(() => _search = v.trim()))),
            if (widget.vanSale) ...[
              const SizedBox(width: 6),
              FilterChip(label: Text(s.t('pick.onVehicle')), selected: _onVehicle, onSelected: (v) => setState(() => _onVehicle = v)),
            ],
          ]),
        ),
        Expanded(
          child: GridView.builder(
            padding: const EdgeInsets.all(8),
            gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(maxCrossAxisExtent: 140, childAspectRatio: 0.62, crossAxisSpacing: 6, mainAxisSpacing: 6),
            itemCount: products.length,
            itemBuilder: (context, i) {
              final p = products[i];
              final q = _q[p['id']] ?? Qty();
              final onV = st.vehicleQty(p['id']);
              return Material(
                color: q.isEmpty ? Theme.of(context).colorScheme.surfaceContainerLow : Theme.of(context).colorScheme.primaryContainer,
                borderRadius: BorderRadius.circular(12),
                child: InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: () async {
                    final r = await pickUnitAndQty(context, p, q, showVehicle: widget.vanSale, allowCtn: !widget.looseOnly);
                    if (r != null) setState(() => _q[p['id']] = r);
                  },
                  child: Padding(
                    padding: const EdgeInsets.all(6),
                    child: Column(children: [
                      Expanded(child: Center(child: ProductPhoto(product: p, size: 110))),
                      const SizedBox(height: 4),
                      Text(nameOf(p, lang), maxLines: 2, textAlign: TextAlign.center, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, height: 1.15)),
                      Ltr('Rs ${Fmt.money(p['priceInner'], symbol: false)}', style: const TextStyle(fontSize: 11, color: Colors.grey)),
                      if (widget.vanSale) Text(_vq(s, p, onV), style: TextStyle(fontSize: 10.5, color: onV > 0 ? Colors.green.shade700 : Colors.red.shade400)),
                      if (!q.isEmpty)
                        Container(
                          margin: const EdgeInsets.only(top: 3),
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(color: Theme.of(context).colorScheme.primary, borderRadius: BorderRadius.circular(10)),
                          child: Text(qtyLabel(s, p, q), style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold)),
                        ),
                    ]),
                  ),
                ),
              );
            },
          ),
        ),
      ]),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(10),
          child: FilledButton(
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
            onPressed: () => Navigator.pop(context, _q),
            child: Text(chosen.isEmpty ? s.t('pick.done') : '${s.t('pick.done')} · ${s.t('pick.items', {'n': chosen.length})} · Rs ${_m(total)}', style: const TextStyle(fontSize: 16)),
          ),
        ),
      ),
    );
  }
}

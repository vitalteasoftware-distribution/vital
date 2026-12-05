import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:vital_core/vital_core.dart';

import '../widgets/common.dart';
import '../widgets/form_dialog.dart';
import '../widgets/paged_table.dart';
import '../widgets/phase2.dart';
import 'package:flutter/foundation.dart';

class ProductsScreen extends StatefulWidget {
  const ProductsScreen({super.key});
  @override
  State<ProductsScreen> createState() => _ProductsScreenState();
}

class _ProductsScreenState extends State<ProductsScreen> {
  final _table = GlobalKey<PagedTableState>();

  Future<void> _edit([Map<String, dynamic>? row]) async {
    final s = context.sRead;
    final code = TextEditingController(text: row?['code']);
    final en = TextEditingController(text: row?['nameEn']);
    final ur = TextEditingController(text: row?['nameUr']);
    final per = TextEditingController(text: row?['innerPerOuter']?.toString());
    final weight = TextEditingController(text: row?['innerWeightG']?.toString());
    final barcode = TextEditingController(text: row?['barcode']);
    final sort = TextEditingController(text: '${row?['sortOrder'] ?? 0}');
    String outer = row?['outerUnit'] ?? 'carton';
    String inner = row?['innerUnit'] ?? 'pack';
    var active = row?['active'] as bool? ?? true;
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: s.t(row == null ? 'product.add' : 'product.edit'),
        fields: (c, set) {
          final kg = (parseNum(per) ?? 0) * (parseNum(weight) ?? 0) / 1000;
          return [
            pair(textField(c, code, s.t('common.code'), required: true, ltr: true), textField(c, barcode, s.t('product.barcode'), ltr: true)),
            textField(c, en, s.t('common.nameEn'), required: true),
            textField(c, ur, s.t('common.nameUr')),
            pair(
              dropdown<String>(s.t('product.outer'), outer, {'carton': s.t('unit.carton'), 'bag': s.t('unit.bag')}, (v) => set(() {
                    outer = v!;
                    inner = outer == 'bag' ? 'sachet' : 'pack';
                  })),
              dropdown<String>(s.t('product.inner'), inner, {'pack': s.t('unit.pack'), 'sachet': s.t('unit.sachet'), 'bundle': s.t('unit.bundle')}, (v) => inner = v!),
            ),
            Focus(
              onFocusChange: (_) => set(() {}),
              child: pair(textField(c, per, s.t('product.perOuter'), required: true, number: true, integer: true),
                  textField(c, weight, s.t('product.weight'), required: true, number: true)),
            ),
            Align(alignment: AlignmentDirectional.centerStart, child: Text('${s.t('product.kgPerOuter')}: ${kg.toStringAsFixed(3)}')),
            pair(textField(c, sort, s.t('product.sort'), number: true, integer: true),
                SwitchListTile(title: Text(s.t('common.active')), value: active, onChanged: (v) => set(() => active = v))),
          ];
        },
        save: () async {
          final body = {
            'code': code.text.trim(),
            'nameEn': en.text.trim(),
            'nameUr': textOrNull(ur),
            'outerUnit': outer,
            'innerUnit': inner,
            'innerPerOuter': parseNum(per),
            'innerWeightG': parseNum(weight),
            'barcode': textOrNull(barcode),
            'sortOrder': parseNum(sort) ?? 0,
            'active': active,
          };
          final r = await context.guard(() => row == null ? context.api.post('/products', body) : context.api.patch('/products/${row['id']}', body));
          return r != null;
        },
      ),
    );
    if (ok == true) _table.currentState?.reload();
  }

  Future<void> _price(Map<String, dynamic> row) async {
    final s = context.sRead;
    final lang = context.session.language;
    final cur = row['price'] as Map?;
    final dist = TextEditingController(text: cur?['distributorPrice']?.toString());
    final outer = TextEditingController(text: cur?['shopPriceOuter']?.toString());
    final inner = TextEditingController(text: cur?['shopPriceInner']?.toString());
    final mrp = TextEditingController(text: cur?['mrpInner']?.toString());
    final note = TextEditingController();
    String? from = Fmt.apiDate(DateTime.now().add(const Duration(days: 1)));
    final history = (await context.guard(() => context.api.get('/products/${row['id']}/prices')) as List?)?.cast<Map>() ?? [];
    if (!mounted) return;
    final ok = await FormDialog.show(
      context,
      FormDialog(
        title: '${s.t('price.set')} · ${nameOf(row, lang)}',
        width: 640,
        fields: (c, set) => [
          Text(s.t('price.neverEdited'), style: Theme.of(c).textTheme.bodySmall),
          DateField(label: s.t('price.from'), value: from, required: true, onChanged: (v) => set(() => from = v)),
          pair(textField(c, dist, s.t('price.distributor'), required: true, number: true),
              textField(c, outer, s.t('price.shopOuter'), required: true, number: true)),
          pair(textField(c, inner, s.t('price.shopInner'), required: true, number: true), textField(c, mrp, s.t('price.mrp'), number: true)),
          textField(c, note, s.t('price.note')),
          if (history.isNotEmpty) ...[
            Align(alignment: AlignmentDirectional.centerStart, child: Text(s.t('price.history'), style: Theme.of(c).textTheme.titleSmall)),
            DataTable(columns: [
              DataColumn(label: Text(s.t('price.from'))),
              DataColumn(label: Text(s.t('price.distributor')), numeric: true),
              DataColumn(label: Text(s.t('price.shopOuter')), numeric: true),
              DataColumn(label: Text(s.t('price.shopInner')), numeric: true),
            ], rows: [
              for (final h in history)
                DataRow(cells: [
                  DataCell(Ltr(Fmt.date(h['effectiveFrom']))),
                  DataCell(Ltr(Fmt.money(h['distributorPrice'], symbol: false))),
                  DataCell(Ltr(Fmt.money(h['shopPriceOuter'], symbol: false))),
                  DataCell(Ltr(Fmt.money(h['shopPriceInner'], symbol: false))),
                ]),
            ]),
          ],
        ],
        save: () async {
          final r = await context.guard(() => context.api.post('/products/${row['id']}/prices', {
                'effectiveFrom': from,
                'distributorPrice': parseNum(dist),
                'shopPriceOuter': parseNum(outer),
                'shopPriceInner': parseNum(inner),
                'mrpInner': parseNum(mrp),
                if (textOrNull(note) != null) 'note': textOrNull(note),
              }));
          return r != null;
        },
      ),
    );
    if (ok == true) _table.currentState?.reload();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.s;
    final lang = context.watch<SessionController>().language;
    final session = context.session;
    String unit(Map r) => '${s.t('unit.${r['outerUnit']}')} = ${r['innerPerOuter']} × ${s.t('unit.${r['innerUnit']}')}';
    String price(Map r, String k) => r['price'] == null ? '—' : Fmt.money(r['price'][k], symbol: false);
    return Column(children: [
      PageHeader(title: s.t('nav.products'), actions: [
        if (session.can('products.manage')) FilledButton.icon(onPressed: () => _edit(), icon: const Icon(Icons.add), label: Text(s.t('product.add'))),
      ]),
      Expanded(
        child: PagedTable(
          key: _table,
          load: (p, ps, q) => context.api.get('/products', {'page': p, 'pageSize': ps, 'q': q}),
          onTap: session.can('products.manage') ? _edit : null,
          columns: [
            Col(s.t('product.photo'), (r) => ProductThumb(fileId: r['imageFileId'])),
            Col(s.t('common.code'), (r) => Ltr(r['code'])),
            Col(s.t('common.name'), (r) => Text(nameOf(r, lang))),
            Col(s.t('product.packing'), (r) => Text('${unit(r)} × ${r['innerWeightG']}g')),
            Col(s.t('product.kgShort'), (r) => Ltr('${r['kgPerOuter']}'), numeric: true),
            Col(s.t('price.distributorShort'), (r) => Ltr(price(r, 'distributorPrice')), numeric: true),
            Col(s.t('price.shopOuterShort'), (r) => Ltr(price(r, 'shopPriceOuter')), numeric: true),
            Col(s.t('price.shopInnerShort'), (r) => Ltr(price(r, 'shopPriceInner')), numeric: true),
            Col(s.t('common.status'), (r) => StatusChip(s.t(r['active'] == true ? 'common.active' : 'common.inactive'),
                color: r['active'] == true ? Colors.green : Colors.grey)),
            if (session.can('products.manage'))
              Col('', (r) => IconButton(
                    tooltip: s.t(r['imageFileId'] == null ? 'product.photoAdd' : 'product.photoChange'),
                    onPressed: () async {
                      final id = await pickAndUpload(context);
                      if (id == null || !context.mounted) return;
                      final ok = await context.guard(() => context.api.patch('/products/${r['id']}', {'imageFileId': id}));
                      if (ok != null) _table.currentState?.reload();
                    },
                    icon: const Icon(Icons.add_photo_alternate_outlined),
                  )),
            if (session.can('prices.manage'))
              Col('', (r) => IconButton(tooltip: s.t('price.set'), onPressed: () => _price(r), icon: const Icon(Icons.price_change_outlined))),
          ],
        ),
      ),
    ]);
  }
}


/// Small product photo for tables (loaded once per session).
class ProductThumb extends StatelessWidget {
  const ProductThumb({super.key, required this.fileId, this.size = 40});
  final String? fileId;
  final double size;
  static final Map<String, Future<Uint8List>> _cache = {};

  @override
  Widget build(BuildContext context) {
    final id = fileId;
    if (id == null) return SizedBox(width: size, height: size, child: const Icon(Icons.image_not_supported_outlined, color: Colors.grey));
    return SizedBox(
      width: size,
      height: size,
      child: FutureBuilder<Uint8List>(
        future: _cache[id] ??= context.api.getBytes('/files/$id'),
        builder: (context, snap) => snap.hasData ? Image.memory(snap.data!, fit: BoxFit.contain) : const SizedBox(),
      ),
    );
  }
}

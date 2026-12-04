import 'package:material_ui/material_ui.dart';
import 'package:vital_core/vital_core.dart';

import 'print_preview.dart';

/// Company details shown on printed documents (from Settings → company.profile).
class Company {
  Company(this.json);
  final Map json;
  String name(String lang) => (lang == 'ur' ? json['nameUr'] : json['nameEn']) as String? ?? 'Vital Tea';
  String footer(String lang) => (lang == 'ur' ? json['receiptFooterUr'] : json['receiptFooterEn']) as String? ?? '';
  String get contact => [json['phone'], json['address']].where((x) => x is String && x.isNotEmpty).join(' · ');
}

String _n(Map m, String lang, String en, String ur) => lang == 'ur' && (m[ur] ?? '').toString().isNotEmpty ? '${m[ur]}' : '${m[en] ?? ''}';
String _money(num? v) => Fmt.money(v, symbol: false);
const _perPage = 22;

/// Sales invoice for a dispatch (company -> distributor).
PageBuilder invoicePages(Company c, Map d) => (s, lang) {
      final lines = (d['lines'] as List).cast<Map>();
      final pages = paginate(lines, _perPage);
      final dist = d['distributor'] as Map;
      return [
        for (final (i, chunk) in pages.indexed)
          Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Doc.header(c.name(lang), s.t('dispatch.invoice'), [
              (s.t('dispatch.invoice'), d['invoiceNo']),
              (s.t('common.date'), Fmt.date(d['dispatchDate'])),
              (s.t('order.no'), d['orderNo']),
              (s.t('dispatch.gatePass'), d['gatePassNo']),
            ]),
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(child: Doc.block(s.t('dispatch.billTo'), ['${dist['code']} · ${_n(dist, lang, 'businessName', 'businessNameUr')}', dist['ownerName'] ?? '', dist['phone'] ?? '', dist['address'] ?? ''])),
              Expanded(child: Doc.block(s.t('common.depot'), [_n(d['depot'], lang, 'nameEn', 'nameUr'), c.contact])),
            ]),
            const SizedBox(height: 8),
            Doc.table(
              [('#', 1, true), (s.t('qty.product'), 7, false), (s.t('qty.batch'), 3, false), (s.t('qty.outer'), 2, true), (s.t('qty.kg'), 2, true), (s.t('money.rate'), 3, true), (s.t('money.discount'), 3, true), (s.t('money.net'), 3, true)],
              [
                for (final (j, l) in chunk.indexed)
                  [
                    '${i * _perPage + j + 1}',
                    '${l['productCode']} ${_n(l, lang, 'productName', 'productNameUr')}${l['isFree'] == true ? ' (${s.t('common.free')})' : ''}',
                    '${l['batchNo']}',
                    '${l['qtyOuter']}',
                    (l['kg'] as num).toStringAsFixed(2),
                    _money(l['unitPrice']),
                    _money(l['discount']),
                    _money(l['net']),
                  ],
              ],
              footer: i == pages.length - 1 ? ['', s.t('common.total'), '', '${d['totalOuter']}', (d['totalKg'] as num).toStringAsFixed(2), '', _money(d['discount']), _money(d['net'])] : null,
            ),
            const SizedBox(height: 10),
            if (i == pages.length - 1)
              Doc.totals([
                (s.t('money.gross'), _money(d['gross'])),
                (s.t('money.discount'), _money(d['discount'])),
                (s.t('money.net'), 'Rs ${_money(d['net'])}'),
              ]),
            const Spacer(),
            if (i == pages.length - 1) Text(s.t('dispatch.signatures')),
            const SizedBox(height: 8),
            Doc.footer(c.footer(lang), i + 1, pages.length),
          ]),
      ];
    };

/// Gate pass: what leaves the depot, without prices.
PageBuilder gatePassPages(Company c, Map d) => (s, lang) {
      final lines = (d['lines'] as List).cast<Map>();
      final pages = paginate(lines, _perPage);
      final dist = d['distributor'] as Map;
      return [
        for (final (i, chunk) in pages.indexed)
          Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Doc.header(c.name(lang), s.t('dispatch.gatePass'), [
              (s.t('dispatch.gatePass'), d['gatePassNo']),
              (s.t('dispatch.invoice'), d['invoiceNo']),
              (s.t('common.date'), Fmt.date(d['dispatchDate'])),
              (s.t('common.vehicle'), d['vehicleNo'] ?? ''),
              (s.t('common.driver'), d['driverName'] ?? ''),
            ]),
            Doc.block(s.t('dispatch.billTo'), ['${dist['code']} · ${_n(dist, lang, 'businessName', 'businessNameUr')}', dist['address'] ?? '']),
            const SizedBox(height: 8),
            Doc.table(
              [('#', 1, true), (s.t('qty.product'), 8, false), (s.t('qty.batch'), 3, false), (s.t('qty.expiry'), 3, false), (s.t('qty.outer'), 2, true), (s.t('qty.kg'), 2, true)],
              [
                for (final (j, l) in chunk.indexed)
                  ['${i * _perPage + j + 1}', '${l['productCode']} ${_n(l, lang, 'productName', 'productNameUr')}', '${l['batchNo']}', Fmt.date(l['expiryDate']), '${l['qtyOuter']}', (l['kg'] as num).toStringAsFixed(2)],
              ],
              footer: i == pages.length - 1 ? ['', s.t('common.total'), '', '', '${d['totalOuter']}', (d['totalKg'] as num).toStringAsFixed(2)] : null,
            ),
            const Spacer(),
            if (i == pages.length - 1) Text(s.t('dispatch.signatures')),
            const SizedBox(height: 8),
            Doc.footer(c.footer(lang), i + 1, pages.length),
          ]),
      ];
    };

/// Loading list: products totalled for the loader (no batches, no prices).
PageBuilder loadingListPages(Company c, Map d) => (s, lang) {
      final totals = <String, Map<String, dynamic>>{};
      for (final l in (d['lines'] as List).cast<Map>()) {
        final t = totals.putIfAbsent(l['productId'], () => {...l, 'qtyOuter': 0, 'kg': 0.0});
        t['qtyOuter'] += l['qtyOuter'];
        t['kg'] += l['kg'];
      }
      final rows = totals.values.toList();
      return [
        Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Doc.header(c.name(lang), s.t('dispatch.loadingList'), [
            (s.t('dispatch.invoice'), d['invoiceNo']),
            (s.t('common.date'), Fmt.date(d['dispatchDate'])),
            (s.t('common.vehicle'), d['vehicleNo'] ?? ''),
            (s.t('shop.distributor'), (d['distributor'] as Map)['code']),
          ]),
          Doc.table(
            [(s.t('qty.product'), 8, false), (s.t('qty.outer'), 2, true), (s.t('qty.kg'), 2, true), ('✓', 1, false)],
            [for (final l in rows) ['${l['productCode']} ${_n(l, lang, 'productName', 'productNameUr')}', '${l['qtyOuter']}', (l['kg'] as num).toStringAsFixed(2), '']],
            footer: [s.t('common.total'), '${d['totalOuter']}', (d['totalKg'] as num).toStringAsFixed(2), ''],
          ),
          const Spacer(),
          Doc.footer(c.footer(lang), 1, 1),
        ]),
      ];
    };

/// Receipt for a verified/cleared payment.
PageBuilder paymentReceiptPages(Company c, Map p) => (s, lang) => [
      Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Doc.header(c.name(lang), s.t('payment.receipt'), [
          (s.t('payment.receipt'), p['paymentNo']),
          (s.t('common.date'), Fmt.date(p['paymentDate'])),
          (s.t('common.status'), s.t('status.${p['status']}')),
        ]),
        Doc.block(s.t('dispatch.billTo'), ['${p['distributor']['code']} · ${_n(p['distributor'], lang, 'businessName', 'businessNameUr')}']),
        const SizedBox(height: 12),
        Doc.table([(s.t('payment.method'), 3, false), (s.t('payment.reference'), 4, false), (s.t('payment.bank'), 3, false), (s.t('money.amount'), 3, true)], [
          [s.t('method.${p['method']}'), p['reference'] ?? '', p['bankName'] ?? '', _money(p['amount'])],
        ]),
        const SizedBox(height: 12),
        Doc.totals([(s.t('common.total'), 'Rs ${_money(p['amount'])}')]),
        const Spacer(),
        Doc.footer(c.footer(lang), 1, 1),
      ]),
    ];

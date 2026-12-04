/// Shop bill pricing, an exact copy of the server's formula (backend/src/modules/field/pricing.ts
/// and schemes evaluateSchemes) so the receipt printed offline matches what the server stores.
/// All money in integer paisa. Trade scheme quantities are in packs/sachets.
library;

class PriceInfo {
  const PriceInfo(this.innerPerOuter, this.priceOuter, this.priceInner);
  final int innerPerOuter;
  final int priceOuter;
  final int priceInner;
}

class SchemeDef {
  const SchemeDef({required this.id, required this.code, required this.type, required this.rule, required this.combinable, required this.productIds});
  final String id;
  final String code;
  final String type; // free_goods | percent | flat_per_outer | order_percent
  final Map<String, dynamic> rule;
  final bool combinable;
  final List<String> productIds;

  factory SchemeDef.fromJson(Map j) => SchemeDef(
        id: j['id'],
        code: j['code'],
        type: j['type'],
        rule: (j['rule'] as Map).cast<String, dynamic>(),
        combinable: j['combinable'] == true,
        productIds: (j['productIds'] as List).cast<String>(),
      );
}

class LineIn {
  const LineIn(this.productId, this.qtyOuter, this.qtyInner);
  final String productId;
  final int qtyOuter;
  final int qtyInner;
}

class Disc {
  const Disc({this.percent, this.amount});
  final num? percent;
  final num? amount; // rupees
}

class PricedLine {
  PricedLine({
    required this.productId,
    required this.qtyOuter,
    required this.qtyInner,
    required this.qtyTotal,
    required this.priceOuter,
    required this.priceInner,
    required this.gross,
    required this.schemeDiscount,
    required this.isFree,
    this.schemeId,
  });
  final String productId;
  final int qtyOuter, qtyInner, qtyTotal, priceOuter, priceInner, gross, schemeDiscount;
  final bool isFree;
  final String? schemeId;
}

class PricedBill {
  PricedBill(this.lines, this.gross, this.schemeDiscount, this.schemes, this.zmSoDiscount, this.distDiscount, this.net);
  final List<PricedLine> lines;
  final int gross, schemeDiscount, zmSoDiscount, distDiscount, net;
  final List<(String code, int benefit)> schemes;
}

/// JavaScript Math.round (halves round up, also for negatives).
int jsRound(num v) => (v + 0.5).floor();

int _discountOf(int base, Disc? d) {
  if (d == null) return 0;
  final v = d.percent != null ? jsRound(base * d.percent! / 100) : jsRound((d.amount ?? 0) * 100);
  return v < 0 ? 0 : (v > base ? base : v);
}

class _Unit {
  _Unit(this.productId, this.qty, this.unitPrice);
  final String productId;
  final int qty;
  final int unitPrice;
}

/// Same rules as the server: all combinable schemes apply together; a non-combinable one applies
/// alone only when it gives more than all combinable ones together.
({List<int> lineDiscounts, List<(String productId, int qty, String schemeId)> free, List<(String, int)> applied}) _schemes(
    List<SchemeDef> schemes, List<_Unit> lines, int Function(String) freeUnitPrice) {
  final results = <({SchemeDef s, List<int> disc, List<(String, int, String)> free, int benefit})>[];
  for (final s in schemes) {
    final disc = List<int>.filled(lines.length, 0);
    final free = <(String, int, String)>[];
    var benefit = 0;
    bool qualifies(_Unit l) => s.productIds.isEmpty || s.productIds.contains(l.productId);
    final r = s.rule;
    if (s.type == 'free_goods') {
      for (final l in lines) {
        if (!qualifies(l)) continue;
        final q = (l.qty ~/ (r['buyQty'] as num).toInt()) * (r['freeQty'] as num).toInt();
        if (q > 0) {
          final pid = (r['freeProductId'] as String?)?.isNotEmpty == true ? r['freeProductId'] as String : l.productId;
          free.add((pid, q, s.id));
          benefit += q * freeUnitPrice(pid);
        }
      }
    } else if (s.type == 'percent') {
      for (var i = 0; i < lines.length; i++) {
        if (qualifies(lines[i])) disc[i] = jsRound(lines[i].qty * lines[i].unitPrice * (r['percent'] as num) / 100);
      }
    } else if (s.type == 'flat_per_outer') {
      for (var i = 0; i < lines.length; i++) {
        if (qualifies(lines[i])) {
          final g = lines[i].qty * lines[i].unitPrice;
          final f = lines[i].qty * jsRound((r['amount'] as num) * 100);
          disc[i] = f < g ? f : g;
        }
      }
    } else if (s.type == 'order_percent') {
      final gross = lines.fold<int>(0, (a, l) => a + l.qty * l.unitPrice);
      if (gross >= jsRound((r['minOrderValue'] as num) * 100)) {
        for (var i = 0; i < lines.length; i++) {
          disc[i] = jsRound(lines[i].qty * lines[i].unitPrice * (r['percent'] as num) / 100);
        }
      }
    }
    benefit += disc.fold(0, (a, b) => a + b);
    if (benefit > 0) results.add((s: s, disc: disc, free: free, benefit: benefit));
  }
  final comb = results.where((x) => x.s.combinable).toList();
  final sumComb = comb.fold<int>(0, (a, x) => a + x.benefit);
  final alone = results.where((x) => !x.s.combinable).toList()..sort((a, b) => b.benefit - a.benefit);
  final chosen = alone.isNotEmpty && alone.first.benefit > sumComb ? [alone.first] : comb;
  final lineDiscounts = [
    for (var i = 0; i < lines.length; i++)
      () {
        final g = lines[i].qty * lines[i].unitPrice;
        final d = chosen.fold<int>(0, (a, x) => a + x.disc[i]);
        return d < g ? d : g;
      }(),
  ];
  return (
    lineDiscounts: lineDiscounts,
    free: [for (final x in chosen) ...x.free],
    applied: [for (final x in chosen) (x.s.code, x.benefit)],
  );
}

PricedBill priceBill(List<LineIn> input, Map<String, PriceInfo> prices, List<SchemeDef> trade, {Disc? zmSo, Disc? dist}) {
  final merged = <String, (int, int)>{};
  for (final l in input) {
    final c = merged[l.productId] ?? (0, 0);
    merged[l.productId] = (c.$1 + l.qtyOuter, c.$2 + l.qtyInner);
  }
  final paid = <PricedLine>[];
  merged.forEach((pid, q) {
    final p = prices[pid];
    if (p == null) throw StateError('No price for $pid');
    final total = q.$1 * p.innerPerOuter + q.$2;
    if (total <= 0) return;
    paid.add(PricedLine(
      productId: pid, qtyOuter: q.$1, qtyInner: q.$2, qtyTotal: total, priceOuter: p.priceOuter, priceInner: p.priceInner,
      gross: q.$1 * p.priceOuter + q.$2 * p.priceInner, schemeDiscount: 0, isFree: false,
    ));
  });
  final units = [for (final l in paid) _Unit(l.productId, l.qtyTotal, jsRound(l.gross / l.qtyTotal))];
  final res = _schemes(trade, units, (pid) => prices[pid]?.priceInner ?? 0);
  final lines = <PricedLine>[
    for (var i = 0; i < paid.length; i++)
      PricedLine(
        productId: paid[i].productId, qtyOuter: paid[i].qtyOuter, qtyInner: paid[i].qtyInner, qtyTotal: paid[i].qtyTotal,
        priceOuter: paid[i].priceOuter, priceInner: paid[i].priceInner, gross: paid[i].gross,
        schemeDiscount: res.lineDiscounts[i] < paid[i].gross ? res.lineDiscounts[i] : paid[i].gross, isFree: false,
      ),
  ];
  for (final f in res.free) {
    final per = prices[f.$1]?.innerPerOuter ?? 1;
    lines.add(PricedLine(
      productId: f.$1, qtyOuter: f.$2 ~/ per, qtyInner: f.$2 % per, qtyTotal: f.$2, priceOuter: 0, priceInner: 0, gross: 0, schemeDiscount: 0, isFree: true, schemeId: f.$3,
    ));
  }
  final gross = lines.fold<int>(0, (a, l) => a + l.gross);
  final scheme = lines.fold<int>(0, (a, l) => a + l.schemeDiscount);
  final after = gross - scheme;
  final zm = _discountOf(after, zmSo);
  final di = _discountOf(after - zm, dist);
  return PricedBill(lines, gross, scheme, res.applied, zm, di, after - zm - di);
}

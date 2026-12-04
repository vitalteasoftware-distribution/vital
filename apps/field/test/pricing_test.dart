import 'package:flutter_test/flutter_test.dart';
import 'package:vital_field/salesman/pricing.dart';

void main() {
  const prices = {'p': PriceInfo(24, 960000, 41500)};
  const free12 = SchemeDef(id: 's1', code: 'T12', type: 'free_goods', rule: {'buyQty': 12, 'freeQty': 1}, combinable: true, productIds: ['p']);

  test('same numbers as the server: 1 carton + 6 packs, 2% ZM/SO, 1% distributor', () {
    final r = priceBill([const LineIn('p', 1, 6)], prices, [], zmSo: const Disc(percent: 2), dist: const Disc(percent: 1));
    expect([r.gross, r.zmSoDiscount, r.distDiscount, r.net], [1209000, 24180, 11848, 1172972]);
  });

  test('12+1 packs scheme gives free packs as a separate line', () {
    final r = priceBill([const LineIn('p', 1, 6)], prices, [free12]);
    final free = r.lines.where((l) => l.isFree).single;
    expect(free.qtyTotal, 2);
    expect(r.net, 1209000);
    expect(r.schemes.single.$1, 'T12');
  });

  test('a non-combinable scheme wins only when it is worth more', () {
    const big = SchemeDef(id: 's2', code: 'BIG', type: 'percent', rule: {'percent': 10}, combinable: false, productIds: []);
    final r = priceBill([const LineIn('p', 2, 0)], prices, [free12, big]);
    expect(r.schemes.single.$1, 'BIG'); // 10% of 19,200 = 1,920 > 4 free packs (1,660)
    expect(r.schemeDiscount, 192000);
  });

  test('amount discounts never go below zero', () {
    final r = priceBill([const LineIn('p', 0, 1)], prices, [], dist: const Disc(amount: 9999));
    expect(r.net, 0);
  });
}

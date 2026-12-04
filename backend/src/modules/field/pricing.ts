/**
 * Shop bill pricing (SRS 8.6). Pure function, mirrored exactly in the phone app so a bill printed
 * offline matches what the server stores. All money in integer paisa.
 *
 * Order: gross -> company trade schemes -> ZM/SO discount -> distributor discount -> net.
 * Trade scheme quantities are in packs/sachets (shop level). Discounts given as % apply to the
 * amount left after the previous step; amounts never exceed what is left.
 */
import { Scheme } from '../schemes/scheme.entity';
import { evaluateSchemes } from '../schemes/schemes.service';

export interface PriceInfo {
  innerPerOuter: number;
  priceOuter: number; // paisa
  priceInner: number; // paisa
}

export interface BillLineInput {
  productId: string;
  qtyOuter: number;
  qtyInner: number;
}

export interface DiscountInput {
  percent?: number | null;
  amount?: number | null; // rupees
}

export interface PricedBill {
  lines: Array<{
    productId: string;
    qtyOuter: number;
    qtyInner: number;
    qtyTotal: number;
    priceOuter: number;
    priceInner: number;
    gross: number;
    schemeDiscount: number;
    isFree: boolean;
    schemeId: string | null;
  }>;
  gross: number;
  schemeDiscount: number;
  schemes: Array<{ schemeId: string; code: string; benefit: number }>;
  zmSoDiscount: number;
  distDiscount: number;
  net: number;
}

const discountOf = (base: number, d?: DiscountInput | null) => {
  if (!d) return 0;
  const v = d.percent != null ? Math.round((base * d.percent) / 100) : Math.round((d.amount ?? 0) * 100);
  return Math.max(0, Math.min(base, v));
};

export function priceBill(
  input: BillLineInput[],
  prices: Map<string, PriceInfo>,
  tradeSchemes: Scheme[],
  zmSo?: DiscountInput | null,
  dist?: DiscountInput | null,
): PricedBill {
  const merged = new Map<string, { o: number; i: number }>();
  for (const l of input) {
    const cur = merged.get(l.productId) ?? { o: 0, i: 0 };
    merged.set(l.productId, { o: cur.o + l.qtyOuter, i: cur.i + l.qtyInner });
  }
  const paid = [...merged.entries()].map(([productId, q]) => {
    const p = prices.get(productId);
    if (!p) throw new Error(`NO_PRICE:${productId}`);
    const qtyTotal = q.o * p.innerPerOuter + q.i;
    const gross = q.o * p.priceOuter + q.i * p.priceInner;
    return { productId, qtyOuter: q.o, qtyInner: q.i, qtyTotal, priceOuter: p.priceOuter, priceInner: p.priceInner, gross };
  }).filter((l) => l.qtyTotal > 0);

  // Schemes see each line as units (packs/sachets) at the line's average unit price.
  const unitLines = paid.map((l) => ({ productId: l.productId, qtyOuter: l.qtyTotal, unitPrice: Math.round(l.gross / l.qtyTotal) }));
  const res = evaluateSchemes(tradeSchemes, unitLines, (pid) => prices.get(pid)?.priceInner ?? 0);
  const lines: PricedBill['lines'] = paid.map((l, i) => ({ ...l, schemeDiscount: Math.min(l.gross, res.lineDiscounts[i]), isFree: false, schemeId: null }));
  for (const f of res.freeLines) {
    const p = prices.get(f.productId);
    const per = p?.innerPerOuter ?? 1;
    lines.push({
      productId: f.productId, qtyOuter: Math.floor(f.qtyOuter / per), qtyInner: f.qtyOuter % per, qtyTotal: f.qtyOuter,
      priceOuter: 0, priceInner: 0, gross: 0, schemeDiscount: 0, isFree: true, schemeId: f.schemeId,
    });
  }
  const gross = lines.reduce((a, l) => a + l.gross, 0);
  const schemeDiscount = lines.reduce((a, l) => a + l.schemeDiscount, 0);
  const afterScheme = gross - schemeDiscount;
  const zmSoDiscount = discountOf(afterScheme, zmSo);
  const distDiscount = discountOf(afterScheme - zmSoDiscount, dist);
  return {
    lines,
    gross,
    schemeDiscount,
    schemes: res.applied,
    zmSoDiscount,
    distDiscount,
    net: afterScheme - zmSoDiscount - distDiscount,
  };
}

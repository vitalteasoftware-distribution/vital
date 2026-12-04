/** Quantities are stored in inner units (packs/sachets). Shown as outer + inner and KG. */
export const toInner = (outer: number, inner: number, perOuter: number) => outer * perOuter + inner;

export function splitQty(innerQty: number, perOuter: number) {
  const sign = innerQty < 0 ? -1 : 1;
  const abs = Math.abs(innerQty);
  return { outer: sign * Math.floor(abs / perOuter), inner: sign * (abs % perOuter) };
}

export const kgOf = (innerQty: number, innerWeightG: number) => Math.round(innerQty * innerWeightG) / 1000;

export const today = () => new Date().toISOString().slice(0, 10);

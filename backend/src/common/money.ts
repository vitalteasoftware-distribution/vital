/**
 * Money is stored as integer paisa (bigint) so sums are exact.
 * The API sends and receives rupees as numbers with up to 2 decimals.
 */
export const toPaisa = (rupees: number | string): number => Math.round(Number(rupees) * 100);
export const toRupees = (paisa: number | string | null | undefined): number =>
  paisa === null || paisa === undefined ? 0 : Number(paisa) / 100;

/** TypeORM transformer for bigint columns holding paisa. */
export const paisaTransformer = {
  to: (v?: number | null) => v,
  from: (v?: string | null) => (v === null || v === undefined ? v : Number(v)),
};

/** TypeORM transformer for numeric columns. */
export const numericTransformer = {
  to: (v?: number | null) => v,
  from: (v?: string | null) => (v === null || v === undefined ? v : Number(v)),
};

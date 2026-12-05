/**
 * Sales figures shared by targets, daily reports and the dashboard.
 * Primary = dispatched invoices (company -> distributor). Secondary = van sales plus delivered bookings.
 * Dates are Pakistan dates (UTC+5). Amounts in paisa, weights in KG.
 */
export const PK_DATE = (col: string) => `(${col} + interval '5 hours')::date`;

/** Rows: distributor_id, kg, amount, for dispatches dated between :from and :to. */
export const PRIMARY_BY_DISTRIBUTOR = `
  SELECT x.distributor_id, ROUND(SUM(dl.qty_outer * p.inner_per_outer * p.inner_weight_g) / 1000.0, 3) AS kg, SUM(dl.net) AS amount
    FROM dispatch_lines dl JOIN dispatches x ON x.id = dl.dispatch_id JOIN products p ON p.id = dl.product_id
   WHERE x.dispatch_date BETWEEN $1 AND $2
   GROUP BY x.distributor_id`;

/**
 * One row per secondary sale event: salesman_user_id, distributor_id, route_id, shop_id, bill_id, kind, day, kg, amount.
 * Van sales count on the bill date; bookings count when (and as much as) they are delivered.
 */
export const SECONDARY_EVENTS = `
  SELECT b.salesman_user_id, b.distributor_id, b.route_id, b.shop_id, b.id AS bill_id, 'van_sale' AS kind,
         ${PK_DATE('b.bill_at')} AS day, b.net AS amount,
         (SELECT COALESCE(SUM(l.qty_total * p.inner_weight_g), 0) / 1000.0 FROM shop_bill_lines l JOIN products p ON p.id = l.product_id
           WHERE l.bill_id = b.id AND NOT l.is_free) AS kg
    FROM shop_bills b WHERE b.kind = 'van_sale'
  UNION ALL
  SELECT b.salesman_user_id, b.distributor_id, b.route_id, b.shop_id, b.id, 'delivery',
         ${PK_DATE('d.delivered_at')}, d.delivered_net,
         (SELECT COALESCE(SUM(COALESCE(l.qty_delivered, 0) * p.inner_weight_g), 0) / 1000.0 FROM shop_bill_lines l JOIN products p ON p.id = l.product_id
           WHERE l.bill_id = b.id AND NOT l.is_free)
    FROM shop_deliveries d JOIN shop_bills b ON b.id = d.bill_id`;

export const monthRange = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}`, days: last };
};

/** Days left in the month counting today (Pakistan time); 0 for past months. */
export const daysLeft = (month: string, todayPk: string) => {
  const { from, to, days } = monthRange(month);
  if (todayPk > to) return 0;
  if (todayPk < from) return days;
  return days - Number(todayPk.slice(8, 10)) + 1;
};

export const pkToday = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);

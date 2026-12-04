import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { Client, createApp, resetDatabase } from './helpers';
import { priceBill } from '../src/modules/field/pricing';

const pkNow = () => new Date(Date.now() + 5 * 3600_000);
const pkDate = (offsetDays = 0) => new Date(pkNow().getTime() + offsetDays * 86400_000).toISOString().slice(0, 10);
const pkWeekday = () => ((pkNow().getUTCDay() + 6) % 7) + 1;

describe('Phase 4: salesman day', () => {
  let app: INestApplication;
  let ds: DataSource;
  let a: Client;
  let so: Client;
  let zm: Client;
  let dist: Client;
  let sm: Client;
  let sm2: Client;
  const id: Record<string, string> = {};
  let prefix = '';
  let seq = 0;
  const billNo = () => `${prefix}-${String(++seq).padStart(6, '0')}`;
  const push = (...events: Array<{ type: string; payload: any; id?: string }>) =>
    sm.post('/field/push', { events: events.map((e) => ({ id: e.id ?? randomUUID(), type: e.type, payload: e.payload })) });
  const shopBalance = async (shopId: string) => (await a.get(`/shops/${shopId}/ledger`)).body.closingBalance;
  const qtyAt = async (kind: string, owner: string) => {
    const [{ q }] = await ds.query(
      `SELECT COALESCE(SUM(s.qty),0)::int AS q FROM stock_movements s JOIN stock_locations l ON l.id = s.location_id WHERE l.kind = $1 AND l.owner_id = $2 AND s.product_id = $3`,
      [kind, owner, id.p],
    );
    return q;
  };

  beforeAll(async () => {
    await resetDatabase();
    app = await createApp();
    ds = app.get(DataSource);
    a = new Client(app, 'admin-pc');
    await a.login('admin', 'Admin@1234', 'windows');
    id.zone = (await a.post('/zones', { code: 'N', nameEn: 'North' })).body.id;
    id.cw = (await a.post('/depots', { code: 'CW', nameEn: 'Central', isCentral: true })).body.id;
    const mk = async (username: string, body: object) => (await a.post('/users', { username, fullName: username, ...body })).body;
    const zmU = await mk('zm1', { roleCode: 'zm', zoneId: id.zone });
    const soU = await mk('so1', { roleCode: 'so', zoneId: id.zone, supervisorId: zmU.user.id });
    id.zmUser = zmU.user.id;
    id.soUser = soU.user.id;
    id.d1 = (await a.post('/distributors', { code: 'D1', businessName: 'One', zoneId: id.zone, depotId: id.cw, soUserId: soU.user.id })).body.id;
    id.d2 = (await a.post('/distributors', { code: 'D2', businessName: 'Two', zoneId: id.zone, depotId: id.cw })).body.id;
    const dU = await mk('dist1', { roleCode: 'distributor', distributorId: id.d1 });
    const sU = await mk('sm1', { roleCode: 'salesman', distributorId: id.d1, vehicleNo: 'LEA-1', discountCapPct: 2 });
    const s2U = await mk('sm2', { roleCode: 'salesman', distributorId: id.d1 });
    id.sm = sU.user.id;
    id.sm2 = s2U.user.id;
    for (const [c, u, t] of [['zm', 'zm1', zmU], ['so', 'so1', soU], ['dist', 'dist1', dU], ['sm', 'sm1', sU], ['sm2', 'sm2', s2U]] as const) {
      const cl = new Client(app, `${u}-phone`);
      await cl.firstLogin(u, t.temporaryPassword);
      if (c === 'zm') zm = cl;
      if (c === 'so') so = cl;
      if (c === 'dist') dist = cl;
      if (c === 'sm') sm = cl;
      if (c === 'sm2') sm2 = cl;
    }
    id.p = (await a.post('/products', { code: 'P', nameEn: 'Tea 190g', outerUnit: 'carton', innerUnit: 'pack', innerPerOuter: 24, innerWeightG: 190 })).body.id;
    await a.post(`/products/${id.p}/prices`, { effectiveFrom: '2026-01-01', distributorPrice: 9000, shopPriceOuter: 9600, shopPriceInner: 415 });
    // Shop-level scheme: buy 12 packs, get 1 pack free.
    await a.post('/schemes', { code: 'T12', nameEn: '12+1 packs', level: 'trade', type: 'free_goods', rule: { buyQty: 12, freeQty: 1 }, productIds: [id.p], startDate: '2026-01-01', endDate: '2099-12-31' });
    // Distributor's own stock: 50 cartons counted in.
    await dist.post('/stock/distributor-count', { distributorId: id.d1, lines: [{ productId: id.p, qtyOuter: 50, qtyInner: 0 }] });
    const day = pkWeekday();
    id.routeA = (await dist.post(`/distributors/${id.d1}/routes`, { code: 'A', nameEn: 'Area A', weekdays: [day], salesmanUserId: id.sm })).body.id;
    id.routeB = (await dist.post(`/distributors/${id.d1}/routes`, { code: 'B', nameEn: 'Area B', weekdays: [(day % 7) + 1], salesmanUserId: id.sm })).body.id;
    id.s1 = (await dist.post('/shops', { distributorId: id.d1, routeId: id.routeA, shopName: 'Rehman Kiryana', creditMode: 'warning', creditLimit: 5000 })).body.id;
    id.s2 = (await dist.post('/shops', { distributorId: id.d1, routeId: id.routeA, shopName: 'Shah Store' })).body.id;
    id.s3 = (await dist.post('/shops', { distributorId: id.d1, routeId: id.routeB, shopName: 'Tomorrow Shop' })).body.id;
    id.other = (await a.post('/shops', { distributorId: id.d2, shopName: 'Other distributor shop' })).body.id;
  });
  afterAll(async () => app?.close());

  it('pricing: scheme, ZM/SO % and distributor % in the right order', () => {
    const prices = new Map([[ 'p', { innerPerOuter: 24, priceOuter: 960000, priceInner: 41500 } ]]);
    const r = priceBill([{ productId: 'p', qtyOuter: 1, qtyInner: 6 }], prices, [], { percent: 2 }, { percent: 1 });
    expect(r).toMatchObject({ gross: 1209000, zmSoDiscount: 24180, distDiscount: 11848, net: 1172972 });
  });

  describe('morning', () => {
    it('downloads everything needed offline', async () => {
      const r = await sm.get('/field/pull');
      expect(r.status).toBe(200);
      prefix = r.body.numbering.prefix;
      expect(prefix).toMatch(/^D1-[0-9A-F]{6}$/);
      expect(r.body.day).toBeNull();
      expect(r.body.todayRouteIds).toEqual([id.routeA]);
      expect(r.body.products[0]).toMatchObject({ priceOuter: 9600, priceInner: 415, innerPerOuter: 24 });
      expect(r.body.approvers.map((x: any) => x.role)).toEqual(['so', 'zm']);
      expect(r.body.schemes).toHaveLength(1);
    });

    it('an unsettled previous day needs remarks; too many block the salesman', async () => {
      await ds.query(`INSERT INTO salesman_days (salesman_user_id, distributor_id, day_date, status) VALUES ($1, $2, $3, 'open')`, [id.sm, id.d1, pkDate(-1)]);
      let r = await sm.post('/field/days/start', {});
      expect(r.body.error.code).toBe('REMARKS_REQUIRED');
      r = await sm.post('/field/days/start', { remarks: 'Distributor was away yesterday' });
      expect(r.status).toBe(200);
      id.day = r.body.id;
      expect((await sm.post('/field/days/start', {})).body.id).toBe(id.day); // same day again
      await a.put('/settings/dayclose.max_unsettled_days', { value: 1 });
      await ds.query(`INSERT INTO salesman_days (salesman_user_id, distributor_id, day_date, status) VALUES ($1, $2, $3, 'open')`, [id.sm2, id.d1, pkDate(-1)]);
      r = await sm2.post('/field/days/start', { remarks: 'x' });
      expect(r.body.error.code).toBe('DAY_BLOCKED');
      await a.put('/settings/dayclose.max_unsettled_days', { value: null });
    });

    it('distributor loads the vehicle from the warehouse', async () => {
      let r = await dist.post('/field/loads', { salesmanUserId: id.sm, lines: [{ productId: id.p, qtyOuter: 10 }] });
      expect(r.status).toBe(201);
      expect(r.body.lines[0]).toMatchObject({ outer: 10, inner: 0, kg: 45.6 });
      expect(await qtyAt('vehicle', id.sm)).toBe(240);
      expect(await qtyAt('distributor', id.d1)).toBe(40 * 24);
      expect((await sm.post(`/field/loads/${r.body.id}/confirm`)).body.status).toBe('confirmed');
      r = await dist.post('/field/loads', { salesmanUserId: id.sm, lines: [{ productId: id.p, qtyOuter: 999 }] });
      expect(r.body.error.code).toBe('INSUFFICIENT_STOCK');
      expect((await sm.get('/field/pull')).body.vehicleStock).toEqual([{ productId: id.p, qtyInner: 240 }]);
    });
  });

  describe('selling (synced from the phone)', () => {
    it('van sale with scheme, ZM/SO and distributor discounts; resending is harmless', async () => {
      const eventId = randomUUID();
      const billId = randomUUID();
      id.bill1 = billId;
      const ev = {
        id: eventId,
        type: 'bill',
        payload: {
          billNo: billNo(), kind: 'van_sale', shopId: id.s1, dayId: id.day, at: new Date().toISOString(), lat: 31.5, lng: 74.3,
          lines: [{ productId: id.p, qtyOuter: 1, qtyInner: 6 }],
          zmSo: { authorisedBy: id.soUser, percent: 2, note: 'Approved on call' },
          dist: { percent: 1 },
          clientNet: 11729.72,
        },
      };
      // the bill id is the event's record id
      ev.id = billId;
      let r = await push(ev);
      expect(r.body.results[0]).toMatchObject({ status: 'ok', data: { net: 11729.72, flags: ['credit_over'] } });
      r = await push(ev);
      expect(r.body.results[0].status).toBe('duplicate');
      expect(await shopBalance(id.s1)).toBe(11729.72);
      expect(await qtyAt('vehicle', id.sm)).toBe(240 - 30 - 2); // 30 sold + 2 free (12+1)
    });

    it('cash received reduces the shop balance', async () => {
      const r = await push({ type: 'receipt', payload: { receiptNo: billNo(), shopId: id.s1, amount: 10000, method: 'cash', dayId: id.day, billId: id.bill1 } });
      expect(r.body.results[0].status).toBe('ok');
      expect(await shopBalance(id.s1)).toBeCloseTo(1729.72, 2);
    });

    it('flags price differences, refuses other distributors\' shops and wrong numbers, without blocking the rest', async () => {
      const r = await push(
        { type: 'bill', id: randomUUID(), payload: { billNo: billNo(), kind: 'van_sale', shopId: id.s2, lines: [{ productId: id.p, qtyOuter: 0, qtyInner: 2 }], clientNet: 1 } },
        { type: 'bill', id: randomUUID(), payload: { billNo: billNo(), kind: 'van_sale', shopId: id.other, lines: [{ productId: id.p, qtyOuter: 1, qtyInner: 0 }] } },
        { type: 'bill', id: randomUUID(), payload: { billNo: 'XX-1', kind: 'van_sale', shopId: id.s2, lines: [{ productId: id.p, qtyOuter: 1, qtyInner: 0 }] } },
        { type: 'visit', id: randomUUID(), payload: { shopId: id.s3, outcome: 'no_sale', reason: 'Shop closed', lat: 31.6, lng: 74.4 } },
      );
      expect(r.body.results.map((x: any) => x.status)).toEqual(['ok', 'error', 'error', 'ok']);
      expect(r.body.results[0].data.flags).toEqual(['price_mismatch']);
      expect(r.body.results[1].message).toBe('NOT_YOUR_SHOP');
      expect(r.body.results[2].message).toBe('BAD_NUMBER');
      const [v] = await ds.query(`SELECT off_route FROM visits WHERE shop_id = $1`, [id.s3]);
      expect(v.off_route).toBe(true); // route B is not today's
      const [shop] = await ds.query(`SELECT lat FROM shops WHERE id = $1`, [id.s3]);
      expect(Number(shop.lat)).toBe(31.6); // first visit fills the shop's GPS
    });

    it('booking charged at delivery: partial delivery charges only what was taken', async () => {
      const bookingId = randomUUID();
      let r = await push({ type: 'bill', id: bookingId, payload: { billNo: billNo(), kind: 'booking', shopId: id.s2, dayId: id.day, lines: [{ productId: id.p, qtyOuter: 2, qtyInner: 0 }] } });
      expect(r.body.results[0].status).toBe('ok');
      const before = await shopBalance(id.s2);
      const pulled = (await sm.get('/field/pull')).body.deliveries;
      expect(pulled.map((d: any) => d.id)).toContain(bookingId);
      const vehicleBefore = await qtyAt('vehicle', id.sm);
      r = await push({ type: 'delivery', payload: { billId: bookingId, dayId: id.day, outcome: 'partial', reason: 'Shop had stock', lines: [{ productId: id.p, qtyDelivered: 24 }] } });
      expect(r.body.results[0].data).toMatchObject({ outcome: 'partial', deliveredNet: 9600, creditNote: 0 });
      expect((await shopBalance(id.s2)) - before).toBe(9600);
      expect(vehicleBefore - (await qtyAt('vehicle', id.sm))).toBe(24 + 2); // 1 carton + free packs in proportion (4 free of 48 -> 2)
    });

    it('booking charged at booking: a refused delivery gives a full credit note', async () => {
      await dist.patch(`/distributors/${id.d1}/settings`, { invoiceTiming: 'booking' });
      const bookingId = randomUUID();
      const before = await shopBalance(id.s2);
      await push({ type: 'bill', id: bookingId, payload: { billNo: billNo(), kind: 'booking', shopId: id.s2, dayId: id.day, lines: [{ productId: id.p, qtyOuter: 1, qtyInner: 0 }] } });
      expect((await shopBalance(id.s2)) - before).toBe(9600);
      const r = await push({ type: 'delivery', payload: { billId: bookingId, outcome: 'refused', reason: 'Owner not there' } });
      expect(r.body.results[0].data).toMatchObject({ outcome: 'refused', creditNote: 9600 });
      expect(await shopBalance(id.s2)).toBe(before);
      await dist.patch(`/distributors/${id.d1}/settings`, { invoiceTiming: 'delivery' });
    });

    it('returns go to the vehicle returns store and credit the shop', async () => {
      const before = await shopBalance(id.s1);
      const r = await push({ type: 'return', payload: { returnNo: billNo(), shopId: id.s1, dayId: id.day, settlement: 'credit', lines: [{ productId: id.p, qtyInner: 5, reason: 'expired' }] } });
      expect(r.body.results[0].data.amount).toBe(2075);
      expect((await shopBalance(id.s1)) - before).toBeCloseTo(-2075, 2);
      expect(await qtyAt('vehicle_returns', id.sm)).toBe(5);
    });

    it('a new shop added on the phone can be sold to at once and waits for approval', async () => {
      const shopId = randomUUID();
      const r = await push(
        { type: 'shop', id: shopId, payload: { shopName: 'New Corner Shop', phone: '03009998887', routeId: id.routeA, lat: 31.7, lng: 74.2 } },
        { type: 'bill', id: randomUUID(), payload: { billNo: billNo(), kind: 'van_sale', shopId, dayId: id.day, lines: [{ productId: id.p, qtyOuter: 0, qtyInner: 3 }] } },
      );
      expect(r.body.results.map((x: any) => x.status)).toEqual(['ok', 'ok']);
      const shop = (await dist.get(`/shops/${shopId}`)).body;
      expect(shop).toMatchObject({ status: 'pending', whatsapp: '03009998887' });
    });
  });

  describe('ZM/SO discount confirmation', () => {
    it('the named SO confirms or rejects; others cannot', async () => {
      const mine = (await so.get('/field/discounts?status=pending')).body;
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({ amount: 241.8, bill: { billNo: `${prefix}-000001` } });
      expect((await zm.post(`/field/discounts/${mine[0].id}/confirm`)).status).toBe(403);
      expect((await so.post(`/field/discounts/${mine[0].id}/reject`, {})).body.error.code).toBe('REASON_REQUIRED');
      expect((await so.post(`/field/discounts/${mine[0].id}/confirm`)).body.status).toBe('confirmed');
    });

    it('the ZM can switch confirmation off for the zone', async () => {
      expect((await zm.put('/field/discount-rules', { confirmationRequired: false })).status).toBe(200);
      const r = await push({ type: 'bill', id: randomUUID(), payload: { billNo: billNo(), kind: 'van_sale', shopId: id.s2, dayId: id.day, lines: [{ productId: id.p, qtyOuter: 0, qtyInner: 10 }], zmSo: { authorisedBy: id.zmUser, amount: 100 } } });
      expect(r.body.results[0].status).toBe('ok');
      const [d] = await ds.query(`SELECT status FROM bill_discounts WHERE type='zm_so' AND authorised_by = $1`, [id.zmUser]);
      expect(d.status).toBe('applied');
      expect((await so.put('/field/discount-rules', { confirmationRequired: true })).status).toBe(403);
      // A salesman cannot name someone who is not their SO/ZM.
      const bad = await push({ type: 'bill', id: randomUUID(), payload: { billNo: billNo(), kind: 'van_sale', shopId: id.s2, lines: [{ productId: id.p, qtyOuter: 0, qtyInner: 1 }], zmSo: { authorisedBy: id.sm2, amount: 1 } } });
      expect(bad.body.results[0].message).toBe('NOT_AUTHORISER');
    });
  });

  describe('evening', () => {
    it('day closing: counts, unloads, and charges shortages to the salesman', async () => {
      const board = (await dist.get('/field/days')).body;
      const mine = board.find((x: any) => x.salesman.id === id.sm);
      expect(mine.pendingDays).toHaveLength(2);
      const s = (await dist.get(`/field/days/${id.day}/summary`)).body;
      expect(s.days).toHaveLength(2); // yesterday's unsettled day closes too
      expect(s.totals.cashExpected).toBe(10000);
      const expected = s.vehicleStock.find((x: any) => x.productId === id.p).qtyInner;
      const whBefore = await qtyAt('distributor', id.d1);
      const r = await dist.post(`/field/days/${id.day}/settle`, { counted: [{ productId: id.p, qtyInner: expected - 3 }], cashReceived: 9500, remarks: 'Rs 500 short' });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ status: 'closed', cashDiff: -500 });
      expect(r.body.stockDiff[0]).toMatchObject({ expected, counted: expected - 3, value: 1245 });
      expect(await qtyAt('vehicle', id.sm)).toBe(0);
      expect(await qtyAt('vehicle_returns', id.sm)).toBe(0);
      expect(await qtyAt('distributor_returns', id.d1)).toBe(5);
      expect((await qtyAt('distributor', id.d1)) - whBefore).toBe(expected - 3);
      const [{ bal }] = await ds.query(`SELECT SUM(debit - credit) AS bal FROM ledger_entries WHERE account_type = 'salesman' AND account_id = $1`, [id.sm]);
      expect(Number(bal)).toBe(50000 + 124500);
      const after = (await dist.get('/field/days')).body.find((x: any) => x.salesman.id === id.sm);
      expect(after.pendingDays).toHaveLength(0);
    });

    it('the company sees shop sales (view only), within each person\'s area', async () => {
      const bySo = (await so.get('/field/bills')).body;
      expect(bySo.total).toBeGreaterThanOrEqual(5);
      const byDist = (await dist.get(`/field/bills?kind=booking`)).body;
      expect(byDist.items.every((b: any) => b.kind === 'booking')).toBe(true);
      expect((await sm2.get('/field/bills')).body.total).toBe(0); // a salesman sees only their own
      expect((await so.post('/field/loads', { salesmanUserId: id.sm, lines: [] })).status).toBe(403);
    });
  });
});

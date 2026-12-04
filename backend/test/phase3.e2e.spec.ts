import { INestApplication } from '@nestjs/common';
import { Client, createApp, resetDatabase } from './helpers';
import { PlansService } from '../src/modules/plans/plans.service';

const today = () => new Date().toISOString().slice(0, 10);
const yesterday = () => new Date(Date.now() - 86400000).toISOString().slice(0, 10);

describe('Phase 3: deposit plans, distributor stock and settings', () => {
  let app: INestApplication;
  let a: Client;
  let so: Client;
  let so2: Client;
  let dist: Client;
  const id: Record<string, string> = {};

  beforeAll(async () => {
    await resetDatabase();
    app = await createApp();
    a = new Client(app, 'admin-pc');
    await a.login('admin', 'Admin@1234', 'windows');
    id.zone = (await a.post('/zones', { code: 'N', nameEn: 'North' })).body.id;
    id.cw = (await a.post('/depots', { code: 'CW', nameEn: 'Central', isCentral: true })).body.id;
    const mk = async (username: string, body: object) => (await a.post('/users', { username, fullName: username, ...body })).body;
    const s1 = await mk('so1', { roleCode: 'so', zoneId: id.zone });
    const s2 = await mk('so2', { roleCode: 'so', zoneId: id.zone });
    id.d1 = (await a.post('/distributors', { code: 'D1', businessName: 'One', zoneId: id.zone, depotId: id.cw, soUserId: s1.user.id })).body.id;
    id.d2 = (await a.post('/distributors', { code: 'D2', businessName: 'Two', zoneId: id.zone, depotId: id.cw, soUserId: s1.user.id })).body.id;
    id.d3 = (await a.post('/distributors', { code: 'D3', businessName: 'Three', zoneId: id.zone, depotId: id.cw, soUserId: s2.user.id })).body.id;
    const du = await mk('dist1', { roleCode: 'distributor', distributorId: id.d1 });
    so = new Client(app, 'so1-phone');
    await so.firstLogin('so1', s1.temporaryPassword);
    so2 = new Client(app, 'so2-phone');
    await so2.firstLogin('so2', s2.temporaryPassword);
    dist = new Client(app, 'dist1-phone');
    await dist.firstLogin('dist1', du.temporaryPassword);
    id.p = (await a.post('/products', { code: 'P', nameEn: 'Tea', outerUnit: 'carton', innerUnit: 'pack', innerPerOuter: 24, innerWeightG: 190 })).body.id;
    await a.post(`/products/${id.p}/prices`, { effectiveFrom: '2026-01-01', distributorPrice: 9000, shopPriceOuter: 9480, shopPriceInner: 415 });
    await a.post('/stock/production-in', { depotId: id.cw, lines: [{ productId: id.p, batchNo: 'B1', expiryDate: '2028-01-01', qtyOuter: 100 }] });
  });
  afterAll(async () => app?.close());

  describe('morning deposit plan', () => {
    it('the SO sees all of their distributors for the day, and only theirs', async () => {
      const r = await so.get('/deposit-plans');
      expect(r.status).toBe(200);
      expect(r.body.lines.map((l: any) => l.code)).toEqual(['D1', 'D2']);
      expect(r.body.lines.every((l: any) => l.status === 'not_planned')).toBe(true);
    });

    it('SO enters the plan; the distributor can update the same line; nobody plans the past', async () => {
      let r = await so.put(`/deposit-plans/${today()}/${id.d1}`, { plannedAmount: 100000, method: 'bank', demand: [{ productId: id.p, qtyOuter: 10 }] });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ status: 'planned', plannedAmount: 100000, method: 'bank' });
      r = await dist.put(`/deposit-plans/${today()}/${id.d1}`, { plannedAmount: 120000, note: 'Will deposit at 11' });
      expect(r.body.plannedAmount).toBe(120000);
      expect(r.body.demand).toHaveLength(1); // kept when not sent
      expect((await so.put(`/deposit-plans/${yesterday()}/${id.d1}`, { plannedAmount: 1 })).status).toBe(409);
      expect((await so2.put(`/deposit-plans/${today()}/${id.d1}`, { plannedAmount: 1 })).status).toBe(403);
      expect((await dist.put(`/deposit-plans/${today()}/${id.d2}`, { plannedAmount: 1 })).status).toBe(403);
    });

    it('status follows actual payments of the day', async () => {
      const p1 = await a.post('/payments', { distributorId: id.d1, method: 'bank', amount: 70000, reference: 'S-1' });
      let line = (await so.get('/deposit-plans')).body.lines.find((l: any) => l.code === 'D1');
      expect(line).toMatchObject({ status: 'deposited', deposited: 70000, verified: 0 });
      await a.post(`/payments/${p1.body.id}/verify`);
      await a.post('/payments', { distributorId: id.d1, method: 'cash', amount: 50000 });
      line = (await so.get('/deposit-plans')).body.lines.find((l: any) => l.code === 'D1');
      expect(line).toMatchObject({ status: 'verified', verified: 120000 });
    });

    it('works out past days correctly', () => {
      const past = yesterday();
      expect(PlansService.status(100, 0, 0, past, true)).toBe('missed');
      expect(PlansService.status(100, 0, 40, past, true)).toBe('short');
      expect(PlansService.status(100, 40, 0, '2999-01-01', true)).toBe('deposited');
      expect(PlansService.status(100, 0, 100, past, true)).toBe('verified');
      expect(PlansService.status(0, 0, 0, past, false)).toBe('not_planned');
    });

    it('turns the demand into an order, once', async () => {
      let r = await so.post(`/deposit-plans/${today()}/${id.d1}/order`, { submit: true });
      expect(r.status).toBe(200);
      expect(r.body.orderNo).toMatch(/^ORD-/);
      expect(r.body.orderStatus).toBe('submitted');
      r = await so.post(`/deposit-plans/${today()}/${id.d1}/order`, {});
      expect(r.status).toBe(409);
      expect((await so.post(`/deposit-plans/${today()}/${id.d2}/order`, {})).body.error.code).toBe('EMPTY_LINES');
    });

    it('office sees the day totals across SOs; missed needs a reason', async () => {
      await so2.put(`/deposit-plans/${today()}/${id.d3}`, { plannedAmount: 30000, demand: [{ productId: id.p, qtyOuter: 5 }] });
      const r = await a.get('/deposit-plans');
      expect(r.body.totals).toMatchObject({ distributors: 3, planned: 2, plannedAmount: 150000, verified: 120000, demandOuter: 15 });
      expect((await so2.post(`/deposit-plans/${today()}/${id.d3}/missed-reason`, { reason: '' })).body.error.code).toBe('REASON_REQUIRED');
      const m = await so2.post(`/deposit-plans/${today()}/${id.d3}/missed-reason`, { reason: 'Shop closed for wedding' });
      expect(m.body.missedReason).toBe('Shop closed for wedding');
    });

    it('planned vs actual report', async () => {
      const r = await a.get(`/deposit-plans/report?from=${today()}&to=${today()}`);
      const d1 = r.body.rows.find((x: any) => x.code === 'D1');
      expect(d1).toMatchObject({ planned: 120000, actual: 120000, achievedPct: 100, missed: 0 });
      expect(r.body.totals.planned).toBe(150000);
    });
  });

  describe('distributor stock count', () => {
    it('corrects the system to the physical count', async () => {
      const order = (await a.get('/orders')).body.items[0];
      await a.post(`/orders/${order.id}/approve`);
      const d = (await a.post(`/orders/${order.id}/dispatch`, {})).body;
      await dist.post(`/dispatches/${d.id}/receive`, {});
      let stock = (await dist.get('/stock')).body;
      expect(stock).toHaveLength(1);
      expect(stock[0]).toMatchObject({ outer: 10, inner: 0 });

      // 9 cartons + 20 packs counted -> 4 packs missing
      let r = await dist.post('/stock/distributor-count', { distributorId: id.d1, lines: [{ productId: id.p, qtyOuter: 9, qtyInner: 20 }] });
      expect(r.status).toBe(201);
      expect(r.body.changes[0]).toMatchObject({ system: 240, counted: 236 });
      stock = (await dist.get('/stock')).body;
      expect(stock[0]).toMatchObject({ outer: 9, inner: 20 });

      // More than the system knows: goes into an OPENING batch
      r = await dist.post('/stock/distributor-count', { distributorId: id.d1, lines: [{ productId: id.p, qtyOuter: 12, qtyInner: 0 }] });
      stock = (await dist.get('/stock?byBatch=true')).body;
      expect(stock.map((x: any) => [x.batchNo, x.qty]).sort()).toEqual([['B1', 236], ['OPENING', 52]]);

      expect((await dist.post('/stock/distributor-count', { distributorId: id.d2, lines: [{ productId: id.p, qtyOuter: 1, qtyInner: 0 }] })).status).toBe(403);
      expect((await so.post('/stock/distributor-count', { distributorId: id.d1, lines: [{ productId: id.p, qtyOuter: 1, qtyInner: 0 }] })).status).toBe(403);
    });
  });

  describe('distributor settings', () => {
    it('a distributor changes only their own invoice timing', async () => {
      let r = await dist.patch(`/distributors/${id.d1}/settings`, { invoiceTiming: 'booking' });
      expect(r.status).toBe(200);
      expect(r.body.invoiceTiming).toBe('booking');
      expect((await dist.patch(`/distributors/${id.d2}/settings`, { invoiceTiming: 'booking' })).status).toBe(403);
      expect((await so.patch(`/distributors/${id.d1}/settings`, { invoiceTiming: 'booking' })).status).toBe(403);
      // Other fields cannot be changed through this endpoint
      expect((await dist.patch(`/distributors/${id.d1}/settings`, { invoiceTiming: 'booking', creditLimit: 9999999 })).status).toBe(400);
    });
  });
});

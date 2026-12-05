import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { Client, createApp, resetDatabase } from './helpers';

const pkNow = () => new Date(Date.now() + 5 * 3600_000);
const pkDate = () => pkNow().toISOString().slice(0, 10);
const month = () => pkDate().slice(0, 7);
const pkWeekday = () => ((pkNow().getUTCDay() + 6) % 7) + 1;

describe('Phase 5: targets, daily reports, claims, help desk, control', () => {
  let app: INestApplication;
  let ds: DataSource;
  let a: Client;
  let owner: Client;
  let zm: Client;
  let so: Client;
  let dist: Client;
  let sm: Client;
  const id: Record<string, string> = {};
  let prefix = '';
  let seq = 0;
  const billNo = () => `${prefix}-${String(++seq).padStart(6, '0')}`;
  const push = (...events: Array<{ type: string; payload: any }>) => sm.post('/field/push', { events: events.map((e) => ({ id: randomUUID(), type: e.type, payload: e.payload })) });

  beforeAll(async () => {
    await resetDatabase();
    app = await createApp();
    ds = app.get(DataSource);
    a = new Client(app, 'admin-pc');
    await a.login('admin', 'Admin@1234', 'windows');
    id.zone = (await a.post('/zones', { code: 'N', nameEn: 'North' })).body.id;
    id.zone2 = (await a.post('/zones', { code: 'S', nameEn: 'South' })).body.id;
    id.cw = (await a.post('/depots', { code: 'CW', nameEn: 'Central', isCentral: true })).body.id;
    const mk = async (username: string, body: object) => (await a.post('/users', { username, fullName: username, ...body })).body;
    const ownerU = await mk('owner1', { roleCode: 'owner' });
    const zmU = await mk('zm1', { roleCode: 'zm', zoneId: id.zone });
    const soU = await mk('so1', { roleCode: 'so', zoneId: id.zone, supervisorId: zmU.user.id });
    id.zmUser = zmU.user.id;
    id.soUser = soU.user.id;
    id.d1 = (await a.post('/distributors', { code: 'D1', businessName: 'One', zoneId: id.zone, depotId: id.cw, soUserId: soU.user.id })).body.id;
    id.d2 = (await a.post('/distributors', { code: 'D2', businessName: 'Two', zoneId: id.zone, depotId: id.cw, soUserId: soU.user.id })).body.id;
    id.d3 = (await a.post('/distributors', { code: 'D3', businessName: 'Three', zoneId: id.zone2, depotId: id.cw })).body.id;
    const dU = await mk('dist1', { roleCode: 'distributor', distributorId: id.d1 });
    const sU = await mk('sm1', { roleCode: 'salesman', distributorId: id.d1 });
    id.sm = sU.user.id;
    owner = new Client(app, 'owner-pc');
    await owner.firstLogin('owner1', ownerU.temporaryPassword);
    zm = new Client(app, 'zm-phone');
    await zm.firstLogin('zm1', zmU.temporaryPassword);
    so = new Client(app, 'so-phone');
    await so.firstLogin('so1', soU.temporaryPassword);
    dist = new Client(app, 'dist-phone');
    await dist.firstLogin('dist1', dU.temporaryPassword);
    sm = new Client(app, 'sm-phone');
    await sm.firstLogin('sm1', sU.temporaryPassword);

    id.p = (await a.post('/products', { code: 'P', nameEn: 'Tea 190g', outerUnit: 'carton', innerUnit: 'pack', innerPerOuter: 24, innerWeightG: 190 })).body.id;
    await a.post(`/products/${id.p}/prices`, { effectiveFrom: '2026-01-01', distributorPrice: 9000, shopPriceOuter: 9600, shopPriceInner: 415 });
    await a.post('/stock/production-in', { depotId: id.cw, lines: [{ productId: id.p, batchNo: 'B1', expiryDate: '2028-01-01', qtyOuter: 200 }] });
    // Primary sale to D1: 10 cartons = 45.6 kg, Rs 90,000.
    const o = await a.post('/orders', { distributorId: id.d1, lines: [{ productId: id.p, qtyOuter: 10 }], submit: true });
    await a.post(`/orders/${o.body.id}/approve`);
    const dsp = await a.post(`/orders/${o.body.id}/dispatch`, {});
    await dist.post(`/dispatches/${dsp.body.id}/receive`, {});

    const day = pkWeekday();
    id.route = (await dist.post(`/distributors/${id.d1}/routes`, { code: 'A', nameEn: 'Area A', weekdays: [day], salesmanUserId: id.sm })).body.id;
    id.s1 = (await dist.post('/shops', { distributorId: id.d1, routeId: id.route, shopName: 'Rehman Kiryana' })).body.id;
    id.s2 = (await dist.post('/shops', { distributorId: id.d1, routeId: id.route, shopName: 'Shah Store' })).body.id;
    id.s3 = (await dist.post('/shops', { distributorId: id.d1, routeId: id.route, shopName: 'Missed Shop' })).body.id;
    await dist.post('/field/loads', { salesmanUserId: id.sm, lines: [{ productId: id.p, qtyOuter: 5 }] });
    prefix = (await sm.get('/field/pull')).body.numbering.prefix;
    await sm.post('/field/days/start', {});
    // Van sale of 2 cartons (Rs 19,200, 9.12 kg) with a 2% SO discount and Rs 5,000 paid; a recovery; a visit.
    const r = await push(
      { type: 'bill', payload: { billNo: billNo(), kind: 'van_sale', shopId: id.s1, lines: [{ productId: id.p, qtyOuter: 2 }], zmSo: { authorisedBy: id.soUser, percent: 2 }, paidNow: 5000 } },
      { type: 'visit', payload: { shopId: id.s1, outcome: 'sale' } },
      { type: 'bill', payload: { billNo: billNo(), kind: 'van_sale', shopId: id.s2, lines: [{ productId: id.p, qtyOuter: 1 }], zmSo: { authorisedBy: id.zmUser, amount: 100 } } },
      { type: 'visit', payload: { shopId: id.s2, outcome: 'sale' } },
    );
    expect(r.body.results.every((x: any) => x.status === 'ok')).toBe(true);
    id.bill1 = r.body.results[0].id;
    const rc = await push(
      { type: 'receipt', payload: { receiptNo: `${prefix}-${String(1).padStart(6, '0')}`, shopId: id.s1, billId: id.bill1, amount: 5000, method: 'cash' } },
      { type: 'receipt', payload: { receiptNo: `${prefix}-${String(2).padStart(6, '0')}`, shopId: id.s2, amount: 1000, method: 'cash' } },
    );
    expect(rc.body.results.every((x: any) => x.status === 'ok')).toBe(true);
  });
  afterAll(async () => app?.close());

  describe('targets', () => {
    it('admin sets distributor targets; SO, zone and company targets add up by default', async () => {
      let r = await a.put('/targets', { month: month(), level: 'distributor', lines: [{ refId: id.d1, kg: 100, amount: 200000 }, { refId: id.d2, kg: 50, amount: 100000 }, { refId: id.d3, kg: 80, amount: 160000 }] });
      expect(r.status).toBe(200);
      const d1 = r.body.rows.find((x: any) => x.code === 'D1');
      expect(d1).toMatchObject({ targetKg: 100, achievedKg: 45.6, pctKg: 45.6, achievedAmount: 90000, pctAmount: 45, rank: 1 });
      expect(d1.requiredKgPerDay).toBeCloseTo(54.4 / r.body.daysLeft, 2);
      r = await so.get(`/targets?month=${month()}&level=so`);
      expect(r.body.rows).toHaveLength(1);
      expect(r.body.rows[0]).toMatchObject({ targetKg: 150, derived: true, achievedKg: 45.6 });
      // An override replaces the sum; zero clears it again.
      await a.put('/targets', { month: month(), level: 'zone', lines: [{ refId: id.zone, kg: 300, amount: 0 }] });
      r = await zm.get(`/targets?month=${month()}&level=zone`);
      expect(r.body.rows).toHaveLength(1); // ZM sees only their zone
      expect(r.body.rows[0]).toMatchObject({ targetKg: 300, derived: false });
      r = await owner.get(`/targets?month=${month()}&level=company`);
      expect(r.body.rows[0]).toMatchObject({ targetKg: 230, derived: true });
      expect((await so.put('/targets', { month: month(), level: 'distributor', lines: [{ refId: id.d1, kg: 1, amount: 1 }] })).status).toBe(403);
    });

    it('distributor sets salesman targets; secondary sales count', async () => {
      let r = await dist.put('/targets', { month: month(), level: 'salesman', lines: [{ refId: id.sm, kg: 27.36, amount: 50000 }] });
      expect(r.status).toBe(200);
      expect(r.body.rows[0]).toMatchObject({ targetKg: 27.36, achievedKg: 13.68, pctKg: 50 });
      r = await sm.get('/targets');
      expect(r.body.rows).toHaveLength(1);
      expect((await dist.put('/targets', { month: month(), level: 'distributor', lines: [{ refId: id.d1, kg: 1, amount: 1 }] })).status).toBe(403);
    });
  });

  describe('daily report chain', () => {
    it('builds the SO report from the salesmen records', async () => {
      const r = await so.get('/daily-reports/detail');
      expect(r.status).toBe(200);
      const t = r.body.figures.totals;
      expect(t).toMatchObject({ kg: 13.68, visited: 2, productive: 2, missed: 1, cashSale: 5000, recovery: 1000, collected: 6000 });
      expect(t.sold).toBe(28316); // 19,200 − 2% + 9,600 − 100
      const d1 = r.body.figures.distributors.find((d: any) => d.code === 'D1');
      expect(d1.salesmen[0]).toMatchObject({ routes: 'Area A', creditGiven: expect.any(Number) });
      expect(d1.closingStockKg).toBeCloseTo(45.6 - 22.8, 3);
      expect(r.body.report).toBeNull();
    });

    it('SO submits with remarks; ZM sees the board and comments; then it is locked', async () => {
      let r = await so.put(`/daily-reports/${pkDate()}`, { remarks: 'Competitor offering 5% in Area A' });
      expect(r.status).toBe(200);
      r = await zm.get('/daily-reports');
      expect(r.body.rows).toHaveLength(1);
      expect(r.body.rows[0]).toMatchObject({ status: 'submitted', remarks: 'Competitor offering 5% in Area A' });
      const reportId = r.body.rows[0].reportId;
      r = await zm.post(`/daily-reports/${reportId}/comment`, { comment: 'Match with SO discount up to 2%' });
      expect(r.body.zmComment).toBe('Match with SO discount up to 2%');
      expect((await so.put(`/daily-reports/${pkDate()}`, { remarks: 'change' })).status).toBe(409);
      const inbox = (await so.get('/inbox')).body;
      expect(inbox.notifications[0]).toMatchObject({ kind: 'report_comment' });
      expect((await so.post(`/daily-reports/${reportId}/comment`, { comment: 'x' })).status).toBe(403);
      r = await zm.get(`/daily-reports/detail?soUserId=${id.soUser}`);
      expect(r.body.report.remarks).toContain('Competitor');
    });
  });

  describe('ZM/SO monthly claim', () => {
    it('needs pending discounts decided first, then claims them once', async () => {
      let r = await so.get(`/claims/zm-so/preview?distributorId=${id.d1}&month=${month()}`);
      expect(r.body).toMatchObject({ pending: 2, lines: [] });
      expect((await so.post('/claims/zm-so', { distributorId: id.d1, month: month() })).body.error.code).toBe('PENDING_DISCOUNTS');
      const soD = (await so.get('/field/discounts?status=pending')).body[0];
      await so.post(`/field/discounts/${soD.id}/confirm`, {});
      const zmD = (await zm.get('/field/discounts?status=pending')).body[0];
      await zm.post(`/field/discounts/${zmD.id}/confirm`, {});
      r = await so.get(`/claims/zm-so/preview?distributorId=${id.d1}&month=${month()}`);
      expect(r.body).toMatchObject({ pending: 0, subtotals: { so: 384, zm: 100 }, total: 484 });
      r = await so.post('/claims/zm-so', { distributorId: id.d1, month: month(), note: 'December' });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ type: 'zm_so_discount', status: 'submitted', claimedAmount: 484 });
      id.claim = r.body.id;
      expect((await so.post('/claims/zm-so', { distributorId: id.d1, month: month() })).body.error.code).toBe('EMPTY_LINES');
    });

    it('accounts approve part of it and the distributor is credited', async () => {
      const c = (await a.get(`/claims/${id.claim}`)).body;
      const zmLine = c.lines.find((l: any) => l.reason === 'zm');
      const r = await a.post(`/claims/${id.claim}/approve`, { lines: [{ lineId: zmLine.id, approvedAmount: 0, rejectReason: 'Not in the plan' }] });
      expect(r.body).toMatchObject({ status: 'credited', approvedAmount: 384 });
    });
  });

  describe('help desk', () => {
    it('a salesman asks for help; admin answers; the salesman rates it', async () => {
      let r = await sm.post('/tickets', { category: 'printer', subject: 'Printer not printing', description: 'It prints blank paper', context: { appVersion: '1.0.0', phone: 'Infinix Hot 30' } });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ status: 'open', ticketNo: expect.stringMatching(/^TKT-/) });
      expect(r.body.context).toMatchObject({ phone: 'Infinix Hot 30', role: 'salesman' });
      id.ticket = r.body.id;
      expect((await a.get('/inbox')).body.notifications.some((n: any) => n.kind === 'ticket_new')).toBe(true);
      expect((await dist.get(`/tickets/${id.ticket}`)).status).toBe(403);
      r = await a.post(`/tickets/${id.ticket}/reply`, { body: 'Turn the paper roll over: thermal side down.' });
      expect(r.body.status).toBe('in_progress');
      expect((await sm.post(`/tickets/${id.ticket}/reply`, { status: 'resolved' })).status).toBe(403);
      r = await a.post(`/tickets/${id.ticket}/reply`, { status: 'resolved' });
      expect(r.body.status).toBe('resolved');
      expect((await sm.get('/inbox')).body.notifications.map((n: any) => n.kind)).toEqual(['ticket_resolved', 'ticket_reply']);
      r = await sm.post(`/tickets/${id.ticket}/rate`, { rating: 5 });
      expect(r.body).toMatchObject({ rating: 5, status: 'closed' });
      expect((await sm.get('/tickets')).body.items).toHaveLength(1);
      expect((await dist.get('/tickets')).body.items).toHaveLength(0);
    });
  });

  describe('announcements', () => {
    it('reach only their audience and can be marked read', async () => {
      await a.post('/announcements', { title: 'New price list from 1st', body: 'Prices change on the 1st.', audience: { roles: ['salesman', 'distributor'] } });
      await a.post('/announcements', { title: 'South zone meeting', body: 'Monday 10 am', audience: { zoneIds: [id.zone2] } });
      let r = await sm.get('/inbox');
      expect(r.body.announcements.map((x: any) => x.title)).toEqual(['New price list from 1st']);
      expect((await so.get('/inbox')).body.announcements).toHaveLength(0);
      await sm.post(`/inbox/announcements/${r.body.announcements[0].id}/read`);
      r = await sm.get('/inbox');
      expect(r.body.announcements[0].read).toBe(true);
      expect((await so.post('/announcements', { title: 'x', body: 'y' })).status).toBe(403);
      expect((await a.get('/announcements')).body[1].reads).toBe(1);
    });
  });

  describe('owner control', () => {
    it('dashboard shows today, month, stock, zones and alerts', async () => {
      const r = await owner.get('/dashboard');
      expect(r.status).toBe(200);
      expect(r.body.mtd.primary).toMatchObject({ kg: 45.6, amount: 90000 });
      expect(r.body.mtd.secondary.kg).toBeCloseTo(13.68, 3);
      expect(r.body.stockKg.central).toBeCloseTo((200 - 10) * 4.56, 2);
      expect(r.body.zones.rows.map((z: any) => z.code)).toEqual(['N', 'S']);
      expect(r.body.top[0].code).toBe('D1');
      expect(r.body.alerts).toHaveProperty('unsyncedPhones');
      expect((await so.get('/dashboard')).status).toBe(403);
    });

    it('monitoring for IT', async () => {
      const r = await a.get('/monitoring');
      expect(r.status).toBe(200);
      expect(r.body.online.length).toBeGreaterThan(0);
      expect(r.body.server.databaseSize).toBeTruthy();
    });

    it('every catalogue report answers, in Excel too', async () => {
      for (const p of ['secondary-sales?by=salesman', 'shop-ageing', 'field-activity', 'booked-delivered', 'day-closing', 'discounts', 'shop-returns', `targets?month=${month()}&level=zone`]) {
        const r = await owner.get(`/reports/${p}`);
        expect([p, r.status]).toEqual([p, 200]);
        expect(r.body.rows).toBeDefined();
      }
      const ag = (await owner.get('/reports/shop-ageing')).body;
      expect(ag.rows.find((x: any) => x.label.includes('Rehman')).d15).toBeCloseTo(13816, 0);
      const x = await owner.get('/reports/secondary-sales?format=xlsx');
      expect(x.headers['content-type']).toContain('spreadsheetml');
    });
  });

  describe('territory transfer', () => {
    it('moves routes, shops with balances, and settled salesmen; history is kept', async () => {
      // The salesman still has stock and an open day: cannot move.
      let r = await a.post('/territory-transfers', { fromDistributorId: id.d1, toDistributorId: id.d2, moveSalesmen: true });
      expect(r.body.error.code).toBe('SALESMAN_NOT_SETTLED');
      expect((await a.post('/territory-transfers', { fromDistributorId: id.d1, toDistributorId: id.d1 })).body.error.code).toBe('SAME_DISTRIBUTOR');
      const before = (await a.get(`/shops/${id.s1}/ledger`)).body.closingBalance;
      r = await a.post('/territory-transfers', { fromDistributorId: id.d1, toDistributorId: id.d2, routeIds: [id.route], closeOld: true, note: 'D1 left' });
      expect(r.status).toBe(201);
      expect(r.body.details.shops).toHaveLength(3);
      expect(r.body.transferNo).toMatch(/^TT-/);
      const shop = (await a.get(`/shops/${id.s1}`)).body;
      expect(shop.distributorId).toBe(id.d2);
      const led = (await a.get(`/shops/${id.s1}/ledger`)).body;
      expect(led.closingBalance).toBe(before);
      expect(led.lines.filter((e: any) => e.docType === 'territory_transfer')).toHaveLength(2);
      expect((await a.get(`/distributors/${id.d1}`)).body.status).toBe('closed');
      expect((await so.post('/territory-transfers', { fromDistributorId: id.d2, toDistributorId: id.d1 })).status).toBe(403);
    });
  });
});

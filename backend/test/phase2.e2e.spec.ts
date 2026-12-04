import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Client, createApp, resetDatabase } from './helpers';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

describe('Phase 2: stock, orders, dispatch, payments, claims', () => {
  let app: INestApplication;
  let a: Client;
  const id: Record<string, string> = {};

  const stockOf = async (kind: string, ownerId: string, productId: string) => {
    const r = await a.get(`/stock?kind=${kind}&ownerId=${ownerId}&productId=${productId}`);
    return r.body.reduce((s: number, x: any) => s + x.qty, 0);
  };
  const balance = async (distId: string) => (await a.get(`/distributors/${distId}/ledger`)).body.closingBalance;

  beforeAll(async () => {
    await resetDatabase();
    app = await createApp();
    a = new Client(app, 'admin-pc');
    expect((await a.login('admin', 'Admin@1234', 'windows')).status).toBe(200);

    id.zone = (await a.post('/zones', { code: 'N', nameEn: 'North' })).body.id;
    id.central = (await a.post('/depots', { code: 'CW', nameEn: 'Central', isCentral: true })).body.id;
    id.depot2 = (await a.post('/depots', { code: 'MUL', nameEn: 'Multan' })).body.id;
    let r = await a.post('/users', { username: 'so1', fullName: 'SO One', roleCode: 'so', zoneId: id.zone });
    id.so = r.body.user.id;
    id.soPass = r.body.temporaryPassword;
    id.d1 = (await a.post('/distributors', { code: 'D1', businessName: 'Dist One', zoneId: id.zone, depotId: id.central, soUserId: id.so, creditMode: 'warning', creditLimit: 100000 })).body.id;
    id.d2 = (await a.post('/distributors', { code: 'D2', businessName: 'Dist Two', zoneId: id.zone, depotId: id.central, creditMode: 'block', creditLimit: 50000 })).body.id;
    r = await a.post('/products', { code: 'P190', nameEn: 'Tea 190g', outerUnit: 'carton', innerUnit: 'pack', innerPerOuter: 24, innerWeightG: 190 });
    id.p1 = r.body.id;
    r = await a.post('/products', { code: 'SCH', nameEn: 'Sachet', outerUnit: 'bag', innerUnit: 'sachet', innerPerOuter: 120, innerWeightG: 10 });
    id.p2 = r.body.id;
    await a.post(`/products/${id.p1}/prices`, { effectiveFrom: '2026-01-01', distributorPrice: 9000, shopPriceOuter: 9480, shopPriceInner: 415 });
    await a.post(`/products/${id.p2}/prices`, { effectiveFrom: '2026-01-01', distributorPrice: 2280, shopPriceOuter: 2400, shopPriceInner: 21 });
  });
  afterAll(async () => app?.close());

  describe('stock', () => {
    it('receives production stock in batches and shows cartons and KG', async () => {
      let r = await a.post('/stock/production-in', {
        depotId: id.central,
        lines: [
          { productId: id.p1, batchNo: 'B1', expiryDate: '2027-06-30', qtyOuter: 100 },
          { productId: id.p1, batchNo: 'B0', expiryDate: '2027-01-31', qtyOuter: 50 },
          { productId: id.p2, batchNo: 'S1', expiryDate: '2027-03-31', qtyOuter: 40 },
        ],
      });
      expect(r.status).toBe(201);
      expect(r.body.docNo).toMatch(/^GRN-\d{4}-000001$/);
      r = await a.get(`/stock?kind=depot&ownerId=${id.central}`);
      const tea = r.body.find((x: any) => x.productId === id.p1);
      expect(tea).toMatchObject({ outer: 150, inner: 0, kg: 684 });
      r = await a.post('/stock/production-in', { depotId: id.central, lines: [{ productId: id.p1, batchNo: 'B1', expiryDate: '2028-01-01', qtyOuter: 1 }] });
      expect(r.body.error.code).toBe('BATCH_EXPIRY_MISMATCH');
    });

    it('transfers oldest expiry first and records transit shortages', async () => {
      let r = await a.post('/transfers', { fromDepotId: id.central, toDepotId: id.depot2, vehicleNo: 'LES-1', lines: [{ productId: id.p1, qtyOuter: 60 }] });
      expect(r.status).toBe(201);
      expect(r.body.status).toBe('in_transit');
      // 50 from B0 (earliest expiry) + 10 from B1
      expect(r.body.lines.map((l: any) => [l.batchNo, l.sent.outer])).toEqual([['B0', 50], ['B1', 10]]);
      const b1 = r.body.lines.find((l: any) => l.batchNo === 'B1');
      r = await a.post(`/transfers/${r.body.id}/receive`, { lines: [{ lineId: b1.id, qtyReceived: 8 * 24 }], note: '2 cartons missing' });
      expect(r.body.status).toBe('received_short');
      expect(await stockOf('depot', id.depot2, id.p1)).toBe(58 * 24);
      expect(await stockOf('depot', id.central, id.p1)).toBe(90 * 24);
    });

    it('refuses to send more than is in stock, with a clear message', async () => {
      const r = await a.post('/transfers', { fromDepotId: id.central, toDepotId: id.depot2, lines: [{ productId: id.p1, qtyOuter: 1000 }] });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('INSUFFICIENT_STOCK');
      expect(r.body.error.message).toContain('need 1000 carton');
    });

    it('moves damaged stock to the returns store and corrects counts with a reason', async () => {
      const batches = (await a.get(`/stock/batches/${id.p1}`)).body;
      id.b1 = batches.find((b: any) => b.batchNo === 'B1').id;
      expect((await a.post('/stock/adjustments', { depotId: id.central, type: 'damage', reason: '', lines: [{ productId: id.p1, batchId: id.b1, qtyOuter: 1 }] })).status).toBe(422);
      let r = await a.post('/stock/adjustments', { depotId: id.central, type: 'damage', reason: 'Wet cartons', lines: [{ productId: id.p1, batchId: id.b1, qtyOuter: 1 }] });
      expect(r.status).toBe(201);
      r = await a.post('/stock/adjustments', { depotId: id.central, type: 'count', reason: 'Monthly count', lines: [{ productId: id.p1, batchId: id.b1, qtyInner: -6 }] });
      expect(r.status).toBe(201);
      expect(await stockOf('depot', id.central, id.p1)).toBe(89 * 24 - 6);
      expect(await stockOf('depot_returns', id.central, id.p1)).toBe(24);
    });
  });

  describe('schemes and orders', () => {
    it('validates scheme rules', async () => {
      const r = await a.post('/schemes', { code: 'BAD', nameEn: 'Bad', type: 'percent', rule: { percent: 150 }, startDate: '2026-01-01', endDate: '2026-12-31' });
      expect(r.status).toBe(422);
    });

    it('applies free goods and % schemes automatically', async () => {
      await a.post('/schemes', { code: 'FREE10', nameEn: 'Buy 10 get 1', type: 'free_goods', rule: { buyQty: 10, freeQty: 1 }, productIds: [id.p1], startDate: '2026-01-01', endDate: '2027-12-31' });
      await a.post('/schemes', { code: 'SCH2', nameEn: 'Sachet 2%', type: 'percent', rule: { percent: 2 }, productIds: [id.p2], startDate: '2026-01-01', endDate: '2027-12-31' });
      // Non-combinable and smaller than the two above together: must not be chosen.
      await a.post('/schemes', { code: 'BIG', nameEn: 'Big order 1%', type: 'order_percent', rule: { minOrderValue: 100000, percent: 1 }, combinable: false, startDate: '2026-01-01', endDate: '2027-12-31' });
      const r = await a.post('/orders/preview', { distributorId: id.d1, lines: [{ productId: id.p1, qtyOuter: 20 }, { productId: id.p2, qtyOuter: 10 }] });
      expect(r.status).toBe(200);
      expect(r.body.gross).toBe(202800);
      expect(r.body.discount).toBe(456);
      expect(r.body.net).toBe(202344);
      const free = r.body.lines.find((l: any) => l.isFree);
      expect(free).toMatchObject({ productId: id.p1, qtyOuter: 2, net: 0 });
      expect(r.body.schemesApplied.map((s: any) => s.code).sort()).toEqual(['FREE10', 'SCH2']);
    });

    it('credit limit: warning lets the order through, block stops it until a payment', async () => {
      let r = await a.post('/orders', { distributorId: id.d1, lines: [{ productId: id.p1, qtyOuter: 20 }, { productId: id.p2, qtyOuter: 10 }], submit: true });
      expect(r.status).toBe(201);
      expect(r.body.status).toBe('submitted');
      expect(r.body.creditCheck.over).toBe(102344);
      id.o1 = r.body.id;

      r = await a.post('/orders', { distributorId: id.d2, lines: [{ productId: id.p1, qtyOuter: 10 }] });
      id.o2 = r.body.id;
      r = await a.post(`/orders/${id.o2}/submit`);
      expect(r.status).toBe(422);
      expect(r.body.error.code).toBe('CREDIT_LIMIT_BLOCKED');
      expect(r.body.error.message).toContain('40,000');

      r = await a.post('/payments', { distributorId: id.d2, method: 'cash', amount: 60000 });
      expect(r.body.status).toBe('verified'); // cash entered by accounts is verified at once
      expect(await balance(id.d2)).toBe(-60000);
      r = await a.post(`/orders/${id.o2}/submit`);
      expect(r.body.status).toBe('submitted');
    });

    it('only released orders can be dispatched', async () => {
      const r = await a.post(`/orders/${id.o1}/dispatch`, {});
      expect(r.body.error.code).toBe('INVALID_STATE');
      expect((await a.post(`/orders/${id.o1}/approve`)).body.status).toBe('ready');
    });
  });

  describe('dispatch and receipt', () => {
    it('dispatches in parts, posts invoices to the ledger, and totals match the order', async () => {
      const order = (await a.get(`/orders/${id.o1}`)).body;
      const tea = order.lines.find((l: any) => l.productId === id.p1 && !l.isFree);
      const free = order.lines.find((l: any) => l.isFree);
      let r = await a.post(`/orders/${id.o1}/dispatch`, { vehicleNo: 'LEA-9', driverName: 'Akram', lines: [{ orderLineId: tea.id, qtyOuter: 7 }, { orderLineId: free.id, qtyOuter: 1 }] });
      expect(r.status).toBe(201);
      expect(r.body.invoiceNo).toMatch(/^INV-/);
      expect(r.body.gatePassNo).toMatch(/^GP-/);
      expect(r.body.net).toBe(63000);
      id.disp1 = r.body.id;
      expect((await a.get(`/orders/${id.o1}`)).body.status).toBe('part_dispatched');

      r = await a.post(`/orders/${id.o1}/dispatch`, { lines: [{ orderLineId: tea.id, qtyOuter: 30 }] });
      expect(r.body.error.code).toBe('QTY_EXCEEDS');

      r = await a.post(`/orders/${id.o1}/dispatch`, {}); // everything remaining
      expect(r.status).toBe(201);
      id.disp2 = r.body.id;
      const done = (await a.get(`/orders/${id.o1}`)).body;
      expect(done.status).toBe('dispatched');
      expect(done.dispatches.reduce((s: number, d: any) => s + d.net, 0)).toBe(202344);
      expect(await balance(id.d1)).toBe(202344);
      // 20 + 2 free cartons left the central depot; sachets too
      expect(await stockOf('depot', id.central, id.p1)).toBe(89 * 24 - 6 - 22 * 24);
      expect(await stockOf('depot', id.central, id.p2)).toBe(30 * 120);
    });

    it('distributor confirms receipt; a shortage becomes a claim', async () => {
      const d = (await a.get(`/dispatches/${id.disp1}`)).body;
      expect(d.totalKg).toBeCloseTo(8 * 4.56, 3);
      const paid = d.lines.find((l: any) => !l.isFree);
      let r = await a.post(`/dispatches/${id.disp1}/receive`, { lines: [{ lineId: paid.id, qtyReceived: paid.qtyOuter - 1 }], note: 'One carton missing' });
      expect(r.body.status).toBe('received_short');
      expect((await a.post(`/dispatches/${id.disp1}/receive`, {})).body.error.code).toBe('INVALID_STATE');
      r = await a.post(`/dispatches/${id.disp2}/receive`, {});
      expect(r.body.status).toBe('received');
      expect(await stockOf('distributor', id.d1, id.p1)).toBe(21 * 24);

      const claims = (await a.get(`/claims?type=dispatch_shortage`)).body.items;
      expect(claims).toHaveLength(1);
      expect(claims[0].claimedAmount).toBe(9000);
      id.shortClaim = claims[0].id;
    });
  });

  describe('claims', () => {
    it('accounts approve a shortage claim and the ledger is credited', async () => {
      const r = await a.post(`/claims/${id.shortClaim}/approve`, {});
      expect(r.body.status).toBe('credited');
      expect(await balance(id.d1)).toBe(202344 - 9000);
    });

    it('return claim: distributor raises, SO verifies, depot receives, accounts approve part', async () => {
      const u = await a.post('/users', { username: 'dist1', fullName: 'Dist One', roleCode: 'distributor', distributorId: id.d1 });
      const dist = new Client(app, 'dist-phone');
      await dist.firstLogin('dist1', u.body.temporaryPassword);
      const photo = await dist.upload('/files', PNG);
      expect(photo.status).toBe(201);
      let r = await dist.post('/claims/returns', {
        distributorId: id.d1,
        photoFileIds: [photo.body.id],
        lines: [{ productId: id.p1, batchNo: 'B1', qtyInner: 12, reason: 'expired', description: 'Torn packs' }],
      });
      expect(r.status).toBe(201);
      expect(r.body.claimedAmount).toBe(4500); // 12 packs x 9000/24
      id.ret = r.body.id;
      expect((await dist.post(`/claims/${id.ret}/approve`, {})).status).toBe(403);

      const so = new Client(app, 'so-phone');
      await so.firstLogin('so1', id.soPass);
      expect((await so.post(`/claims/${id.ret}/verify`, { note: 'Checked at shop' })).body.status).toBe('verified');

      const line = r.body.lines[0];
      r = await a.post(`/claims/${id.ret}/receive`, { lines: [{ lineId: line.id, qtyReceived: 10 }] });
      expect(r.body.status).toBe('received');
      expect(r.body.claimedAmount).toBe(3750);
      expect(await stockOf('depot_returns', id.central, id.p1)).toBe(24 + 10);

      expect((await a.post(`/claims/${id.ret}/approve`, { lines: [{ lineId: line.id, approvedAmount: 3000 }] })).body.error.code).toBe('REASON_REQUIRED');
      r = await a.post(`/claims/${id.ret}/approve`, { lines: [{ lineId: line.id, approvedAmount: 3000, rejectReason: '2 packs outside policy' }] });
      expect(r.body.status).toBe('credited');
      expect(r.body.approvedAmount).toBe(3000);
      expect(r.body.statusHistory.map((h: any) => h.status)).toEqual(['submitted', 'verified', 'received', 'part_approved', 'credited']);
      expect(await balance(id.d1)).toBe(202344 - 9000 - 3000);
    });
  });

  describe('payments', () => {
    let dist: Client;
    beforeAll(async () => {
      dist = new Client(app, 'dist-phone');
      await dist.login('dist1', 'Strong@1234');
    });

    it('needs proof from the field; flags duplicates; verification credits the ledger', async () => {
      let r = await dist.post('/payments', { distributorId: id.d1, method: 'jazzcash', amount: 50000, reference: 'JC-777' });
      expect(r.body.error.code).toBe('PROOF_REQUIRED');
      const slip = await dist.upload('/files', PNG);
      r = await dist.post('/payments', { distributorId: id.d1, method: 'jazzcash', amount: 50000, reference: 'JC-777', proofFileId: slip.body.id });
      expect(r.body.status).toBe('submitted');
      id.pay1 = r.body.id;
      const slip2 = await dist.upload('/files', PNG);
      r = await dist.post('/payments', { distributorId: id.d1, method: 'jazzcash', amount: 50000, reference: 'jc-777', proofFileId: slip2.body.id });
      expect(r.body.duplicate.paymentNo).toMatch(/^PAY-/);
      id.dup = r.body.id;
      expect((await dist.post(`/payments/${id.pay1}/verify`)).status).toBe(403);

      const before = await balance(id.d1);
      expect((await a.post(`/payments/${id.pay1}/verify`)).body.status).toBe('verified');
      expect(await balance(id.d1)).toBe(before - 50000);
      expect((await a.post(`/payments/${id.dup}/reject`, {})).body.error.code).toBe('REASON_REQUIRED');
      expect((await a.post(`/payments/${id.dup}/reject`, { note: 'Same screenshot sent twice' })).body.status).toBe('rejected');
      expect((await a.get('/payments?duplicatesOnly=true')).body.total).toBe(1);
    });

    it('cheque: received, deposited, cleared, then bounced reverses the credit', async () => {
      let r = await a.post('/payments', { distributorId: id.d1, method: 'cheque', amount: 25000, reference: 'CHQ-1001', chequeDate: '2026-12-10', bankName: 'HBL' });
      expect(r.body.status).toBe('received');
      const chq = r.body.id;
      const due = await a.get('/payments?chequesDueInDays=30');
      expect(due.body.items.map((p: any) => p.id)).toContain(chq);
      expect((await a.post(`/payments/${chq}/verify`)).body.error.code).toBe('INVALID_STATE');
      const before = await balance(id.d1);
      await a.post(`/payments/${chq}/deposit`);
      expect((await a.post(`/payments/${chq}/clear`)).body.status).toBe('cleared');
      expect(await balance(id.d1)).toBe(before - 25000);
      r = await a.post(`/payments/${chq}/bounce`, { note: 'Insufficient funds' });
      expect(r.body.status).toBe('bounced');
      expect(r.body.distributorBounceCount).toBe(1);
      expect(await balance(id.d1)).toBe(before);
    });

    it('proof files are private to the distributor and office', async () => {
      const p = (await a.get(`/payments/${id.pay1}`)).body;
      const u = await a.post('/users', { username: 'dist2', fullName: 'Dist Two', roleCode: 'distributor', distributorId: id.d2 });
      const other = new Client(app, 'other-phone');
      await other.firstLogin('dist2', u.body.temporaryPassword);
      expect((await other.get(`/files/${p.proofFileId}`)).status).toBe(403);
      const own = await dist.get(`/files/${p.proofFileId}`);
      expect(own.status).toBe(200);
      expect(own.headers['content-type']).toBe('image/png');
      // Not an image or PDF
      expect((await dist.upload('/files', Buffer.from('MZ fake exe'))).body.error.code).toBe('FILE_TYPE');
    });
  });

  describe('reports and scope', () => {
    it('primary sales in cartons, KG and rupees', async () => {
      const r = await a.get('/reports/primary-sales?from=2026-01-01&to=2027-12-31&groupBy=product');
      const tea = r.body.rows.find((x: any) => x.label.startsWith('P190'));
      expect(tea).toMatchObject({ outer: 22, kg: 100.32, net: 180000 });
      expect(r.body.totals.net).toBe(202344);
      const x = await a.get('/reports/receivables?format=xlsx');
      expect(x.headers['content-type']).toContain('spreadsheetml');
    });

    it('receivables show balance, over-limit and bounced cheques', async () => {
      const r = await a.get('/reports/receivables');
      const d1 = r.body.rows.find((x: any) => x.code === 'D1');
      expect(d1.balance).toBe(202344 - 9000 - 3000 - 50000);
      expect(d1.overLimit).toBe(d1.balance - 100000);
      expect(d1.bounced).toBe(1);
    });

    it('a depot keeper works only with their own depot', async () => {
      const u = await a.post('/users', { username: 'keeper2', fullName: 'Keeper', roleCode: 'depot_keeper', depotId: id.depot2 });
      const k = new Client(app, 'keeper-pc');
      await k.firstLogin('keeper2', u.body.temporaryPassword);
      const r = await k.get('/stock');
      expect(new Set(r.body.map((x: any) => x.ownerId))).toEqual(new Set([id.depot2]));
      expect((await k.post('/stock/production-in', { depotId: id.central, lines: [] })).status).toBe(403);
      const t = await k.post('/transfers', { fromDepotId: id.central, toDepotId: id.depot2, lines: [{ productId: id.p1, qtyOuter: 1 }] });
      expect(t.body.error.code).toBe('OUT_OF_SCOPE');
    });

    it('existing roles receive new permissions on upgrade, without undoing removals', async () => {
      const ds = app.get(DataSource);
      // Simulate an installation from before Phase 2 where the admin had removed 'shops.view' from SOs.
      await ds.query(`UPDATE roles SET permissions = array_remove(permissions, 'orders.view'), seeded_permissions = array_remove(seeded_permissions, 'orders.view') WHERE code = 'so'`);
      await ds.query(`UPDATE roles SET permissions = array_remove(permissions, 'shops.view') WHERE code = 'so'`);
      const { seedRoles } = await import('../src/database/seed-roles');
      await ds.transaction((m) => seedRoles(m));
      const [so] = await ds.query(`SELECT permissions FROM roles WHERE code = 'so'`);
      expect(so.permissions).toContain('orders.view');
      expect(so.permissions).not.toContain('shops.view');
    });
  });

  it('every step is in the audit log', async () => {
    const r = await request(app.getHttpServer()).get('/api/v1/audit?entity=order&pageSize=100').set('Authorization', `Bearer ${a.token}`);
    const actions = r.body.items.map((x: any) => x.action);
    expect(actions).toEqual(expect.arrayContaining(['create', 'submit', 'approve', 'dispatch']));
  });
});

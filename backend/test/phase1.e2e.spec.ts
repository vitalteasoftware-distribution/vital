import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import * as ExcelJS from 'exceljs';
import { Client, createApp, resetDatabase } from './helpers';

async function xlsx(headers: string[], rows: unknown[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data');
  ws.addRow(headers);
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('Phase 1 API', () => {
  let app: INestApplication;
  const admin = () => new Client(app, 'admin-pc');
  let a: Client;
  const ids: Record<string, string> = {};
  const temp: Record<string, string> = {};

  beforeAll(async () => {
    await resetDatabase();
    app = await createApp();
    a = admin();
    expect((await a.login('admin', 'Admin@1234', 'windows')).status).toBe(200);
  });
  afterAll(async () => app?.close());

  describe('auth', () => {
    it('health is public', async () => {
      const r = await request(app.getHttpServer()).get('/api/v1/health');
      expect(r.status).toBe(200);
      expect(r.body.status).toBe('ok');
    });

    it('rejects requests without a token, in the caller language', async () => {
      const r = await request(app.getHttpServer()).get('/api/v1/users').set('Accept-Language', 'ur');
      expect(r.status).toBe(401);
      expect(r.body.error.code).toBe('UNAUTHORIZED');
      expect(r.body.error.message).toBe('براہ کرم دوبارہ لاگ اِن کریں۔');
    });

    it('wrong password gives a bilingual error and locks after 5 attempts', async () => {
      const c = new Client(app);
      let r = await c.login('admin', 'wrong');
      expect(r.status).toBe(401);
      expect(r.body.error.code).toBe('INVALID_CREDENTIALS');
      for (let i = 0; i < 4; i++) r = await c.login('admin', 'wrong');
      expect(r.body.error.code).toBe('ACCOUNT_LOCKED');
      r = await c.login('admin', 'Admin@1234');
      expect(r.body.error.code).toBe('ACCOUNT_LOCKED');
      // unlock for the remaining tests
      const { DataSource } = await import('typeorm');
      const ds = app.get(DataSource);
      await ds.query(`UPDATE users SET locked_until = NULL, failed_logins = 0 WHERE username = 'admin'`);
    });

    it('refresh tokens rotate and an old one cannot be reused', async () => {
      const c = new Client(app, 'admin-pc-2');
      await c.login('admin', 'Admin@1234', 'windows');
      const old = c.refreshToken;
      const r1 = await request(app.getHttpServer()).post('/api/v1/auth/refresh').send({ refreshToken: old });
      expect(r1.status).toBe(200);
      expect(r1.body.refreshToken).not.toBe(old);
      const r2 = await request(app.getHttpServer()).post('/api/v1/auth/refresh').send({ refreshToken: old });
      expect(r2.status).toBe(401);
    });

    it('old app versions are told to update', async () => {
      expect((await a.put('/settings/app.min_version', { value: { android: '1.2.0', windows: '1.0.0' } })).status).toBe(200);
      const r = await a.get('/auth/me').set('X-Platform', 'android').set('X-App-Version', '1.1.9');
      expect(r.status).toBe(426);
      expect(r.body.error.message).toContain('1.2.0');
      const ok = await a.get('/auth/me').set('X-Platform', 'android').set('X-App-Version', '1.2.0');
      expect(ok.status).toBe(200);
      await a.put('/settings/app.min_version', { value: { android: '1.0.0', windows: '1.0.0' } });
    });

    it('rejects an invalid setting value', async () => {
      const r = await a.put('/settings/security.max_failed_logins', { value: 'five' });
      expect(r.status).toBe(422);
      expect(r.body.error.code).toBe('SETTING_INVALID');
    });
  });

  describe('organisation and users', () => {
    it('creates zones and depots; only one central warehouse', async () => {
      let r = await a.post('/zones', { code: 'Z-NORTH', nameEn: 'North', nameUr: 'شمال' });
      expect(r.status).toBe(201);
      ids.zoneN = r.body.id;
      ids.zoneS = (await a.post('/zones', { code: 'Z-SOUTH', nameEn: 'South' })).body.id;
      expect((await a.post('/zones', { code: 'Z-NORTH', nameEn: 'Dup' })).status).toBe(409);
      r = await a.post('/depots', { code: 'CW', nameEn: 'Central Warehouse', isCentral: true });
      expect(r.status).toBe(201);
      ids.central = r.body.id;
      expect((await a.post('/depots', { code: 'CW2', nameEn: 'Another', isCentral: true })).status).toBe(422);
      ids.depotLhr = (await a.post('/depots', { code: 'D-LHR', nameEn: 'Lahore Depot' })).body.id;
    });

    it('creates a ZM, an SO under the ZM, and checks hierarchy rules', async () => {
      let r = await a.post('/users', { username: '03001110001', fullName: 'Tariq ZM', roleCode: 'zm', zoneId: ids.zoneN });
      expect(r.status).toBe(201);
      expect(r.body.temporaryPassword).toMatch(/^Tea-\d{4}-[a-z]{3}$/);
      ids.zm = r.body.user.id;
      temp.zm = r.body.temporaryPassword;

      r = await a.post('/users', { username: 'so-no-zone', fullName: 'X', roleCode: 'so' });
      expect(r.status).toBe(422);
      expect(r.body.error.code).toBe('HIERARCHY_INVALID');

      r = await a.post('/users', { username: 'so-wrong-zm', fullName: 'X', roleCode: 'so', zoneId: ids.zoneS, supervisorId: ids.zm });
      expect(r.status).toBe(422);

      r = await a.post('/users', { username: '03001110002', fullName: 'Imran SO', roleCode: 'so', zoneId: ids.zoneN, supervisorId: ids.zm });
      expect(r.status).toBe(201);
      ids.so = r.body.user.id;
      temp.so = r.body.temporaryPassword;

      r = await a.post('/users', { username: 'so-south', fullName: 'South SO', roleCode: 'so', zoneId: ids.zoneS });
      ids.soSouth = r.body.user.id;
      temp.soSouth = r.body.temporaryPassword;

      r = await a.post('/users', { username: '03001110002', fullName: 'Dup', roleCode: 'so', zoneId: ids.zoneN });
      expect(r.status).toBe(409);
    });

    it('distributor needs an SO from the same zone', async () => {
      const base = { businessName: 'Al-Madina Traders', zoneId: ids.zoneN, depotId: ids.depotLhr, creditLimit: 500000, creditMode: 'warning' };
      let r = await a.post('/distributors', { ...base, code: 'D001', soUserId: ids.soSouth });
      expect(r.status).toBe(422);
      r = await a.post('/distributors', { ...base, code: 'D001', soUserId: ids.so });
      expect(r.status).toBe(201);
      expect(r.body.creditLimit).toBe(500000);
      ids.d1 = r.body.id;
      r = await a.post('/distributors', { code: 'D002', businessName: 'Khan Brothers', zoneId: ids.zoneS, depotId: ids.central, soUserId: ids.soSouth });
      ids.d2 = r.body.id;
    });

    it('temporary password must be changed before anything else; weak passwords rejected', async () => {
      const zm = new Client(app);
      expect((await zm.login('03001110001', temp.zm)).status).toBe(200);
      let r = await zm.get('/distributors');
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
      r = await zm.post('/auth/change-password', { currentPassword: temp.zm, newPassword: 'short' });
      expect(r.body.error.code).toBe('WEAK_PASSWORD');
      r = await zm.post('/auth/change-password', { currentPassword: temp.zm, newPassword: 'Strong@1234' });
      expect(r.status).toBe(200);
      r = await zm.get('/distributors');
      expect(r.status).toBe(200);
      expect(r.body.items.map((d: any) => d.code)).toEqual(['D001']); // own zone only
    });

    it('field users are bound to one phone until the admin resets it', async () => {
      const so = new Client(app, 'phone-A');
      await so.firstLogin('03001110002', temp.so);
      const other = new Client(app, 'phone-B');
      let r = await other.login('03001110002', 'Strong@1234');
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('DEVICE_MISMATCH');
      expect((await a.post(`/users/${ids.so}/reset-device`)).status).toBe(200);
      // old phone's session is gone
      expect((await so.get('/auth/me')).status).toBe(401);
      r = await other.login('03001110002', 'Strong@1234');
      expect(r.status).toBe(200);
      // SO sees only own distributors and cannot open another zone's distributor
      expect((await other.get('/distributors')).body.items.map((d: any) => d.code)).toEqual(['D001']);
      r = await other.get(`/distributors/${ids.d2}`);
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('OUT_OF_SCOPE');
      // SO cannot create distributors or read the audit log
      expect((await other.post('/distributors', { code: 'X' })).status).toBe(403);
      expect((await other.get('/audit')).status).toBe(403);
    });

    it('distributor manages own salesmen, routes and shops only', async () => {
      let r = await a.post('/users', { username: 'dist1', fullName: 'Haji Rasheed', roleCode: 'distributor', distributorId: ids.d1 });
      const dist = new Client(app);
      await dist.firstLogin('dist1', r.body.temporaryPassword);

      r = await dist.post('/users', { username: 'ali-sm', fullName: 'Ali', roleCode: 'salesman', distributorId: ids.d1, vehicleNo: 'LEA-1234' });
      expect(r.status).toBe(201);
      ids.salesman = r.body.user.id;
      temp.salesman = r.body.temporaryPassword;
      r = await dist.post('/users', { username: 'bad1', fullName: 'X', roleCode: 'salesman', distributorId: ids.d2 });
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('ROLE_NOT_ALLOWED');
      r = await dist.post('/users', { username: 'bad2', fullName: 'X', roleCode: 'so', zoneId: ids.zoneN });
      expect(r.status).toBe(403);

      r = await dist.post(`/distributors/${ids.d1}/routes`, { code: 'A', nameEn: 'Area A', weekdays: [4, 1, 1], salesmanUserId: ids.salesman });
      expect(r.status).toBe(201);
      expect(r.body.weekdays).toEqual([1, 4]);
      ids.routeA = r.body.id;
      ids.routeB = (await dist.post(`/distributors/${ids.d1}/routes`, { code: 'B', nameEn: 'Area B', weekdays: [2, 5] })).body.id;
      expect((await dist.post(`/distributors/${ids.d2}/routes`, { code: 'A', nameEn: 'x', weekdays: [] })).status).toBe(403);

      r = await dist.post('/shops', { distributorId: ids.d1, routeId: ids.routeA, shopName: 'Rehman Kiryana', phone: '03005550001' });
      expect(r.status).toBe(201);
      expect(r.body.code).toMatch(/^SH\d{6}$/);
      ids.shop1 = r.body.id;
      await dist.post('/shops', { distributorId: ids.d1, routeId: ids.routeB, shopName: 'Shah Store' });
      r = await dist.post('/shops', { distributorId: ids.d1, routeId: ids.routeA, shopName: 'Moving shop' });
      expect((await dist.patch(`/shops/${r.body.id}`, { distributorId: ids.d2 })).status).toBe(422);

      // Salesman sees only shops on his own route
      const sm = new Client(app);
      await sm.firstLogin('ali-sm', temp.salesman);
      r = await sm.get('/shops');
      expect(r.status).toBe(200);
      expect(r.body.items.map((s: any) => s.shopName).sort()).toEqual(['Moving shop', 'Rehman Kiryana']);
      expect((await sm.post('/shops', { distributorId: ids.d1, shopName: 'x' })).status).toBe(403);
    });

    it('blocked users are signed out with ACCOUNT_DISABLED', async () => {
      const sm = new Client(app);
      // salesman's phone was bound in the previous test; reset it so this client can log in
      await a.post(`/users/${ids.salesman}/reset-device`);
      expect((await sm.login('ali-sm', 'Strong@1234')).status).toBe(200);
      await a.post(`/users/${ids.salesman}/status`, { status: 'blocked' });
      const r = await sm.get('/auth/me');
      expect(r.status).toBe(401);
      expect(r.body.error.code).toBe('ACCOUNT_DISABLED');
      expect((await sm.login('ali-sm', 'Strong@1234')).body.error.code).toBe('ACCOUNT_DISABLED');
      await a.post(`/users/${ids.salesman}/status`, { status: 'active' });
    });
  });

  describe('products and prices', () => {
    it('creates a product with KG per carton and dated prices', async () => {
      let r = await a.post('/products', {
        code: 'VT-190', nameEn: 'Vital Tea 190g', nameUr: 'وائٹل ٹی 190 گرام', outerUnit: 'carton', innerUnit: 'pack', innerPerOuter: 24, innerWeightG: 190,
      });
      expect(r.status).toBe(201);
      expect(r.body.kgPerOuter).toBe(4.56);
      ids.p190 = r.body.id;
      r = await a.post(`/products/${ids.p190}/prices`, { effectiveFrom: '2026-01-01', distributorPrice: 4500, shopPriceOuter: 4800, shopPriceInner: 205 });
      expect(r.status).toBe(201);
      r = await a.post(`/products/${ids.p190}/prices`, { effectiveFrom: '2099-01-01', distributorPrice: 9999, shopPriceOuter: 9999, shopPriceInner: 999 });
      expect(r.status).toBe(201);
      r = await a.post(`/products/${ids.p190}/prices`, { effectiveFrom: '2026-01-01', distributorPrice: 1, shopPriceOuter: 1, shopPriceInner: 1 });
      expect(r.status).toBe(409);
      r = await a.get('/products');
      expect(r.body.items[0].price.distributorPrice).toBe(4500); // future price not applied yet
      r = await a.get('/products?date=2099-06-01');
      expect(r.body.items[0].price.distributorPrice).toBe(9999);
      expect((await a.get(`/products/${ids.p190}/prices`)).body).toHaveLength(2);
    });
  });

  describe('ledger', () => {
    it('posts one opening balance per distributor and shows the statement', async () => {
      let r = await a.post(`/distributors/${ids.d1}/opening-balance`, { amount: 125000.5, asOf: '2026-11-30' });
      expect(r.status).toBe(201);
      expect(r.body.closingBalance).toBe(125000.5);
      r = await a.post(`/distributors/${ids.d1}/opening-balance`, { amount: 1, asOf: '2026-11-30' });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('OPENING_EXISTS');
      r = await a.get('/distributors?q=D001');
      expect(r.body.items[0].balance).toBe(125000.5);
    });
  });

  describe('excel import', () => {
    it('serves a template with headers and Urdu instructions', async () => {
      const r = await a.get('/imports/templates/shops').buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      expect(r.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(r.body);
      expect(wb.getWorksheet('Data')!.getRow(1).getCell(1).value).toBe('distributor_code*');
      expect(String(wb.getWorksheet('Instructions')!.getRow(2).getCell(3).value)).toContain('ڈسٹری بیوٹر');
    });

    const headers = ['distributor_code*', 'route_code', 'shop_code', 'shop_name*', 'shop_name_urdu', 'owner_name', 'phone', 'whatsapp', 'address', 'category', 'opening_balance'];

    it('lists every error and saves nothing when the file is wrong', async () => {
      const file = await xlsx(headers, [
        ['D001', 'A', '', 'Good Shop', '', '', '0300', '', '', 'retail', 1000],
        ['NOPE', 'A', '', 'Unknown dist', '', '', '', '', '', '', 0],
        ['D001', 'A', '', 'Bad amount', '', '', '', '', '', 'shop', 'abc'],
        ['D001', 'A', '', 'Good Shop', '', '', '0300', '', '', '', 0],
      ]);
      const r = await a.upload('/imports/shops', file, { cutoffDate: '2026-11-30' });
      expect(r.status).toBe(201);
      expect(r.body.status).toBe('has_errors');
      const msgs = r.body.errors.map((e: any) => `${e.row}:${e.column}`);
      expect(msgs).toEqual(expect.arrayContaining(['3:distributor_code', '4:category', '4:opening_balance', '5:shop_name']));
      const commit = await a.post(`/imports/${r.body.id}/commit`);
      expect(commit.status).toBe(422);
      expect(commit.body.error.code).toBe('IMPORT_HAS_ERRORS');
    });

    it('imports shops with balances, creates missing routes, and only once', async () => {
      const file = await xlsx(headers, [
        ['D001', 'A', '', 'Bismillah Store', 'بسم اللہ اسٹور', 'Aslam', '03001234567', '', 'Main Bazar', 'retail', 5000],
        ['D001', 'C', 'SHX-1', 'Hotel Karachi', '', '', '', '', '', 'hotel', -200],
        ['D001', '', '', 'No route shop', '', '', '', '', '', '', ''],
      ]);
      const r = await a.upload('/imports/shops', file, { cutoffDate: '2026-11-30' });
      expect(r.body.status).toBe('validated');
      const c = await a.post(`/imports/${r.body.id}/commit`);
      expect(c.status).toBe(200);
      expect(c.body.result).toEqual({ shopsCreated: 3, routesCreated: 1, balancesPosted: 2 });
      expect((await a.post(`/imports/${r.body.id}/commit`)).body.error.code).toBe('IMPORT_ALREADY_COMMITTED');
      const shops = await a.get('/shops?q=Bismillah');
      expect(shops.body.items[0].balance).toBe(5000);
      expect(shops.body.items[0].whatsapp).toBe('03001234567');
      expect(shops.body.items[0].visitOrder).toBe(3); // after the 2 shops already on route A
      expect(shops.body.items[0].routeCode).toBe('A');
      const hotel = await a.get('/shops?q=SHX-1');
      expect(hotel.body.items[0].balance).toBe(-200);
    });

    it('requires a cut-off date for balances', async () => {
      const file = await xlsx(['distributor_code', 'opening_balance'], [['D002', 1000]]);
      let r = await a.upload('/imports/distributor_balances', file);
      expect(r.body.status).toBe('has_errors');
      r = await a.upload('/imports/distributor_balances', file, { cutoffDate: '2026-11-30' });
      expect(r.body.status).toBe('validated');
      expect((await a.post(`/imports/${r.body.id}/commit`)).body.result).toEqual({ balancesPosted: 1 });
      const again = await a.upload('/imports/distributor_balances', file, { cutoffDate: '2026-11-30' });
      expect(again.body.errors[0].message).toMatch(/already posted/);
    });

    it('imports products with prices', async () => {
      const file = await xlsx(
        ['code', 'name_en', 'name_ur', 'outer_unit', 'inner_unit', 'inner_per_outer', 'inner_weight_g', 'barcode', 'distributor_price', 'shop_price_outer', 'shop_price_inner', 'mrp_inner'],
        [
          ['VT-SCH', 'Vital Sachet', 'وائٹل ساشے', 'bag', 'sachet', 100, 10, '', 1800, 1950, 20.5, 22],
          ['VT-475', 'Vital Tea 475g', '', 'carton', 'pack', 12, 475, '', '', '', '', ''],
        ],
      );
      const r = await a.upload('/imports/products', file);
      expect(r.body.status).toBe('validated');
      const c = await a.post(`/imports/${r.body.id}/commit`);
      expect(c.body.result).toEqual({ productsCreated: 2, productsUpdated: 0, pricesAdded: 1 });
      const p = await a.get('/products?q=VT-SCH');
      expect(p.body.items[0].kgPerOuter).toBe(1);
      expect(p.body.items[0].price.shopPriceInner).toBe(20.5);
    });

    it('imports users and returns their temporary passwords once', async () => {
      const file = await xlsx(
        ['username', 'full_name', 'full_name_urdu', 'phone', 'role', 'zone_code', 'depot_code', 'distributor_code', 'supervisor_username', 'vehicle_no'],
        [
          ['zm-south', 'Kashif', '', '', 'zm', 'Z-SOUTH', '', '', '', ''],
          ['so-south-2', 'Bilal', '', '', 'so', 'Z-SOUTH', '', '', 'zm-south', ''],
          ['sm-khan', 'Usman', '', '', 'salesman', '', '', 'D002', '', 'KHI-1'],
          ['bad-so', 'X', '', '', 'so', '', '', '', '', ''],
        ],
      );
      let r = await a.upload('/imports/users', file);
      expect(r.body.status).toBe('has_errors');
      expect(r.body.errors).toEqual([{ row: 5, column: 'zone_code', message: 'Required for role so' }]);
      const good = await xlsx(
        ['username', 'full_name', 'role', 'zone_code', 'distributor_code', 'supervisor_username', 'vehicle_no'],
        [
          ['zm-south', 'Kashif', 'zm', 'Z-SOUTH', '', '', ''],
          ['so-south-2', 'Bilal', 'so', 'Z-SOUTH', '', 'zm-south', ''],
          ['sm-khan', 'Usman', 'salesman', '', 'D002', '', 'KHI-1'],
        ],
      );
      r = await a.upload('/imports/users', good);
      const c = await a.post(`/imports/${r.body.id}/commit`);
      expect(c.body.result).toEqual({ usersCreated: 3 });
      expect(c.body.temporaryPasswords).toHaveLength(3);
      const job = await a.get(`/imports/${r.body.id}`);
      expect(JSON.stringify(job.body)).not.toContain(c.body.temporaryPasswords[0].temporaryPassword);
      const so2 = await a.get('/users?q=so-south-2');
      expect(so2.body.items[0].supervisorId).toBeTruthy();
    });
  });

  describe('audit log', () => {
    it('records who changed what', async () => {
      await a.patch(`/distributors/${ids.d1}`, { creditLimit: 750000 });
      const r = await a.get(`/audit?entity=distributor&entityId=${ids.d1}`);
      expect(r.status).toBe(200);
      const upd = r.body.items.find((x: any) => x.action === 'update');
      expect(upd.before).toEqual({ id: ids.d1, creditLimit: 50000000 });
      expect(upd.after).toEqual({ id: ids.d1, creditLimit: 75000000 });
      const users = await a.get('/audit?entity=user');
      expect(JSON.stringify(users.body)).not.toContain('passwordHash');
    });
  });
});

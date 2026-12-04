import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import * as ExcelJS from 'exceljs';
import { ImportJob, ImportRowError, ImportType } from './import-job.entity';
import { IMPORT_SPECS } from './import-specs';
import { AppError } from '../../common/app-error';
import { AuthUser } from '../../common/auth-user';
import { Depot, Distributor, RouteEntity, Shop, Zone } from '../org/org.entities';
import { Product, ProductPrice } from '../products/product.entities';
import { User } from '../users/user.entity';
import { Role } from '../rbac/role.entity';
import { LedgerEntry } from '../ledger/ledger-entry.entity';
import { AuditService } from '../audit/audit.service';
import { ScopeService } from '../org/scope.service';
import { toPaisa } from '../../common/money';
import { hashPassword, temporaryPassword } from '../../common/password';
import { pageOf, PageQuery } from '../../common/pagination';

const MAX_ROWS = 20000;
type Row = Record<string, string | number | null> & { _row: number };

/** Reads a cell as plain text/number whatever Excel stored (rich text, formula, hyperlink, date). */
function cellValue(v: ExcelJS.CellValue): string | number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return v.trim() === '' ? null : v.trim();
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const o = v as any;
    if ('result' in o) return cellValue(o.result);
    if ('richText' in o) return cellValue(o.richText.map((t: any) => t.text).join(''));
    if ('text' in o) return cellValue(o.text);
  }
  return String(v);
}

const normHeader = (h: unknown) => String(h ?? '').trim().toLowerCase().replace(/\*/g, '').replace(/[\s\-]+/g, '_');

@Injectable()
export class ImportsService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(ImportJob) private readonly jobs: Repository<ImportJob>,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
  ) {}

  /** Builds the Excel template: data sheet with headers + an English/Urdu instructions sheet. */
  async template(type: ImportType): Promise<Buffer> {
    const spec = IMPORT_SPECS[type];
    if (!spec) throw AppError.notFound('import');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Data');
    ws.addRow(spec.columns.map((c) => (c.required ? `${c.key}*` : c.key)));
    ws.getRow(1).font = { bold: true };
    ws.columns.forEach((col) => (col.width = 22));
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    const help = wb.addWorksheet('Instructions');
    help.addRow(['Column', 'Meaning', 'تفصیل', 'Required / لازمی']).font = { bold: true };
    for (const c of spec.columns) help.addRow([c.key, c.en + (c.allowed ? ` (${c.allowed.join(', ')})` : ''), c.ur, c.required ? 'Yes / ہاں' : '']);
    help.addRow([]);
    help.addRow(['Fill the "Data" sheet only. Keep the header row unchanged.', '', 'صرف "Data" شیٹ بھریں۔ پہلی قطار (ہیڈر) تبدیل نہ کریں۔']);
    help.columns = [{ width: 22 }, { width: 50 }, { width: 50 }, { width: 16 }];
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  private async parse(type: ImportType, buffer: Buffer): Promise<{ rows: Row[]; errors: ImportRowError[] }> {
    const spec = IMPORT_SPECS[type];
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buffer as any);
    } catch {
      throw new AppError('IMPORT_BAD_FILE', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    const ws = wb.getWorksheet('Data') ?? wb.worksheets[0];
    if (!ws) throw new AppError('IMPORT_BAD_FILE', HttpStatus.UNPROCESSABLE_ENTITY);
    const headerRow = ws.getRow(1);
    const colIndex = new Map<string, number>();
    headerRow.eachCell((cell, col) => colIndex.set(normHeader(cellValue(cell.value)), col));
    const errors: ImportRowError[] = [];
    for (const c of spec.columns) if (c.required && !colIndex.has(c.key)) errors.push({ row: 1, column: c.key, message: 'Missing column' });
    if (errors.length) return { rows: [], errors };

    const rows: Row[] = [];
    ws.eachRow((r, rowNo) => {
      if (rowNo === 1) return;
      const row: Row = { _row: rowNo };
      let empty = true;
      for (const c of spec.columns) {
        const idx = colIndex.get(c.key);
        let v = idx ? cellValue(r.getCell(idx).value) : null;
        if (v !== null) empty = false;
        if (v !== null && (c.type === 'number' || c.type === 'int')) {
          const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
          if (!Number.isFinite(n) || (c.type === 'int' && !Number.isInteger(n))) {
            errors.push({ row: rowNo, column: c.key, message: `Not a ${c.type === 'int' ? 'whole number' : 'number'}: "${v}"` });
          } else v = n;
        } else if (v !== null) v = String(v);
        if (v !== null && c.allowed) {
          v = String(v).toLowerCase();
          if (!c.allowed.includes(v)) errors.push({ row: rowNo, column: c.key, message: `Must be one of: ${c.allowed.join(', ')}` });
        }
        if (v === null && c.required) errors.push({ row: rowNo, column: c.key, message: 'Required' });
        row[c.key] = v;
      }
      if (!empty) rows.push(row);
    });
    if (rows.length > MAX_ROWS) errors.push({ row: 0, column: '', message: `Too many rows (max ${MAX_ROWS})` });
    if (!rows.length && !errors.length) errors.push({ row: 0, column: '', message: 'The sheet has no data rows' });
    return { rows, errors };
  }

  /** Uploads and validates; nothing is saved to master data until commit. */
  async upload(type: ImportType, file: { buffer: Buffer; originalname: string }, cutoffDate: string | undefined, actor: AuthUser) {
    const spec = IMPORT_SPECS[type];
    if (!spec) throw AppError.notFound('import');
    const { rows, errors } = await this.parse(type, file.buffer);
    if (spec.needsCutoff && !cutoffDate) errors.push({ row: 0, column: 'cutoffDate', message: 'Cut-off date is required' });
    // Header problems stop here; otherwise report every row error in one go.
    if (!errors.some((e) => e.row <= 1)) await this.validate(type, rows, errors, actor, cutoffDate ?? null);
    errors.sort((a, b) => a.row - b.row);
    const job = await this.jobs.save(
      this.jobs.create({
        type,
        fileName: file.originalname,
        status: errors.length ? 'has_errors' : 'validated',
        cutoffDate: cutoffDate ?? null,
        rowsTotal: rows.length,
        errors: errors.slice(0, 1000),
        rows: errors.length ? [] : rows,
        createdBy: actor.id,
      }),
    );
    await this.audit.log({ actor, action: 'import_upload', entity: 'import', entityId: job.id, after: { type, file: file.originalname, rows: rows.length, errors: errors.length } });
    return this.view(job);
  }

  private view(job: ImportJob) {
    const { rows, ...rest } = job;
    void rows;
    return { ...rest, errorCount: job.errors.length };
  }

  private dupCheck(rows: Row[], key: (r: Row) => string | null, column: string, errors: ImportRowError[]) {
    const seen = new Map<string, number>();
    for (const r of rows) {
      const k = key(r);
      if (!k) continue;
      if (seen.has(k)) errors.push({ row: r._row, column, message: `Duplicate of row ${seen.get(k)}` });
      else seen.set(k, r._row);
    }
  }

  private async validate(type: ImportType, rows: Row[], errors: ImportRowError[], actor: AuthUser, cutoffDate: string | null) {
    const m = this.ds.manager;
    const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
    if (type === 'shops' || type === 'distributor_balances' || type === 'users') {
      const codes = [...new Set(rows.map((r) => s(r.distributor_code)).filter(Boolean))] as string[];
      const found = codes.length ? await m.getRepository(Distributor).find({ where: { code: In(codes) } }) : [];
      const byCode = new Map(found.map((d) => [d.code, d]));
      for (const r of rows) {
        const code = s(r.distributor_code);
        if (!code) continue;
        const d = byCode.get(code);
        if (!d) errors.push({ row: r._row, column: 'distributor_code', message: `Distributor "${code}" not found` });
        else if (!(await this.scope.canSeeDistributor(actor, d.id))) errors.push({ row: r._row, column: 'distributor_code', message: 'Outside your area' });
      }
      if (type === 'distributor_balances') {
        this.dupCheck(rows, (r) => s(r.distributor_code), 'distributor_code', errors);
        const ids = found.map((d) => d.id);
        const existing = ids.length
          ? await m.getRepository(LedgerEntry).find({ where: { accountType: 'distributor', docType: 'opening', accountId: In(ids) } })
          : [];
        const has = new Set(existing.map((e) => e.accountId));
        for (const r of rows) {
          const d = byCode.get(s(r.distributor_code) ?? '');
          if (d && has.has(d.id)) errors.push({ row: r._row, column: 'opening_balance', message: 'Opening balance already posted' });
        }
      }
      if (type === 'shops') {
        this.dupCheck(rows, (r) => s(r.shop_code), 'shop_code', errors);
        this.dupCheck(rows, (r) => `${s(r.distributor_code)}|${s(r.shop_name)?.toLowerCase()}|${s(r.phone) ?? ''}`, 'shop_name', errors);
        const shopCodes = rows.map((r) => s(r.shop_code)).filter(Boolean) as string[];
        if (shopCodes.length) {
          const taken = await m.getRepository(Shop).find({ where: { code: In(shopCodes) }, select: ['code'] });
          const t = new Set(taken.map((x) => x.code));
          for (const r of rows) if (r.shop_code && t.has(String(r.shop_code))) errors.push({ row: r._row, column: 'shop_code', message: 'Shop code already exists' });
        }
      }
    }
    if (type === 'products') {
      this.dupCheck(rows, (r) => s(r.code), 'code', errors);
      // Prices are never edited: a price for the same product and date must not already exist.
      const effectiveFrom = cutoffDate ?? new Date().toISOString().slice(0, 10);
      const codes = rows.map((r) => String(r.code));
      const existing = codes.length ? await m.getRepository(Product).find({ where: { code: In(codes) } }) : [];
      const priced = existing.length
        ? await m.getRepository(ProductPrice).find({ where: { productId: In(existing.map((p) => p.id)), effectiveFrom } })
        : [];
      const pricedCodes = new Set(existing.filter((p) => priced.some((x) => x.productId === p.id)).map((p) => p.code));
      for (const r of rows)
        if (r.distributor_price !== null && pricedCodes.has(String(r.code)))
          errors.push({ row: r._row, column: 'distributor_price', message: `A price from ${effectiveFrom} already exists` });
      for (const r of rows) {
        const priceCols = ['distributor_price', 'shop_price_outer', 'shop_price_inner'];
        const given = priceCols.filter((c) => r[c] !== null);
        if (given.length && given.length < priceCols.length)
          errors.push({ row: r._row, column: 'distributor_price', message: 'Give all three prices or none' });
        if (r.inner_per_outer !== null && Number(r.inner_per_outer) < 1) errors.push({ row: r._row, column: 'inner_per_outer', message: 'Must be 1 or more' });
        if (r.inner_weight_g !== null && Number(r.inner_weight_g) <= 0) errors.push({ row: r._row, column: 'inner_weight_g', message: 'Must be more than 0' });
      }
    }
    if (type === 'users') {
      this.dupCheck(rows, (r) => s(r.username)?.toLowerCase() ?? null, 'username', errors);
      const names = rows.map((r) => String(r.username).toLowerCase());
      const taken = await m.getRepository(User).find({ where: { username: In(names) }, select: ['username'] });
      const t = new Set(taken.map((u) => u.username));
      const zones = new Set((await m.getRepository(Zone).find()).map((z) => z.code));
      const depots = new Set((await m.getRepository(Depot).find()).map((z) => z.code));
      const fileZms = new Set(rows.filter((r) => r.role === 'zm').map((r) => String(r.username).toLowerCase()));
      const supNames = rows.map((r) => s(r.supervisor_username)?.toLowerCase()).filter(Boolean) as string[];
      const dbZms = new Set(
        supNames.length
          ? (await m.getRepository(User).find({ where: { username: In(supNames) } })).filter((u) => u.role.code === 'zm').map((u) => u.username)
          : [],
      );
      for (const r of rows) {
        if (!/^[a-zA-Z0-9._\-]{3,40}$/.test(String(r.username))) errors.push({ row: r._row, column: 'username', message: 'Use 3-40 letters, digits, . - _' });
        if (t.has(String(r.username).toLowerCase())) errors.push({ row: r._row, column: 'username', message: 'Username already exists' });
        const role = String(r.role);
        const need = (col: string, ok: boolean, label: string) => {
          if (!r[col]) errors.push({ row: r._row, column: col, message: `Required for role ${role}` });
          else if (!ok) errors.push({ row: r._row, column: col, message: `${label} "${r[col]}" not found` });
        };
        if (role === 'zm' || role === 'so') need('zone_code', zones.has(String(r.zone_code)), 'Zone');
        if (role === 'depot_keeper') need('depot_code', depots.has(String(r.depot_code)), 'Depot');
        if ((role === 'distributor' || role === 'salesman') && !r.distributor_code)
          errors.push({ row: r._row, column: 'distributor_code', message: `Required for role ${role}` });
        if (role === 'so' && r.supervisor_username) {
          const sup = String(r.supervisor_username).toLowerCase();
          if (!fileZms.has(sup) && !dbZms.has(sup)) errors.push({ row: r._row, column: 'supervisor_username', message: 'ZM not found' });
        }
      }
    }
  }

  async list(q: PageQuery) {
    const [items, total] = await this.jobs.findAndCount({ order: { createdAt: 'DESC' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize });
    return pageOf(items.map((j) => this.view(j)), total, q);
  }

  async get(id: string) {
    const job = await this.jobs.findOneBy({ id });
    if (!job) throw AppError.notFound('import');
    return this.view(job);
  }

  /** Saves all rows in one transaction: either everything is imported or nothing. */
  async commit(id: string, actor: AuthUser) {
    const job = await this.jobs.findOneBy({ id });
    if (!job) throw AppError.notFound('import');
    if (job.status === 'committed') throw new AppError('IMPORT_ALREADY_COMMITTED', 409);
    if (job.status !== 'validated') throw new AppError('IMPORT_HAS_ERRORS', 422, { count: job.errors.length });
    // Re-validate: data may have changed since upload.
    const errors: ImportRowError[] = [];
    await this.validate(job.type, job.rows as Row[], errors, actor, job.cutoffDate);
    if (errors.length) {
      await this.jobs.update(id, { status: 'has_errors', errors, rows: [] });
      throw new AppError('IMPORT_HAS_ERRORS', 422, { count: errors.length }, errors.slice(0, 50));
    }
    const { result, secrets } = await this.ds.transaction(async (m) => {
      const out = await this.apply(m, job, actor);
      await m.getRepository(ImportJob).update(id, { status: 'committed', committedAt: new Date(), result: out.result, rows: [] });
      await this.audit.log({ actor, action: 'import_commit', entity: 'import', entityId: id, after: { type: job.type, ...out.result } }, m);
      return out;
    });
    // Temporary passwords are returned once and never stored.
    return { ...(await this.get(id)), result, temporaryPasswords: secrets };
  }

  private async apply(m: EntityManager, job: ImportJob, actor: AuthUser) {
    const rows = job.rows as Row[];
    const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
    const result: Record<string, number> = {};
    const secrets: Array<{ username: string; temporaryPassword: string }> = [];
    const distByCode = async () => new Map((await m.getRepository(Distributor).find()).map((d) => [d.code, d]));
    const ledger = m.getRepository(LedgerEntry);
    const opening = (accountType: 'shop' | 'distributor', accountId: string, rupees: number) =>
      ledger.insert({
        accountType,
        accountId,
        entryDate: job.cutoffDate!,
        docType: 'opening',
        docId: job.id,
        docNo: `IMPORT-${job.id.slice(0, 8)}`,
        debit: rupees > 0 ? toPaisa(rupees) : 0,
        credit: rupees < 0 ? toPaisa(-rupees) : 0,
        narration: 'Opening balance (Excel import)',
        createdBy: actor.id,
      });

    if (job.type === 'distributor_balances') {
      const dists = await distByCode();
      let n = 0;
      for (const r of rows) {
        await opening('distributor', dists.get(String(r.distributor_code))!.id, Number(r.opening_balance));
        n++;
      }
      result.balancesPosted = n;
    }

    if (job.type === 'shops') {
      const dists = await distByCode();
      const routeRepo = m.getRepository(RouteEntity);
      const shopRepo = m.getRepository(Shop);
      const routeCache = new Map<string, RouteEntity>();
      const orderCache = new Map<string, number>();
      result.shopsCreated = 0;
      result.routesCreated = 0;
      result.balancesPosted = 0;
      for (const r of rows) {
        const d = dists.get(String(r.distributor_code))!;
        let routeId: string | null = null;
        const rc = s(r.route_code);
        if (rc) {
          const key = `${d.id}|${rc}`;
          let route = routeCache.get(key) ?? (await routeRepo.findOne({ where: { distributorId: d.id, code: rc } }));
          if (!route) {
            route = await routeRepo.save(routeRepo.create({ distributorId: d.id, code: rc, nameEn: rc, weekdays: [] }));
            result.routesCreated++;
          }
          routeCache.set(key, route);
          routeId = route.id;
        }
        const ok = routeId ?? 'none';
        if (!orderCache.has(ok)) {
          const { max } = (await shopRepo.createQueryBuilder('s').select('COALESCE(MAX(s.visit_order),0)', 'max').where(routeId ? 's.route_id = :r' : 's.route_id IS NULL AND s.distributor_id = :d', { r: routeId, d: d.id }).getRawOne()) as { max: string };
          orderCache.set(ok, Number(max));
        }
        const visitOrder = orderCache.get(ok)! + 1;
        orderCache.set(ok, visitOrder);
        let code = s(r.shop_code);
        if (!code) {
          const [{ n }] = await m.query(`SELECT nextval('shop_code_seq') AS n`);
          code = `SH${String(n).padStart(6, '0')}`;
        }
        const shop = await shopRepo.save(
          shopRepo.create({
            code,
            distributorId: d.id,
            routeId,
            visitOrder,
            shopName: String(r.shop_name),
            shopNameUr: s(r.shop_name_urdu),
            ownerName: s(r.owner_name),
            phone: s(r.phone),
            whatsapp: s(r.whatsapp) ?? s(r.phone),
            address: s(r.address),
            category: (s(r.category) as Shop['category']) ?? 'retail',
          }),
        );
        result.shopsCreated++;
        const bal = Number(r.opening_balance ?? 0);
        if (bal !== 0) {
          await opening('shop', shop.id, bal);
          result.balancesPosted++;
        }
      }
    }

    if (job.type === 'products') {
      const repo = m.getRepository(Product);
      const priceRepo = m.getRepository(ProductPrice);
      result.productsCreated = 0;
      result.productsUpdated = 0;
      result.pricesAdded = 0;
      const effectiveFrom = job.cutoffDate ?? new Date().toISOString().slice(0, 10);
      for (const r of rows) {
        const data = {
          code: String(r.code),
          nameEn: String(r.name_en),
          nameUr: s(r.name_ur),
          outerUnit: String(r.outer_unit) as Product['outerUnit'],
          innerUnit: String(r.inner_unit) as Product['innerUnit'],
          innerPerOuter: Number(r.inner_per_outer),
          innerWeightG: Number(r.inner_weight_g),
          barcode: s(r.barcode),
        };
        let p = await repo.findOne({ where: { code: data.code } });
        if (p) {
          p = await repo.save({ ...p, ...data });
          result.productsUpdated++;
        } else {
          p = await repo.save(repo.create(data));
          result.productsCreated++;
        }
        if (r.distributor_price !== null && r.distributor_price !== undefined) {
          await priceRepo.insert({
            productId: p.id,
            effectiveFrom,
            distributorPrice: toPaisa(Number(r.distributor_price)),
            shopPriceOuter: toPaisa(Number(r.shop_price_outer)),
            shopPriceInner: toPaisa(Number(r.shop_price_inner)),
            mrpInner: r.mrp_inner === null ? null : toPaisa(Number(r.mrp_inner)),
            note: 'Excel import',
            createdBy: actor.id,
          });
          result.pricesAdded++;
        }
      }
    }

    if (job.type === 'users') {
      const roles = new Map((await m.getRepository(Role).find()).map((r) => [r.code, r]));
      const zones = new Map((await m.getRepository(Zone).find()).map((z) => [z.code, z]));
      const depots = new Map((await m.getRepository(Depot).find()).map((z) => [z.code, z]));
      const dists = await distByCode();
      const repo = m.getRepository(User);
      // ZMs first, so SOs in the same file can point to them.
      const ordered = [...rows].sort((a, b) => (a.role === 'zm' ? -1 : 0) - (b.role === 'zm' ? -1 : 0));
      result.usersCreated = 0;
      for (const r of ordered) {
        const role = roles.get(String(r.role))!;
        const password = temporaryPassword();
        const sup = s(r.supervisor_username);
        const supervisor = sup ? await repo.findOne({ where: { username: sup.toLowerCase() } }) : null;
        const needs = (k: string) => ({ zm: ['zone'], so: ['zone'], depot_keeper: ['depot'], distributor: ['dist'], salesman: ['dist'] } as Record<string, string[]>)[role.code]?.includes(k);
        await repo.save(
          repo.create({
            username: String(r.username).toLowerCase(),
            fullName: String(r.full_name),
            fullNameUr: s(r.full_name_urdu),
            phone: s(r.phone),
            roleId: role.id,
            passwordHash: await hashPassword(password),
            mustChangePassword: true,
            zoneId: needs('zone') ? zones.get(String(r.zone_code))?.id ?? null : null,
            depotId: needs('depot') ? depots.get(String(r.depot_code))?.id ?? null : null,
            distributorId: needs('dist') ? dists.get(String(r.distributor_code))?.id ?? null : null,
            supervisorId: role.code === 'so' ? supervisor?.id ?? null : null,
            vehicleNo: role.code === 'salesman' ? s(r.vehicle_no) : null,
          }),
        );
        secrets.push({ username: String(r.username).toLowerCase(), temporaryPassword: password });
        result.usersCreated++;
      }
    }
    return { result, secrets };
  }
}

import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import {
  BillDiscount, DiscountRule, LoadLine, LoadSheet, SalesmanDay, ShopBill, ShopBillLine, ShopDelivery, ShopReceipt, ShopReturn, SyncEvent, Visit,
} from './field.entities';
import { BillLineInput, DiscountInput, PriceInfo, priceBill } from './pricing';
import { CreateLoadDto, SettleDto, SyncEventDto } from './field.dto';
import { Distributor, RouteEntity, Shop } from '../org/org.entities';
import { User } from '../users/user.entity';
import { Product } from '../products/product.entities';
import { StockLocation } from '../stock/stock.entities';
import { LedgerEntry } from '../ledger/ledger-entry.entity';
import { StockService } from '../stock/stock.service';
import { ProductsService } from '../products/products.service';
import { SchemesService } from '../schemes/schemes.service';
import { SettingsService } from '../settings/settings.service';
import { ScopeService } from '../org/scope.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../../common/app-error';
import { AuthUser } from '../../common/auth-user';
import { nextDocNo } from '../numbering/numbering';
import { toPaisa, toRupees } from '../../common/money';
import { kgOf, splitQty, today } from '../../common/qty';

/** ISO date of a timestamp in Pakistan time (UTC+5), used for "which day" decisions. */
const pkDate = (d: Date) => new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
/** 1 = Monday ... 7 = Sunday, in Pakistan time. */
const pkWeekday = (d: Date) => ((new Date(d.getTime() + 5 * 3600_000).getUTCDay() + 6) % 7) + 1;

export interface SalesmanCtx {
  user: User;
  distributor: Distributor;
  prefix: string;
}

@Injectable()
export class FieldService {
  constructor(
    private readonly ds: DataSource,
    private readonly stock: StockService,
    private readonly products: ProductsService,
    private readonly schemes: SchemesService,
    private readonly settings: SettingsService,
    private readonly scope: ScopeService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ context
  /** Document numbers made on the phone start with this, e.g. D001-3F9A2C-000123. */
  static prefixOf(distributorCode: string, userId: string) {
    return `${distributorCode}-${userId.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
  }

  async salesman(user: AuthUser): Promise<SalesmanCtx> {
    const u = await this.ds.getRepository(User).findOneByOrFail({ id: user.id });
    if (!u.distributorId) throw AppError.hierarchy('Salesman has no distributor.');
    const d = await this.ds.getRepository(Distributor).findOneByOrFail({ id: u.distributorId });
    return { user: u, distributor: d, prefix: FieldService.prefixOf(d.code, u.id) };
  }

  private async shopPrices(m: EntityManager, productIds: string[], date: string) {
    const products = productIds.length ? await m.getRepository(Product).find({ where: { id: In(productIds) } }) : [];
    const prices = await this.products.pricesOn(productIds, date);
    const map = new Map<string, PriceInfo>();
    for (const p of products) {
      const pr = prices.get(p.id);
      if (pr) map.set(p.id, { innerPerOuter: p.innerPerOuter, priceOuter: pr.shopPriceOuter, priceInner: pr.shopPriceInner });
    }
    return { map, products: new Map(products.map((p) => [p.id, p])) };
  }

  // ------------------------------------------------------------------ pull (morning download)
  /** Everything the phone needs to work offline for the day. */
  async pull(user: AuthUser) {
    const ctx = await this.salesman(user);
    const d = ctx.distributor;
    const m = this.ds.manager;
    const now = new Date();
    const date = pkDate(now);
    const routes = await m.getRepository(RouteEntity).find({ where: { distributorId: d.id, active: true }, order: { code: 'ASC' } });
    const mine = routes.filter((r) => r.salesmanUserId === ctx.user.id);
    const todayRouteIds = mine.filter((r) => r.weekdays.includes(pkWeekday(now))).map((r) => r.id);
    const shops: any[] = await m.query(
      `SELECT s.id, s.code, s.shop_name, s.shop_name_ur, s.owner_name, s.phone, s.whatsapp, s.address, s.route_id, s.visit_order,
              s.credit_mode, s.credit_limit, s.receipt_pref, s.status, s.lat, s.lng,
              (SELECT COALESCE(SUM(e.debit - e.credit),0) FROM ledger_entries e WHERE e.account_type='shop' AND e.account_id = s.id) AS balance
         FROM shops s WHERE s.distributor_id = $1 AND s.status <> 'inactive' ORDER BY s.route_id, s.visit_order`,
      [d.id],
    );
    const productRows = await m.getRepository(Product).find({ where: { active: true }, order: { sortOrder: 'ASC', code: 'ASC' } });
    const prices = await this.products.pricesOn(productRows.map((p) => p.id), date);
    const trade = await this.schemes.applicable(d, date, 'trade');
    const vehicle = await this.stock.location(m, 'vehicle', ctx.user.id);
    const vStock: Array<{ product_id: string; q: string }> = await m.query(
      `SELECT product_id, SUM(qty) AS q FROM stock_movements WHERE location_id = $1 GROUP BY product_id HAVING SUM(qty) <> 0`,
      [vehicle.id],
    );
    const bookings = await m.getRepository(ShopBill).find({ where: { salesmanUserId: ctx.user.id, kind: 'booking', status: 'booked' }, order: { billAt: 'ASC' } });
    const bookingLines = bookings.length ? await m.getRepository(ShopBillLine).find({ where: { billId: In(bookings.map((b) => b.id)) } }) : [];
    // Who may authorise a ZM/SO discount: the distributor's SO and that SO's ZM.
    const approvers: Array<{ id: string; name: string; nameUr: string | null; role: 'so' | 'zm' }> = [];
    if (d.soUserId) {
      const so = await m.getRepository(User).findOneBy({ id: d.soUserId });
      if (so) {
        approvers.push({ id: so.id, name: so.fullName, nameUr: so.fullNameUr, role: 'so' });
        const zm = so.supervisorId ? await m.getRepository(User).findOneBy({ id: so.supervisorId }) : null;
        if (zm) approvers.push({ id: zm.id, name: zm.fullName, nameUr: zm.fullNameUr, role: 'zm' });
      }
    }
    const lastSeq = async (table: string, column: string) => {
      const [{ n }] = await m.query(
        `SELECT COALESCE(MAX(CAST(split_part(${column}, '-', 3) AS int)), 0) AS n FROM ${table} WHERE ${column} LIKE $1`,
        [`${ctx.prefix}-%`],
      );
      return Number(n);
    };
    const days: SalesmanDay[] = await m.getRepository(SalesmanDay).find({ where: { salesmanUserId: ctx.user.id }, order: { dayDate: 'DESC' }, take: 10 });
    const todayDay = days.find((x) => x.dayDate === date) ?? null;
    return {
      serverTime: now.toISOString(),
      date,
      salesman: { id: ctx.user.id, name: ctx.user.fullName, nameUr: ctx.user.fullNameUr, vehicleNo: ctx.user.vehicleNo, discountCapPct: ctx.user.discountCapPct },
      distributor: { id: d.id, code: d.code, name: d.businessName, nameUr: d.businessNameUr, phone: d.phone, address: d.address, invoiceTiming: d.invoiceTiming },
      company: await this.settings.get('company.profile'),
      numbering: { prefix: ctx.prefix, bill: await lastSeq('shop_bills', 'bill_no'), receipt: await lastSeq('shop_receipts', 'receipt_no'), return: await lastSeq('shop_returns', 'return_no') },
      day: todayDay ? { id: todayDay.id, date: todayDay.dayDate, status: todayDay.status } : null,
      unsettledDays: days.filter((x) => x.status !== 'closed' && x.dayDate < date).length,
      // Today's totals as the server has them, so a reinstalled phone still shows the day.
      todayTotals: await m
        .query(
          `SELECT (SELECT COALESCE(SUM(net),0) FROM shop_bills WHERE salesman_user_id = $1 AND kind = 'van_sale' AND (bill_at + interval '5 hours')::date = $2) AS "vanSales",
                  (SELECT COALESCE(SUM(net),0) FROM shop_bills WHERE salesman_user_id = $1 AND kind = 'booking' AND (bill_at + interval '5 hours')::date = $2) AS "bookings",
                  (SELECT COALESCE(SUM(amount),0) FROM shop_receipts WHERE salesman_user_id = $1 AND method = 'cash' AND (received_at + interval '5 hours')::date = $2) AS "cash"`,
          [ctx.user.id, date],
        )
        .then(([r]) => ({ vanSales: toRupees(Number(r.vanSales)), bookings: toRupees(Number(r.bookings)), cash: toRupees(Number(r.cash)) })),
      maxUnsettledDays: await this.settings.get<number | null>('dayclose.max_unsettled_days'),
      discountLimits: { soMaxPct: await this.settings.get('discount.so_max_pct'), zmMaxPct: await this.settings.get('discount.zm_max_pct') },
      routes: routes.map((r) => ({ id: r.id, code: r.code, nameEn: r.nameEn, nameUr: r.nameUr, weekdays: r.weekdays, mine: r.salesmanUserId === ctx.user.id })),
      todayRouteIds,
      shops: shops.map((s) => ({
        id: s.id, code: s.code, shopName: s.shop_name, shopNameUr: s.shop_name_ur, ownerName: s.owner_name, phone: s.phone, whatsapp: s.whatsapp,
        address: s.address, routeId: s.route_id, visitOrder: s.visit_order, creditMode: s.credit_mode, creditLimit: toRupees(Number(s.credit_limit)),
        receiptPref: s.receipt_pref, status: s.status, balance: toRupees(Number(s.balance)),
      })),
      products: productRows
        .filter((p) => prices.get(p.id))
        .map((p) => ({
          id: p.id, code: p.code, nameEn: p.nameEn, nameUr: p.nameUr, outerUnit: p.outerUnit, innerUnit: p.innerUnit, innerPerOuter: p.innerPerOuter,
          innerWeightG: p.innerWeightG, imageFileId: p.imageFileId, mrpInner: prices.get(p.id)!.mrpInner == null ? null : toRupees(prices.get(p.id)!.mrpInner!), priceOuter: toRupees(prices.get(p.id)!.shopPriceOuter), priceInner: toRupees(prices.get(p.id)!.shopPriceInner),
        })),
      schemes: trade.map((s) => ({ id: s.id, code: s.code, nameEn: s.nameEn, nameUr: s.nameUr, type: s.type, rule: s.rule, combinable: s.combinable, productIds: s.productIds })),
      approvers,
      vehicleStock: vStock.map((v) => ({ productId: v.product_id, qtyInner: Number(v.q) })),
      deliveries: bookings.map((b) => ({
        id: b.id, billNo: b.billNo, shopId: b.shopId, billAt: b.billAt, net: toRupees(b.net), invoiceTiming: b.invoiceTiming,
        lines: bookingLines.filter((l) => l.billId === b.id).map((l) => ({ productId: l.productId, qtyOuter: l.qtyOuter, qtyInner: l.qtyInner, qtyTotal: l.qtyTotal, isFree: l.isFree, gross: toRupees(l.gross) })),
      })),
    };
  }

  // ------------------------------------------------------------------ day start
  async startDay(user: AuthUser, remarks?: string) {
    const ctx = await this.salesman(user);
    const date = pkDate(new Date());
    return this.ds.transaction(async (m) => {
      const repo = m.getRepository(SalesmanDay);
      const existing = await repo.findOne({ where: { salesmanUserId: ctx.user.id, dayDate: date } });
      if (existing) return existing;
      const older = await repo.find({ where: { salesmanUserId: ctx.user.id, status: In(['open', 'unsettled']) } });
      const pending = older.filter((x) => x.dayDate < date);
      if (pending.length) {
        const max = await this.settings.get<number | null>('dayclose.max_unsettled_days');
        if (max != null && pending.length >= max) throw new AppError('DAY_BLOCKED', HttpStatus.CONFLICT, { days: pending.length });
        if (!remarks?.trim()) throw new AppError('REMARKS_REQUIRED', 422);
        await repo.update({ id: In(pending.map((p) => p.id)) }, { status: 'unsettled' });
      }
      const day = await repo.save(repo.create({ salesmanUserId: ctx.user.id, distributorId: ctx.distributor.id, dayDate: date, status: 'open', openingRemarks: remarks?.trim() || null }));
      await this.audit.log({ actor: user, action: 'day_start', entity: 'salesman_day', entityId: day.id, after: { date, pending: pending.length, remarks } }, m);
      return day;
    });
  }

  // ------------------------------------------------------------------ push (sync from phone)
  async push(user: AuthUser, events: SyncEventDto[]) {
    const ctx = await this.salesman(user);
    const results: Array<{ id: string; status: 'ok' | 'duplicate' | 'error'; message?: string; data?: unknown }> = [];
    for (const e of events) {
      const prior = await this.ds.getRepository(SyncEvent).findOneBy({ id: e.id });
      if (prior?.status === 'ok') {
        results.push({ id: e.id, status: 'duplicate' });
        continue;
      }
      try {
        const data = await this.ds.transaction(async (m) => {
          const out = await this.apply(m, ctx, user, e);
          await m.getRepository(SyncEvent).save({ id: e.id, userId: user.id, deviceId: user.deviceRowId, type: e.type, status: 'ok', error: null, payload: e.payload });
          return out;
        });
        results.push({ id: e.id, status: 'ok', data });
      } catch (err) {
        const message = err instanceof AppError ? `${err.code}` : err instanceof Error ? err.message : String(err);
        // Errors are kept so the admin can see what a phone could not send.
        await this.ds.getRepository(SyncEvent).save({ id: e.id, userId: user.id, deviceId: user.deviceRowId, type: e.type, status: 'error', error: message.slice(0, 500), payload: e.payload });
        results.push({ id: e.id, status: 'error', message });
      }
    }
    return { results };
  }

  private async apply(m: EntityManager, ctx: SalesmanCtx, user: AuthUser, e: SyncEventDto): Promise<unknown> {
    const p = e.payload;
    const at = p.at ? new Date(p.at) : new Date();
    switch (e.type) {
      case 'shop':
        return this.applyShop(m, ctx, e.id, p);
      case 'visit':
        return this.applyVisit(m, ctx, e.id, p, at);
      case 'bill':
        return this.applyBill(m, ctx, user, e.id, p, at);
      case 'delivery':
        return this.applyDelivery(m, ctx, e.id, p, at);
      case 'receipt':
        return this.applyReceipt(m, ctx, e.id, p, at);
      case 'return':
        return this.applyReturn(m, ctx, e.id, p, at);
    }
  }

  private checkNo(ctx: SalesmanCtx, no: unknown) {
    if (typeof no !== 'string' || !no.startsWith(`${ctx.prefix}-`)) throw new AppError('BAD_NUMBER', 422);
    return no;
  }

  private async ownShop(m: EntityManager, ctx: SalesmanCtx, shopId: string) {
    const shop = await m.getRepository(Shop).findOneBy({ id: shopId });
    if (!shop) throw AppError.notFound('shop');
    if (shop.distributorId !== ctx.distributor.id) throw new AppError('NOT_YOUR_SHOP', HttpStatus.FORBIDDEN);
    return shop;
  }

  /** Off-route: the shop is not on one of this salesman's routes for that weekday. */
  private async isOffRoute(m: EntityManager, ctx: SalesmanCtx, shop: Shop, at: Date) {
    if (!shop.routeId) return true;
    const r = await m.getRepository(RouteEntity).findOneBy({ id: shop.routeId });
    return !r || r.salesmanUserId !== ctx.user.id || !r.weekdays.includes(pkWeekday(at));
  }

  private async dayIdFor(m: EntityManager, ctx: SalesmanCtx, at: Date, given?: string) {
    if (given && (await m.getRepository(SalesmanDay).exists({ where: { id: given, salesmanUserId: ctx.user.id } }))) return given;
    const d = await m.getRepository(SalesmanDay).findOne({ where: { salesmanUserId: ctx.user.id, dayDate: pkDate(at) } });
    return d?.id ?? null;
  }

  private async applyShop(m: EntityManager, ctx: SalesmanCtx, id: string, p: Record<string, any>) {
    if (await m.getRepository(Shop).exists({ where: { id } })) return { id };
    if (p.routeId) {
      const r = await m.getRepository(RouteEntity).findOneBy({ id: p.routeId });
      if (!r || r.distributorId !== ctx.distributor.id) throw AppError.hierarchy('Route must belong to the same distributor.');
    }
    const [{ n }] = await m.query(`SELECT nextval('shop_code_seq') AS n`);
    const [{ max }] = await m.query(`SELECT COALESCE(MAX(visit_order),0) AS max FROM shops WHERE route_id IS NOT DISTINCT FROM $1 AND distributor_id = $2`, [p.routeId ?? null, ctx.distributor.id]);
    await m.getRepository(Shop).insert({
      id, code: `SH${String(n).padStart(6, '0')}`, distributorId: ctx.distributor.id, routeId: p.routeId ?? null, visitOrder: Number(max) + 1,
      shopName: String(p.shopName ?? '').slice(0, 150) || 'New shop', shopNameUr: p.shopNameUr ?? null, ownerName: p.ownerName ?? null,
      phone: p.phone ?? null, whatsapp: p.whatsapp ?? p.phone ?? null, address: p.address ?? null, lat: p.lat ?? null, lng: p.lng ?? null,
      status: 'pending', creditMode: (await this.settings.get('credit.default_mode_shop')) as 'off', creditLimit: 0,
    });
    return { id };
  }

  private async applyVisit(m: EntityManager, ctx: SalesmanCtx, id: string, p: Record<string, any>, at: Date) {
    const shop = await this.ownShop(m, ctx, p.shopId);
    await m.getRepository(Visit).insert({
      id, dayId: await this.dayIdFor(m, ctx, at, p.dayId), shopId: shop.id, salesmanUserId: ctx.user.id, visitedAt: at,
      lat: p.lat ?? null, lng: p.lng ?? null, outcome: p.outcome, reason: p.reason ?? null, offRoute: await this.isOffRoute(m, ctx, shop, at),
    });
    // First visit with GPS fills in the shop's location (SRS 7.4).
    if (p.lat != null && shop.lat == null) await m.getRepository(Shop).update(shop.id, { lat: p.lat, lng: p.lng });
    return { id };
  }

  private shopLedger(m: EntityManager, shopId: string, at: Date, docType: string, docId: string, docNo: string, debit: number, credit: number, narration: string, by: string) {
    if (debit === 0 && credit === 0) return Promise.resolve();
    return m.getRepository(LedgerEntry).insert({ accountType: 'shop', accountId: shopId, entryDate: pkDate(at), docType, docId, docNo, debit, credit, narration, createdBy: by });
  }

  /** Takes stock out of the vehicle oldest-expiry first; never refuses (offline sales must be kept). */
  private async fromVehicle(m: EntityManager, ctx: SalesmanCtx, productId: string, qty: number, to: StockLocation, docType: string, docId: string, docNo: string, by: string) {
    if (qty <= 0) return;
    const vehicle = await this.stock.location(m, 'vehicle', ctx.user.id);
    const rows: Array<{ batch_id: string; q: string }> = await m.query(
      `SELECT s.batch_id, SUM(s.qty) AS q FROM stock_movements s JOIN batches b ON b.id = s.batch_id
        WHERE s.location_id = $1 AND s.product_id = $2 GROUP BY s.batch_id, b.expiry_date HAVING SUM(s.qty) > 0 ORDER BY b.expiry_date`,
      [vehicle.id, productId],
    );
    let left = qty;
    for (const r of rows) {
      if (left <= 0) break;
      const take = Math.min(left, Number(r.q));
      await this.stock.move(m, { from: vehicle.id, to: to.id, productId, batchId: r.batch_id, qty: take, docType, docId, docNo, by });
      left -= take;
    }
    if (left > 0) {
      const batch = await this.anyBatch(m, ctx, productId);
      await this.stock.move(m, { from: vehicle.id, to: to.id, productId, batchId: batch, qty: left, docType, docId, docNo, reason: 'Sold more than loaded', by });
    }
  }

  /** A batch for stock whose batch is unknown: the newest one this distributor received, else OPENING. */
  private async anyBatch(m: EntityManager, ctx: SalesmanCtx, productId: string) {
    const [row] = await m.query(
      `SELECT s.batch_id FROM stock_movements s JOIN stock_locations l ON l.id = s.location_id JOIN batches b ON b.id = s.batch_id
        WHERE l.kind IN ('distributor','vehicle') AND (l.owner_id = $1 OR l.owner_id = $2) AND s.product_id = $3
        ORDER BY b.expiry_date DESC LIMIT 1`,
      [ctx.distributor.id, ctx.user.id, productId],
    );
    if (row) return row.batch_id as string;
    const p = await m.getRepository(Product).findOneByOrFail({ id: productId });
    return (await this.stock.findOrCreateBatch(m, p, 'OPENING', '2099-12-31')).id;
  }

  /** Confirmation for a ZM/SO discount: per-SO rule, then zone rule, then the company default (ON). */
  private async confirmationRequired(m: EntityManager, authoriser: User) {
    const soId = authoriser.role.code === 'so' ? authoriser.id : null;
    const zoneId = authoriser.zoneId;
    if (zoneId) {
      if (soId) {
        const r = await m.getRepository(DiscountRule).findOne({ where: { zoneId, soUserId: soId } });
        if (r) return r.confirmationRequired;
      }
      const z = await m.getRepository(DiscountRule).createQueryBuilder('r').where('r.zone_id = :zoneId AND r.so_user_id IS NULL', { zoneId }).getOne();
      if (z) return z.confirmationRequired;
    }
    return this.settings.get<boolean>('discount.zm_so_confirmation_default');
  }

  private async applyBill(m: EntityManager, ctx: SalesmanCtx, user: AuthUser, id: string, p: Record<string, any>, at: Date) {
    const billNo = this.checkNo(ctx, p.billNo);
    if (await m.getRepository(ShopBill).exists({ where: { id } })) return { id };
    const shop = await this.ownShop(m, ctx, p.shopId);
    const kind: 'van_sale' | 'booking' = p.kind === 'booking' ? 'booking' : 'van_sale';
    const input: BillLineInput[] = (p.lines ?? []).map((l: any) => ({ productId: l.productId, qtyOuter: Number(l.qtyOuter ?? 0), qtyInner: Number(l.qtyInner ?? 0) }));
    if (!input.length) throw new AppError('EMPTY_LINES', 422);
    const date = pkDate(at);
    const { map, products } = await this.shopPrices(m, input.map((l) => l.productId), date);
    for (const l of input) if (!map.has(l.productId)) throw new AppError('NO_PRICE', 422, { product: products.get(l.productId)?.nameEn ?? l.productId, date });
    const trade = await this.schemes.applicable(ctx.distributor, date, 'trade');
    // ZM/SO discount: only the distributor's own SO or that SO's ZM can be named.
    let zmSo: DiscountInput | null = null;
    let authoriser: User | null = null;
    if (p.zmSo?.authorisedBy) {
      authoriser = await m.getRepository(User).findOneBy({ id: p.zmSo.authorisedBy });
      const so = ctx.distributor.soUserId ? await m.getRepository(User).findOneBy({ id: ctx.distributor.soUserId }) : null;
      if (!authoriser || !(authoriser.id === so?.id || authoriser.id === so?.supervisorId)) throw new AppError('NOT_AUTHORISER', 422);
      zmSo = { percent: p.zmSo.percent ?? null, amount: p.zmSo.amount ?? null };
    }
    const dist: DiscountInput | null = p.dist ? { percent: p.dist.percent ?? null, amount: p.dist.amount ?? null } : null;
    const priced = priceBill(input, map, trade, zmSo, dist);
    const flags: string[] = [];
    if (p.clientNet != null && toPaisa(p.clientNet) !== priced.net) flags.push('price_mismatch');
    const afterScheme = priced.gross - priced.schemeDiscount;
    if (ctx.user.discountCapPct != null && afterScheme > 0 && (priced.distDiscount * 100) / afterScheme > ctx.user.discountCapPct + 0.001) flags.push('discount_over_cap');
    if (authoriser) {
      const max = await this.settings.get<number | null>(authoriser.role.code === 'zm' ? 'discount.zm_max_pct' : 'discount.so_max_pct');
      if (max != null && afterScheme > 0 && (priced.zmSoDiscount * 100) / afterScheme > max + 0.001) flags.push('zm_so_over_max');
    }
    const offRoute = await this.isOffRoute(m, ctx, shop, at);
    const invoiceTiming = kind === 'van_sale' ? 'booking' : ctx.distributor.invoiceTiming;
    const charged = kind === 'van_sale' || invoiceTiming === 'booking';
    if (charged && shop.creditMode !== 'off') {
      const [{ bal }] = await m.query(`SELECT COALESCE(SUM(debit - credit),0) AS bal FROM ledger_entries WHERE account_type='shop' AND account_id=$1`, [shop.id]);
      const paidNow = toPaisa(p.paidNow ?? 0);
      if (Number(bal) + priced.net - paidNow > shop.creditLimit) flags.push('credit_over');
    }
    const dayId = await this.dayIdFor(m, ctx, at, p.dayId);
    await m.getRepository(ShopBill).insert({
      id, billNo, kind, status: kind === 'van_sale' ? 'completed' : 'booked', shopId: shop.id, distributorId: ctx.distributor.id, salesmanUserId: ctx.user.id,
      dayId, routeId: shop.routeId, offRoute, billAt: at, invoiceTiming, gross: priced.gross, schemeDiscount: priced.schemeDiscount,
      zmSoDiscount: priced.zmSoDiscount, distDiscount: priced.distDiscount, net: priced.net, deliveredNet: null,
      lat: p.lat ?? null, lng: p.lng ?? null, flags, note: p.note ?? null,
    });
    await m.getRepository(ShopBillLine).insert(priced.lines.map((l) => ({ ...l, billId: id, qtyDelivered: kind === 'van_sale' ? l.qtyTotal : null })));
    const discounts: Array<Partial<BillDiscount>> = priced.schemes.map((s) => ({ billId: id, type: 'scheme' as const, schemeId: s.schemeId, amount: s.benefit, status: 'applied' as const }));
    if (priced.zmSoDiscount > 0 && authoriser) {
      const required = await this.confirmationRequired(m, authoriser);
      discounts.push({ billId: id, type: 'zm_so', authorisedBy: authoriser.id, percent: zmSo?.percent ?? null, amount: priced.zmSoDiscount, status: required ? 'pending' : 'applied', note: p.zmSo.note ?? null });
    }
    if (priced.distDiscount > 0) discounts.push({ billId: id, type: 'distributor', percent: dist?.percent ?? null, amount: priced.distDiscount, status: 'applied' });
    if (discounts.length) await m.getRepository(BillDiscount).insert(discounts);
    if (kind === 'van_sale') {
      const market = await this.stock.location(m, 'market');
      for (const l of priced.lines) await this.fromVehicle(m, ctx, l.productId, l.qtyTotal, market, 'shop_sale', id, billNo, user.id);
    }
    if (charged) await this.shopLedger(m, shop.id, at, 'shop_bill', id, billNo, priced.net, 0, kind === 'van_sale' ? 'Van sale' : 'Order booking', user.id);
    return { id, net: toRupees(priced.net), flags };
  }

  private async applyDelivery(m: EntityManager, ctx: SalesmanCtx, id: string, p: Record<string, any>, at: Date) {
    if (await m.getRepository(ShopDelivery).exists({ where: { id } })) return { id };
    const bill = await m.getRepository(ShopBill).findOne({ where: { id: p.billId }, lock: { mode: 'pessimistic_write' } });
    if (!bill || bill.distributorId !== ctx.distributor.id || bill.kind !== 'booking') throw AppError.notFound('bill');
    if (bill.status !== 'booked') return { id, already: bill.status };
    const lines = await m.getRepository(ShopBillLine).find({ where: { billId: bill.id } });
    const refused = p.outcome === 'refused';
    const given = new Map<string, number>((p.lines ?? []).map((l: any) => [l.productId, Number(l.qtyDelivered)]));
    let deliveredGross = 0;
    const paidGross = lines.filter((l) => !l.isFree).reduce((a, l) => a + l.gross, 0);
    const paidDelivered = new Map<string, number>();
    for (const l of lines.filter((x) => !x.isFree)) {
      const q = refused ? 0 : Math.max(0, Math.min(l.qtyTotal, given.has(l.productId) ? given.get(l.productId)! : l.qtyTotal));
      paidDelivered.set(l.id, q);
      deliveredGross += Math.round((l.gross * q) / l.qtyTotal);
    }
    const ratio = paidGross ? deliveredGross / paidGross : 0;
    const market = await this.stock.location(m, 'market');
    for (const l of lines) {
      // Free goods go out in proportion to what was taken.
      const q = l.isFree ? Math.floor(l.qtyTotal * ratio) : paidDelivered.get(l.id)!;
      await m.getRepository(ShopBillLine).update(l.id, { qtyDelivered: q });
      await this.fromVehicle(m, ctx, l.productId, q, market, 'shop_delivery', bill.id, bill.billNo, ctx.user.id);
    }
    const deliveredNet = paidGross ? Math.round((bill.net * deliveredGross) / paidGross) : 0;
    const outcome: 'full' | 'partial' | 'refused' = refused || deliveredNet === 0 ? 'refused' : deliveredNet < bill.net ? 'partial' : 'full';
    let creditNote = 0;
    if (bill.invoiceTiming === 'booking') {
      // Already charged at booking: give back what was not delivered (SRS 8.5).
      creditNote = bill.net - deliveredNet;
      await this.shopLedger(m, bill.shopId, at, 'credit_note', id, bill.billNo, 0, creditNote, outcome === 'refused' ? 'Booking refused' : 'Short delivery', ctx.user.id);
    } else {
      await this.shopLedger(m, bill.shopId, at, 'shop_bill', bill.id, bill.billNo, deliveredNet, 0, 'Delivery', ctx.user.id);
    }
    await m.getRepository(ShopDelivery).insert({ id, billId: bill.id, salesmanUserId: ctx.user.id, dayId: await this.dayIdFor(m, ctx, at, p.dayId), deliveredAt: at, outcome, reason: p.reason ?? null, deliveredNet, creditNote });
    await m.getRepository(ShopBill).update(bill.id, { status: outcome === 'full' ? 'delivered' : outcome === 'partial' ? 'part_delivered' : 'refused', deliveredNet });
    return { id, outcome, deliveredNet: toRupees(deliveredNet), creditNote: toRupees(creditNote) };
  }

  private async applyReceipt(m: EntityManager, ctx: SalesmanCtx, id: string, p: Record<string, any>, at: Date) {
    const receiptNo = this.checkNo(ctx, p.receiptNo);
    if (await m.getRepository(ShopReceipt).exists({ where: { id } })) return { id };
    const shop = await this.ownShop(m, ctx, p.shopId);
    const amount = toPaisa(p.amount);
    if (!(amount > 0)) throw new AppError('VALIDATION_FAILED', 422);
    const method = ['cash', 'jazzcash', 'easypaisa', 'bank'].includes(p.method) ? p.method : 'cash';
    await m.getRepository(ShopReceipt).insert({
      id, receiptNo, shopId: shop.id, distributorId: ctx.distributor.id, salesmanUserId: ctx.user.id, dayId: await this.dayIdFor(m, ctx, at, p.dayId),
      billId: p.billId ?? null, amount, method, reference: p.reference ?? null, receivedAt: at,
    });
    // One running balance per shop: a payment always reduces the oldest amount owed first.
    await this.shopLedger(m, shop.id, at, 'shop_receipt', id, receiptNo, 0, amount, method === 'cash' ? 'Cash received' : `Received by ${method}`, ctx.user.id);
    return { id };
  }

  private async applyReturn(m: EntityManager, ctx: SalesmanCtx, id: string, p: Record<string, any>, at: Date) {
    const returnNo = this.checkNo(ctx, p.returnNo);
    if (await m.getRepository(ShopReturn).exists({ where: { id } })) return { id };
    const shop = await this.ownShop(m, ctx, p.shopId);
    const lines: Array<{ productId: string; qtyInner: number; reason: 'damaged' | 'expired' }> = (p.lines ?? [])
      .map((l: any) => ({ productId: l.productId, qtyInner: Number(l.qtyInner), reason: l.reason === 'damaged' ? 'damaged' : 'expired' }))
      .filter((l: any) => l.qtyInner > 0);
    if (!lines.length) throw new AppError('EMPTY_LINES', 422);
    const settlement: 'credit' | 'replace' = p.settlement === 'replace' ? 'replace' : 'credit';
    const { map } = await this.shopPrices(m, lines.map((l) => l.productId), pkDate(at));
    const amount = settlement === 'credit' ? lines.reduce((a, l) => a + (map.get(l.productId)?.priceInner ?? 0) * l.qtyInner, 0) : 0;
    const market = await this.stock.location(m, 'market');
    const vReturns = await this.stock.location(m, 'vehicle_returns', ctx.user.id);
    for (const l of lines) {
      // Returned stock is kept apart from saleable stock on the vehicle.
      await this.stock.move(m, { from: market.id, to: vReturns.id, productId: l.productId, batchId: await this.anyBatch(m, ctx, l.productId), qty: l.qtyInner, docType: 'shop_return', docId: id, docNo: returnNo, reason: l.reason, by: ctx.user.id });
      if (settlement === 'replace') await this.fromVehicle(m, ctx, l.productId, l.qtyInner, market, 'shop_replace', id, returnNo, ctx.user.id);
    }
    await m.getRepository(ShopReturn).insert({ id, returnNo, shopId: shop.id, distributorId: ctx.distributor.id, salesmanUserId: ctx.user.id, dayId: await this.dayIdFor(m, ctx, at, p.dayId), settlement, amount, lines, returnedAt: at });
    await this.shopLedger(m, shop.id, at, 'shop_return', id, returnNo, 0, amount, 'Return credit', ctx.user.id);
    return { id, amount: toRupees(amount) };
  }

  // ------------------------------------------------------------------ loads
  async createLoad(dto: CreateLoadDto, user: AuthUser) {
    const sm = await this.ds.getRepository(User).findOneBy({ id: dto.salesmanUserId });
    if (!sm || sm.role.code !== 'salesman' || !sm.distributorId) throw AppError.notFound('user');
    await this.scope.assertDistributor(user, sm.distributorId);
    if (!dto.lines.length) throw new AppError('EMPTY_LINES', 422);
    const id = await this.ds.transaction(async (m) => {
      const load = await m.getRepository(LoadSheet).save(
        m.getRepository(LoadSheet).create({ loadNo: await nextDocNo(m, 'LD'), salesmanUserId: sm.id, distributorId: sm.distributorId!, loadDate: pkDate(new Date()), status: 'issued', note: dto.note ?? null, createdBy: user.id }),
      );
      const from = await this.stock.location(m, 'distributor', sm.distributorId!);
      const to = await this.stock.location(m, 'vehicle', sm.id);
      for (const l of dto.lines) {
        const p = await m.getRepository(Product).findOneBy({ id: l.productId });
        if (!p) throw AppError.notFound('product');
        const qty = l.qtyOuter * p.innerPerOuter + (l.qtyInner ?? 0);
        if (qty <= 0) continue;
        // Distributor stock is checked here: the warehouse cannot load what it does not have.
        const picks = await this.stock.pickFefo(m, from.id, p.id, qty);
        for (const pk of picks) {
          await this.stock.move(m, { from: from.id, to: to.id, productId: p.id, batchId: pk.batchId, qty: pk.qty, docType: 'load', docId: load.id, docNo: load.loadNo, by: user.id });
          await m.getRepository(LoadLine).insert({ loadId: load.id, productId: p.id, batchId: pk.batchId, qtyInner: pk.qty });
        }
      }
      await this.audit.log({ actor: user, action: 'create', entity: 'load', entityId: load.id, after: { ...load, lines: dto.lines } }, m);
      return load.id;
    });
    return this.getLoad(id, user);
  }

  async getLoad(id: string, user: AuthUser) {
    const load = await this.ds.getRepository(LoadSheet).findOne({ where: { id }, relations: { salesman: true } });
    if (!load) throw AppError.notFound('load');
    if (user.scope === 'salesman' ? load.salesmanUserId !== user.id : !(await this.scope.canSeeDistributor(user, load.distributorId))) throw AppError.outOfScope();
    const lines = await this.ds.getRepository(LoadLine).find({ where: { loadId: id }, relations: { product: true, batch: true } });
    const byProduct = new Map<string, { productId: string; code: string; nameEn: string; nameUr: string | null; outerUnit: string; innerUnit: string; qty: number; per: number; w: number }>();
    for (const l of lines) {
      const cur = byProduct.get(l.productId) ?? { productId: l.productId, code: l.product!.code, nameEn: l.product!.nameEn, nameUr: l.product!.nameUr, outerUnit: l.product!.outerUnit, innerUnit: l.product!.innerUnit, qty: 0, per: l.product!.innerPerOuter, w: l.product!.innerWeightG };
      cur.qty += l.qtyInner;
      byProduct.set(l.productId, cur);
    }
    return {
      ...load,
      salesman: { id: load.salesman!.id, fullName: load.salesman!.fullName, fullNameUr: load.salesman!.fullNameUr, vehicleNo: load.salesman!.vehicleNo },
      lines: [...byProduct.values()].map((x) => ({ productId: x.productId, productCode: x.code, productName: x.nameEn, productNameUr: x.nameUr, outerUnit: x.outerUnit, innerUnit: x.innerUnit, qtyInner: x.qty, ...splitQty(x.qty, x.per), kg: kgOf(x.qty, x.w) })),
    };
  }

  async listLoads(user: AuthUser, date?: string) {
    const qb = this.ds.getRepository(LoadSheet).createQueryBuilder('l').leftJoinAndSelect('l.salesman', 'sm').orderBy('l.createdAt', 'DESC').take(200);
    if (user.scope === 'salesman') qb.where('l.salesman_user_id = :me', { me: user.id });
    else this.scope.applyByDistributorId(qb, user, 'l.distributor_id');
    if (date) qb.andWhere('l.load_date = :date', { date });
    const rows = await qb.getMany();
    return rows.map((l) => ({ ...l, salesman: { id: l.salesman!.id, fullName: l.salesman!.fullName, fullNameUr: l.salesman!.fullNameUr } }));
  }

  async confirmLoad(id: string, user: AuthUser) {
    const load = await this.ds.getRepository(LoadSheet).findOneBy({ id });
    if (!load || load.salesmanUserId !== user.id) throw AppError.notFound('load');
    if (load.status === 'issued') await this.ds.getRepository(LoadSheet).update(id, { status: 'confirmed', confirmedAt: new Date() });
    return this.getLoad(id, user);
  }

  /** What to load: booked orders waiting for delivery on this salesman's routes, by product. */
  async loadSuggestion(salesmanUserId: string, user: AuthUser) {
    const sm = await this.ds.getRepository(User).findOneBy({ id: salesmanUserId });
    if (!sm?.distributorId) throw AppError.notFound('user');
    await this.scope.assertDistributor(user, sm.distributorId);
    const rows: Array<{ product_id: string; q: string }> = await this.ds.query(
      `SELECT l.product_id, SUM(l.qty_total) AS q FROM shop_bill_lines l JOIN shop_bills b ON b.id = l.bill_id
        WHERE b.salesman_user_id = $1 AND b.kind = 'booking' AND b.status = 'booked' GROUP BY l.product_id`,
      [salesmanUserId],
    );
    const veh = await this.stock.location(this.ds.manager, 'vehicle', salesmanUserId);
    const onVehicle: Array<{ product_id: string; q: string }> = await this.ds.query(
      `SELECT product_id, SUM(qty) AS q FROM stock_movements WHERE location_id = $1 GROUP BY product_id`,
      [veh.id],
    );
    const ids = [...new Set([...rows, ...onVehicle].map((r) => r.product_id))];
    const products = ids.length ? await this.ds.getRepository(Product).find({ where: { id: In(ids) } }) : [];
    return products.map((p) => {
      const booked = Number(rows.find((r) => r.product_id === p.id)?.q ?? 0);
      const vehicle = Number(onVehicle.find((r) => r.product_id === p.id)?.q ?? 0);
      return { productId: p.id, productCode: p.code, productName: p.nameEn, productNameUr: p.nameUr, innerPerOuter: p.innerPerOuter, booked, onVehicle: vehicle, toLoad: Math.max(0, booked - vehicle) };
    });
  }

  // ------------------------------------------------------------------ day closing
  /** Salesmen of the distributor(s) in scope with their day, sales and pending settlement. */
  async daysBoard(user: AuthUser, date = pkDate(new Date())) {
    const qb = this.ds.getRepository(User).createQueryBuilder('u').innerJoin('u.role', 'r').where(`r.code = 'salesman' AND u.status = 'active'`).orderBy('u.fullName', 'ASC');
    this.scope.applyByDistributorId(qb, user, 'u.distributor_id');
    const salesmen = await qb.getMany();
    const out = [];
    for (const s of salesmen) {
      const days = await this.ds.getRepository(SalesmanDay).find({ where: { salesmanUserId: s.id, status: In(['open', 'unsettled']) }, order: { dayDate: 'ASC' } });
      const todays = await this.ds.getRepository(SalesmanDay).findOne({ where: { salesmanUserId: s.id, dayDate: date } });
      const [{ sales, recovery, lastsync }] = await this.ds.query(
        `SELECT (SELECT COALESCE(SUM(net),0) FROM shop_bills WHERE salesman_user_id = $1 AND kind = 'van_sale' AND (bill_at + interval '5 hours')::date = $2) AS sales,
                (SELECT COALESCE(SUM(amount),0) FROM shop_receipts WHERE salesman_user_id = $1 AND (received_at + interval '5 hours')::date = $2) AS recovery,
                (SELECT MAX(received_at) FROM sync_events WHERE user_id = $1) AS lastsync`,
        [s.id, date],
      );
      out.push({
        salesman: { id: s.id, fullName: s.fullName, fullNameUr: s.fullNameUr, vehicleNo: s.vehicleNo },
        today: todays ? { id: todays.id, status: todays.status } : null,
        pendingDays: days.map((d) => ({ id: d.id, date: d.dayDate, status: d.status, remarks: d.openingRemarks })),
        salesToday: toRupees(Number(sales)),
        collectedToday: toRupees(Number(recovery)),
        lastSync: lastsync,
      });
    }
    return out;
  }

  private async dayForSettle(id: string, user: AuthUser) {
    const day = await this.ds.getRepository(SalesmanDay).findOneBy({ id });
    if (!day) throw AppError.notFound('day');
    await this.scope.assertDistributor(user, day.distributorId);
    return day;
  }

  /** Expected stock on the vehicle and cash in hand for all unsettled days up to this one. */
  async closingSummary(id: string, user: AuthUser) {
    const day = await this.dayForSettle(id, user);
    const m = this.ds.manager;
    const days = await m.getRepository(SalesmanDay).find({ where: { salesmanUserId: day.salesmanUserId, status: In(['open', 'unsettled']) }, order: { dayDate: 'ASC' } });
    const dayIds = days.filter((d) => d.dayDate <= day.dayDate).map((d) => d.id);
    const ids = dayIds.length ? dayIds : [day.id];
    const vehicle = await this.stock.location(m, 'vehicle', day.salesmanUserId);
    const vReturns = await this.stock.location(m, 'vehicle_returns', day.salesmanUserId);
    const stock = async (loc: string) =>
      (await m.query(`SELECT product_id, SUM(qty)::int AS q FROM stock_movements WHERE location_id = $1 GROUP BY product_id HAVING SUM(qty) <> 0`, [loc])) as Array<{ product_id: string; q: number }>;
    const veh = await stock(vehicle.id);
    const ret = await stock(vReturns.id);
    const pids = [...new Set([...veh, ...ret].map((x) => x.product_id))];
    const products = pids.length ? await m.getRepository(Product).find({ where: { id: In(pids) } }) : [];
    const pmap = new Map(products.map((p) => [p.id, p]));
    const sum = async (sql: string) => Number((await m.query(sql, [ids]))[0].v);
    const cashExpected = await sum(`SELECT COALESCE(SUM(amount),0) AS v FROM shop_receipts WHERE day_id = ANY($1) AND method = 'cash'`);
    const otherMethods = await sum(`SELECT COALESCE(SUM(amount),0) AS v FROM shop_receipts WHERE day_id = ANY($1) AND method <> 'cash'`);
    const view = (rows: Array<{ product_id: string; q: number }>) =>
      rows.map((r) => {
        const p = pmap.get(r.product_id)!;
        return { productId: p.id, productCode: p.code, productName: p.nameEn, productNameUr: p.nameUr, outerUnit: p.outerUnit, innerUnit: p.innerUnit, innerPerOuter: p.innerPerOuter, qtyInner: r.q, ...splitQty(r.q, p.innerPerOuter), kg: kgOf(r.q, p.innerWeightG) };
      });
    return {
      day: { id: day.id, date: day.dayDate, status: day.status, salesmanUserId: day.salesmanUserId },
      days: days.filter((d) => ids.includes(d.id)).map((d) => ({ id: d.id, date: d.dayDate, status: d.status, remarks: d.openingRemarks })),
      totals: {
        vanSales: toRupees(await sum(`SELECT COALESCE(SUM(net),0) AS v FROM shop_bills WHERE day_id = ANY($1) AND kind = 'van_sale'`)),
        deliveries: toRupees(await sum(`SELECT COALESCE(SUM(delivered_net),0) AS v FROM shop_deliveries WHERE day_id = ANY($1)`)),
        bookings: toRupees(await sum(`SELECT COALESCE(SUM(net),0) AS v FROM shop_bills WHERE day_id = ANY($1) AND kind = 'booking'`)),
        returns: toRupees(await sum(`SELECT COALESCE(SUM(amount),0) AS v FROM shop_returns WHERE day_id = ANY($1)`)),
        cashExpected: toRupees(cashExpected),
        otherMethods: toRupees(otherMethods),
      },
      vehicleStock: view(veh),
      returnsStock: view(ret),
    };
  }

  /**
   * Evening settlement (SRS 8.9): the distributor counts stock and cash. Counted stock goes back to the
   * warehouse, returns to the returns store, and any shortage is charged to the salesman's account.
   * All pending days up to this one close together.
   */
  async settle(id: string, dto: SettleDto, user: AuthUser) {
    const summary = await this.closingSummary(id, user);
    const day = await this.dayForSettle(id, user);
    await this.ds.transaction(async (m) => {
      const vehicle = await this.stock.location(m, 'vehicle', day.salesmanUserId);
      const vReturns = await this.stock.location(m, 'vehicle_returns', day.salesmanUserId);
      const main = await this.stock.location(m, 'distributor', day.distributorId);
      const dReturns = await this.stock.location(m, 'distributor_returns', day.distributorId);
      const loss = await this.stock.location(m, 'loss');
      const counted = new Map(dto.counted.map((c) => [c.productId, c.qtyInner]));
      const docNo = `CLOSE-${day.dayDate}`;
      const allProducts = new Set([...summary.vehicleStock.map((x) => x.productId), ...counted.keys()]);
      const { map: prices } = await this.shopPrices(m, [...allProducts], day.dayDate);
      const stockDiff: Array<{ productId: string; expected: number; counted: number; value: number }> = [];
      let shortageValue = 0;
      const moveAll = async (from: StockLocation, to: StockLocation, productId: string, qty: number, docType: string, reason?: string) => {
        let left = qty;
        const rows: Array<{ batch_id: string; q: string }> = await m.query(
          `SELECT s.batch_id, SUM(s.qty) AS q FROM stock_movements s JOIN batches b ON b.id = s.batch_id WHERE s.location_id = $1 AND s.product_id = $2
            GROUP BY s.batch_id, b.expiry_date HAVING SUM(s.qty) > 0 ORDER BY b.expiry_date`,
          [from.id, productId],
        );
        for (const r of rows) {
          if (left <= 0) break;
          const take = Math.min(left, Number(r.q));
          await this.stock.move(m, { from: from.id, to: to.id, productId, batchId: r.batch_id, qty: take, docType, docId: day.id, docNo, reason, by: user.id });
          left -= take;
        }
        if (left > 0) {
          const [b] = await m.query(`SELECT batch_id FROM stock_movements WHERE location_id = $1 AND product_id = $2 ORDER BY id DESC LIMIT 1`, [from.id, productId]);
          const batchId = b?.batch_id ?? (await this.stock.findOrCreateBatch(m, await m.getRepository(Product).findOneByOrFail({ id: productId }), 'OPENING', '2099-12-31')).id;
          await this.stock.move(m, { from: from.id, to: to.id, productId, batchId, qty: left, docType, docId: day.id, docNo, reason, by: user.id });
        }
      };
      for (const pid of allProducts) {
        const expected = summary.vehicleStock.find((x) => x.productId === pid)?.qtyInner ?? 0;
        const got = counted.get(pid) ?? 0;
        if (got > 0) await moveAll(vehicle, main, pid, got, 'unload');
        const diff = expected - got;
        if (diff > 0) await moveAll(vehicle, loss, pid, diff, 'unload_short', 'Vehicle shortage');
        if (diff < 0) {
          // More came back than the system expected: the extra is booked onto the vehicle from loss,
          // so the vehicle ends at zero and the warehouse holds exactly what was counted.
          const [b] = await m.query(`SELECT batch_id FROM stock_movements WHERE location_id = $1 AND product_id = $2 ORDER BY id DESC LIMIT 1`, [vehicle.id, pid]);
          const batchId = b?.batch_id ?? (await this.stock.findOrCreateBatch(m, await m.getRepository(Product).findOneByOrFail({ id: pid }), 'OPENING', '2099-12-31')).id;
          await this.stock.move(m, { from: loss.id, to: vehicle.id, productId: pid, batchId, qty: -diff, docType: 'unload_extra', docId: day.id, docNo, reason: 'Vehicle excess', by: user.id });
        }
        const value = Math.round(diff * (prices.get(pid)?.priceInner ?? 0));
        if (diff !== 0) stockDiff.push({ productId: pid, expected, counted: got, value });
        if (diff > 0) shortageValue += value;
      }
      for (const r of summary.returnsStock) if (r.qtyInner > 0) await moveAll(vReturns, dReturns, r.productId, r.qtyInner, 'unload_returns');
      const expectedCash = toPaisa(summary.totals.cashExpected);
      const received = toPaisa(dto.cashReceived);
      const cashDiff = received - expectedCash;
      const ledger = (debit: number, credit: number, narration: string) =>
        m.getRepository(LedgerEntry).insert({ accountType: 'salesman', accountId: day.salesmanUserId, entryDate: day.dayDate, docType: 'day_close', docId: day.id, docNo, debit, credit, narration, createdBy: user.id });
      if (cashDiff < 0) await ledger(-cashDiff, 0, 'Cash short at day closing');
      if (cashDiff > 0) await ledger(0, cashDiff, 'Cash excess at day closing');
      if (shortageValue > 0) await ledger(shortageValue, 0, 'Stock short at day closing');
      const ids = summary.days.map((d) => d.id);
      await m.getRepository(SalesmanDay).update({ id: In(ids.filter((x) => x !== day.id)) }, { status: 'closed', settledInDayId: day.id, settledBy: user.id, settledAt: new Date() });
      await m.getRepository(SalesmanDay).update(day.id, {
        status: 'closed', expectedCash, receivedCash: received, cashDiff, stockDiff, settleRemarks: dto.remarks ?? null, settledInDayId: day.id, settledBy: user.id, settledAt: new Date(),
      });
      await this.audit.log({ actor: user, action: 'day_close', entity: 'salesman_day', entityId: day.id, after: { cashDiff: toRupees(cashDiff), stockDiff, days: ids } }, m);
    });
    const closed = await this.ds.getRepository(SalesmanDay).findOneByOrFail({ id });
    return { ...closed, expectedCash: toRupees(closed.expectedCash ?? 0), receivedCash: toRupees(closed.receivedCash ?? 0), cashDiff: toRupees(closed.cashDiff ?? 0), stockDiff: (closed.stockDiff ?? []).map((x) => ({ ...x, value: toRupees(x.value) })) };
  }

  // ------------------------------------------------------------------ ZM/SO discounts
  async myDiscounts(user: AuthUser, status?: string) {
    const qb = this.ds
      .getRepository(BillDiscount)
      .createQueryBuilder('d')
      .innerJoinAndSelect('d.bill', 'b')
      .innerJoinAndSelect('b.shop', 's')
      .innerJoinAndSelect('b.salesman', 'sm')
      .where(`d.type = 'zm_so' AND d.authorised_by = :me`, { me: user.id })
      .orderBy('b.billAt', 'DESC')
      .take(300);
    if (status) qb.andWhere('d.status = :st', { st: status });
    const rows = await qb.getMany();
    const dists = rows.length ? await this.ds.getRepository(Distributor).find({ where: { id: In([...new Set(rows.map((r) => r.bill!.distributorId))]) } }) : [];
    return rows.map((d) => ({
      id: d.id, status: d.status, amount: toRupees(d.amount), percent: d.percent, note: d.note, reason: d.reason, decidedAt: d.decidedAt,
      bill: { id: d.bill!.id, billNo: d.bill!.billNo, billAt: d.bill!.billAt, net: toRupees(d.bill!.net), gross: toRupees(d.bill!.gross) },
      shop: { id: d.bill!.shop!.id, shopName: d.bill!.shop!.shopName, shopNameUr: d.bill!.shop!.shopNameUr },
      salesman: { id: d.bill!.salesman!.id, fullName: d.bill!.salesman!.fullName, fullNameUr: d.bill!.salesman!.fullNameUr },
      distributor: dists.filter((x) => x.id === d.bill!.distributorId).map((x) => ({ code: x.code, businessName: x.businessName, businessNameUr: x.businessNameUr }))[0],
    }));
  }

  /** Confirm or reject a discount given in my name. Rejected = not claimable from the company. */
  async decide(id: string, confirm: boolean, reason: string | undefined, user: AuthUser) {
    const d = await this.ds.getRepository(BillDiscount).findOneBy({ id });
    if (!d || d.type !== 'zm_so') throw AppError.notFound('discount');
    if (d.authorisedBy !== user.id) throw new AppError('NOT_AUTHORISER', HttpStatus.FORBIDDEN);
    if (d.status !== 'pending') throw new AppError('INVALID_STATE', HttpStatus.CONFLICT, { entity: 'discount', status: d.status });
    if (!confirm && !reason?.trim()) throw new AppError('REASON_REQUIRED', 422);
    await this.ds.getRepository(BillDiscount).update(id, { status: confirm ? 'confirmed' : 'rejected', decidedBy: user.id, decidedAt: new Date(), reason: reason ?? null });
    await this.audit.log({ actor: user, action: confirm ? 'confirm' : 'reject', entity: 'bill_discount', entityId: id, after: { reason } });
    return { id, status: confirm ? 'confirmed' : 'rejected' };
  }

  async rules(user: AuthUser) {
    if (!user.zoneId) return { zoneDefault: await this.settings.get<boolean>('discount.zm_so_confirmation_default'), rules: [] };
    const rows = await this.ds.getRepository(DiscountRule).find({ where: { zoneId: user.zoneId } });
    return { zoneDefault: await this.settings.get<boolean>('discount.zm_so_confirmation_default'), rules: rows };
  }

  async setRule(user: AuthUser, soUserId: string | undefined, required: boolean) {
    if (!user.zoneId) throw AppError.forbidden();
    if (soUserId) {
      const so = await this.ds.getRepository(User).findOneBy({ id: soUserId });
      if (!so || so.role.code !== 'so' || so.zoneId !== user.zoneId) throw AppError.outOfScope();
    }
    const repo = this.ds.getRepository(DiscountRule);
    const qb = repo.createQueryBuilder('r').where('r.zone_id = :z', { z: user.zoneId });
    if (soUserId) qb.andWhere('r.so_user_id = :so', { so: soUserId });
    else qb.andWhere('r.so_user_id IS NULL');
    const cur = await qb.getOne();
    const saved = await repo.save({ ...(cur ?? {}), zoneId: user.zoneId, soUserId: soUserId ?? null, confirmationRequired: required, updatedBy: user.id });
    await this.audit.log({ actor: user, action: 'setting', entity: 'discount_rule', entityId: saved.id, before: cur, after: saved });
    return saved;
  }

  // ------------------------------------------------------------------ secondary sales (view)
  async bills(q: { distributorId?: string; salesmanUserId?: string; shopId?: string; from?: string; to?: string; kind?: string; page: number; pageSize: number; q?: string }, user: AuthUser) {
    const qb = this.ds.getRepository(ShopBill).createQueryBuilder('b').innerJoinAndSelect('b.shop', 's').innerJoinAndSelect('b.salesman', 'sm').orderBy('b.billAt', 'DESC');
    if (user.scope === 'salesman') qb.where('b.salesman_user_id = :me', { me: user.id });
    else this.scope.applyByDistributorId(qb, user, 'b.distributor_id');
    if (q.distributorId) qb.andWhere('b.distributor_id = :d', { d: q.distributorId });
    if (q.salesmanUserId) qb.andWhere('b.salesman_user_id = :sm', { sm: q.salesmanUserId });
    if (q.shopId) qb.andWhere('b.shop_id = :shop', { shop: q.shopId });
    if (q.kind) qb.andWhere('b.kind = :k', { k: q.kind });
    if (q.from) qb.andWhere(`(b.bill_at + interval '5 hours')::date >= :from`, { from: q.from });
    if (q.to) qb.andWhere(`(b.bill_at + interval '5 hours')::date <= :to`, { to: q.to });
    if (q.q) qb.andWhere('(b.bill_no ILIKE :q OR s.shop_name ILIKE :q)', { q: `%${q.q}%` });
    const [items, total] = await qb.skip((q.page - 1) * q.pageSize).take(q.pageSize).getManyAndCount();
    return {
      items: items.map((b) => ({
        id: b.id, billNo: b.billNo, kind: b.kind, status: b.status, billAt: b.billAt, offRoute: b.offRoute, flags: b.flags,
        gross: toRupees(b.gross), schemeDiscount: toRupees(b.schemeDiscount), zmSoDiscount: toRupees(b.zmSoDiscount), distDiscount: toRupees(b.distDiscount), net: toRupees(b.net),
        deliveredNet: b.deliveredNet === null ? null : toRupees(b.deliveredNet),
        shop: { id: b.shop!.id, code: b.shop!.code, shopName: b.shop!.shopName, shopNameUr: b.shop!.shopNameUr },
        salesman: { id: b.salesman!.id, fullName: b.salesman!.fullName, fullNameUr: b.salesman!.fullNameUr },
      })),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  todayPk() {
    return today();
  }
}

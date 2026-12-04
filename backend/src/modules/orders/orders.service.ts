import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { CreditCheck, Dispatch, DispatchLine, OrderStatus, PrimaryOrder, PrimaryOrderLine } from './order.entities';
import { CreateDispatchDto, CreateOrderDto, DispatchQuery, OrderLineDto, OrderQuery, ReceiveDispatchDto, UpdateOrderDto } from './orders.dto';
import { Depot, Distributor } from '../org/org.entities';
import { Product } from '../products/product.entities';
import { LedgerEntry } from '../ledger/ledger-entry.entity';
import { ProductsService } from '../products/products.service';
import { SchemesService } from '../schemes/schemes.service';
import { StockService } from '../stock/stock.service';
import { ScopeService } from '../org/scope.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../../common/app-error';
import { AuthUser } from '../../common/auth-user';
import { nextDocNo } from '../numbering/numbering';
import { PageQuery, pageOf } from '../../common/pagination';
import { toRupees } from '../../common/money';
import { kgOf, today } from '../../common/qty';
import { createShortageClaim } from '../claims/shortage';

const OPEN: OrderStatus[] = ['submitted', 'ready', 'part_dispatched'];

const invalid = (entity: string, status: string) => new AppError('INVALID_STATE', HttpStatus.CONFLICT, { entity, status });

/** Rupee view of money fields. */
const r = <T extends Record<string, any>>(o: T, keys: string[]) => {
  const out: Record<string, any> = { ...o };
  for (const k of keys) if (k in out && out[k] !== null) out[k] = toRupees(out[k]);
  return out;
};

@Injectable()
export class OrdersService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(PrimaryOrder) private readonly orders: Repository<PrimaryOrder>,
    @InjectRepository(Dispatch) private readonly dispatches: Repository<Dispatch>,
    private readonly products: ProductsService,
    private readonly schemes: SchemesService,
    private readonly stock: StockService,
    private readonly scope: ScopeService,
    private readonly audit: AuditService,
  ) {}

  // ---------------- pricing ----------------
  /** Prices the lines on the order date and applies the company schemes. */
  private async price(m: EntityManager, distributor: Distributor, date: string, input: OrderLineDto[]) {
    const merged = new Map<string, number>();
    for (const l of input) merged.set(l.productId, (merged.get(l.productId) ?? 0) + l.qtyOuter);
    if (!merged.size) throw new AppError('EMPTY_LINES', 422);
    const ids = [...merged.keys()];
    const products = await m.getRepository(Product).find({ where: { id: In(ids) } });
    if (products.length !== ids.length || products.some((p) => !p.active)) throw AppError.notFound('product');
    const prices = await this.products.pricesOn(ids, date);
    const pmap = new Map(products.map((p) => [p.id, p]));
    const paid = ids.map((id) => {
      const price = prices.get(id);
      if (!price) throw new AppError('NO_PRICE', 422, { product: pmap.get(id)!.nameEn, date });
      return { productId: id, qtyOuter: merged.get(id)!, unitPrice: price.distributorPrice };
    });
    const schemes = await this.schemes.applicable(distributor, date);
    const freePrices = new Map<string, number>();
    for (const s of schemes) {
      const fp = (s.rule as any).freeProductId as string | undefined;
      if (fp && !prices.has(fp)) {
        const extra = await this.products.pricesOn([fp], date);
        if (extra.get(fp)) freePrices.set(fp, extra.get(fp)!.distributorPrice);
      }
    }
    const result = this.schemes.evaluate(schemes, paid, (pid) => prices.get(pid)?.distributorPrice ?? freePrices.get(pid) ?? 0);
    const lines: Array<Partial<PrimaryOrderLine>> = paid.map((l, i) => {
      const gross = l.qtyOuter * l.unitPrice;
      return { productId: l.productId, qtyOuter: l.qtyOuter, unitPrice: l.unitPrice, gross, discount: result.lineDiscounts[i], net: gross - result.lineDiscounts[i], isFree: false, schemeId: null };
    });
    for (const f of result.freeLines) {
      const same = lines.find((x) => x.isFree && x.productId === f.productId && x.schemeId === f.schemeId);
      if (same) same.qtyOuter! += f.qtyOuter;
      else lines.push({ productId: f.productId, qtyOuter: f.qtyOuter, unitPrice: 0, gross: 0, discount: 0, net: 0, isFree: true, schemeId: f.schemeId });
    }
    lines.forEach((l, i) => (l.lineNo = i + 1));
    const gross = lines.reduce((a, l) => a + l.gross!, 0);
    const discount = lines.reduce((a, l) => a + l.discount!, 0);
    return { lines, gross, discount, net: gross - discount, applied: result.applied };
  }

  // ---------------- credit ----------------
  /** Exposure = ledger balance + undispatched value of open orders (+ this order if not yet open). */
  async creditCheck(m: EntityManager, d: Distributor, orderId: string, orderNet: number): Promise<CreditCheck> {
    const [{ bal }] = await m.query(
      `SELECT COALESCE(SUM(debit - credit), 0) AS bal FROM ledger_entries WHERE account_type = 'distributor' AND account_id = $1`,
      [d.id],
    );
    const [{ open }] = await m.query(
      `SELECT COALESCE(SUM(net - dispatched_net), 0) AS open FROM primary_orders WHERE distributor_id = $1 AND status = ANY($2) AND id <> $3`,
      [d.id, OPEN, orderId],
    );
    const exposure = Number(bal) + Number(open) + orderNet;
    const over = d.creditMode === 'off' ? 0 : Math.max(0, exposure - d.creditLimit);
    return { mode: d.creditMode, limit: d.creditLimit, exposure, over };
  }

  private enforceCredit(c: CreditCheck) {
    if (c.mode === 'block' && c.over > 0) throw new AppError('CREDIT_LIMIT_BLOCKED', 422, { over: toRupees(c.over).toLocaleString('en-US') });
  }

  // ---------------- orders ----------------
  private async loadDistributor(m: EntityManager, user: AuthUser, id: string) {
    await this.scope.assertDistributor(user, id);
    const d = await m.getRepository(Distributor).findOneByOrFail({ id });
    if (d.status !== 'active') throw invalid('distributor', d.status);
    return d;
  }

  private async checkDepot(m: EntityManager, depotId: string) {
    const d = await m.getRepository(Depot).findOneBy({ id: depotId });
    if (!d || !d.active) throw AppError.notFound('depot');
  }

  async create(dto: CreateOrderDto, user: AuthUser) {
    const id = await this.ds.transaction(async (m) => {
      const d = await this.loadDistributor(m, user, dto.distributorId);
      const depotId = dto.depotId ?? d.depotId;
      await this.checkDepot(m, depotId);
      const orderDate = dto.orderDate ?? today();
      const priced = await this.price(m, d, orderDate, dto.lines);
      const source = user.roleCode === 'distributor' ? 'distributor' : user.roleCode === 'so' ? 'so' : 'office';
      const order = await m.getRepository(PrimaryOrder).save(
        m.getRepository(PrimaryOrder).create({
          orderNo: await nextDocNo(m, 'ORD'),
          distributorId: d.id,
          depotId,
          status: 'draft',
          orderDate,
          source,
          gross: priced.gross,
          discount: priced.discount,
          net: priced.net,
          schemesApplied: priced.applied,
          note: dto.note ?? null,
          createdBy: user.id,
        }),
      );
      await m.getRepository(PrimaryOrderLine).insert(priced.lines.map((l) => ({ ...l, orderId: order.id })));
      await this.audit.log({ actor: user, action: 'create', entity: 'order', entityId: order.id, after: { ...order, lines: dto.lines } }, m);
      if (dto.submit) await this.doSubmit(m, order, d, user);
      return order.id;
    });
    return this.get(id, user);
  }

  async update(id: string, dto: UpdateOrderDto, user: AuthUser) {
    await this.ds.transaction(async (m) => {
      const order = await this.lockOrder(m, id, user);
      if (order.status !== 'draft') throw invalid('order', order.status);
      const d = await m.getRepository(Distributor).findOneByOrFail({ id: order.distributorId });
      if (dto.depotId) {
        await this.checkDepot(m, dto.depotId);
        order.depotId = dto.depotId;
      }
      if (dto.note !== undefined) order.note = dto.note;
      if (dto.lines) {
        const priced = await this.price(m, d, order.orderDate, dto.lines);
        await m.getRepository(PrimaryOrderLine).delete({ orderId: id });
        await m.getRepository(PrimaryOrderLine).insert(priced.lines.map((l) => ({ ...l, orderId: id })));
        Object.assign(order, { gross: priced.gross, discount: priced.discount, net: priced.net, schemesApplied: priced.applied });
      }
      await m.getRepository(PrimaryOrder).save(order);
      await this.audit.log({ actor: user, action: 'update', entity: 'order', entityId: id, after: { lines: dto.lines, depotId: dto.depotId, note: dto.note } }, m);
    });
    return this.get(id, user);
  }

  private async lockOrder(m: EntityManager, id: string, user: AuthUser) {
    const order = await m.getRepository(PrimaryOrder).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!order) throw AppError.notFound('order');
    await this.scope.assertDistributor(user, order.distributorId);
    return order;
  }

  private async doSubmit(m: EntityManager, order: PrimaryOrder, d: Distributor, user: AuthUser) {
    const check = await this.creditCheck(m, d, order.id, order.net);
    this.enforceCredit(check);
    await m.getRepository(PrimaryOrder).update(order.id, { status: 'submitted', submittedAt: new Date(), creditCheck: check });
    await this.audit.log({ actor: user, action: 'submit', entity: 'order', entityId: order.id, after: { creditCheck: check } }, m);
  }

  async submit(id: string, user: AuthUser) {
    await this.ds.transaction(async (m) => {
      const order = await this.lockOrder(m, id, user);
      if (order.status !== 'draft') throw invalid('order', order.status);
      const d = await this.loadDistributor(m, user, order.distributorId);
      await this.doSubmit(m, order, d, user);
    });
    return this.get(id, user);
  }

  /** Accounts release the order for dispatch (after payment or within credit). Credit is checked again. */
  async approve(id: string, user: AuthUser) {
    await this.ds.transaction(async (m) => {
      const order = await this.lockOrder(m, id, user);
      if (order.status !== 'submitted') throw invalid('order', order.status);
      const d = await m.getRepository(Distributor).findOneByOrFail({ id: order.distributorId });
      const check = await this.creditCheck(m, d, order.id, order.net);
      this.enforceCredit(check);
      await m.getRepository(PrimaryOrder).update(id, { status: 'ready', approvedBy: user.id, approvedAt: new Date(), creditCheck: check });
      await this.audit.log({ actor: user, action: 'approve', entity: 'order', entityId: id, after: { creditCheck: check } }, m);
    });
    return this.get(id, user);
  }

  /** Cancels an undispatched order, or closes the undispatched remainder of a part-dispatched one. */
  async cancel(id: string, reason: string, user: AuthUser) {
    if (!reason?.trim()) throw new AppError('REASON_REQUIRED', 422);
    await this.ds.transaction(async (m) => {
      const order = await this.lockOrder(m, id, user);
      if (!['draft', 'submitted', 'ready', 'part_dispatched'].includes(order.status)) throw invalid('order', order.status);
      const status: OrderStatus = order.status === 'part_dispatched' ? 'dispatched' : 'cancelled';
      // A closed part-dispatched order no longer counts towards open exposure: its net becomes what was dispatched.
      const patch: Partial<PrimaryOrder> = { status, cancelReason: reason };
      await m.getRepository(PrimaryOrder).update(id, patch);
      await this.audit.log({ actor: user, action: 'cancel', entity: 'order', entityId: id, before: { status: order.status }, after: { status, reason } }, m);
    });
    return this.get(id, user);
  }

  async list(q: OrderQuery, user: AuthUser) {
    const qb = this.orders.createQueryBuilder('o').leftJoinAndSelect('o.distributor', 'd').orderBy('o.createdAt', 'DESC');
    this.scope.applyToDistributors(qb, user, 'd');
    if (user.scope === 'depot') qb.andWhere('o.depot_id = :myDepot', { myDepot: user.depotId });
    if (q.status) qb.andWhere('o.status = ANY(:st)', { st: q.status.split(',') });
    if (q.distributorId) qb.andWhere('o.distributor_id = :dist', { dist: q.distributorId });
    if (q.depotId) qb.andWhere('o.depot_id = :dep', { dep: q.depotId });
    if (q.from) qb.andWhere('o.order_date >= :from', { from: q.from });
    if (q.to) qb.andWhere('o.order_date <= :to', { to: q.to });
    if (q.q) qb.andWhere('(o.order_no ILIKE :q OR d.code ILIKE :q OR d.business_name ILIKE :q)', { q: `%${q.q}%` });
    const [items, total] = await qb.skip((q.page - 1) * q.pageSize).take(q.pageSize).getManyAndCount();
    return pageOf(items.map((o) => this.orderView(o)), total, q);
  }

  private orderView(o: PrimaryOrder) {
    const { distributor, ...rest } = o;
    return {
      ...r(rest, ['gross', 'discount', 'net', 'dispatchedNet']),
      creditCheck: o.creditCheck ? r(o.creditCheck, ['limit', 'exposure', 'over']) : null,
      schemesApplied: o.schemesApplied.map((s) => ({ ...s, benefit: toRupees(s.benefit) })),
      distributor: distributor ? { id: distributor.id, code: distributor.code, businessName: distributor.businessName, businessNameUr: distributor.businessNameUr } : undefined,
    };
  }

  async get(id: string, user: AuthUser) {
    const o = await this.orders.findOne({ where: { id }, relations: { distributor: true, depot: true } });
    if (!o) throw AppError.notFound('order');
    await this.scope.assertDistributor(user, o.distributorId);
    const lines = await this.ds.getRepository(PrimaryOrderLine).find({ where: { orderId: id }, relations: { product: true, scheme: true }, order: { lineNo: 'ASC' } });
    const dispatches = await this.dispatches.find({ where: { orderId: id }, order: { createdAt: 'ASC' } });
    return {
      ...this.orderView(o),
      depot: o.depot ? { id: o.depot.id, code: o.depot.code, nameEn: o.depot.nameEn, nameUr: o.depot.nameUr } : undefined,
      lines: lines.map((l) => ({
        ...r(l, ['unitPrice', 'gross', 'discount', 'net']),
        product: undefined,
        scheme: undefined,
        productCode: l.product!.code,
        productName: l.product!.nameEn,
        productNameUr: l.product!.nameUr,
        outerUnit: l.product!.outerUnit,
        kg: kgOf(l.qtyOuter * l.product!.innerPerOuter, l.product!.innerWeightG),
        schemeCode: l.scheme?.code ?? null,
        remaining: l.qtyOuter - l.qtyDispatched,
      })),
      dispatches: dispatches.map((x) => r(x, ['gross', 'discount', 'net'])),
    };
  }

  /** Preview prices, schemes and credit without saving (for the order screen). */
  async preview(dto: CreateOrderDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const d = await this.loadDistributor(m, user, dto.distributorId);
      const date = dto.orderDate ?? today();
      const priced = await this.price(m, d, date, dto.lines);
      const check = await this.creditCheck(m, d, '00000000-0000-0000-0000-000000000000', priced.net);
      const products = await m.getRepository(Product).find({ where: { id: In(priced.lines.map((l) => l.productId!)) } });
      const pm = new Map(products.map((p) => [p.id, p]));
      return {
        gross: toRupees(priced.gross),
        discount: toRupees(priced.discount),
        net: toRupees(priced.net),
        schemesApplied: priced.applied.map((s) => ({ ...s, benefit: toRupees(s.benefit) })),
        creditCheck: r(check, ['limit', 'exposure', 'over']),
        lines: priced.lines.map((l) => ({
          ...r(l, ['unitPrice', 'gross', 'discount', 'net']),
          productCode: pm.get(l.productId!)!.code,
          productName: pm.get(l.productId!)!.nameEn,
          productNameUr: pm.get(l.productId!)!.nameUr,
          kg: kgOf(l.qtyOuter! * pm.get(l.productId!)!.innerPerOuter, pm.get(l.productId!)!.innerWeightG),
        })),
      };
    });
  }

  // ---------------- dispatch ----------------
  async dispatch(orderId: string, dto: CreateDispatchDto, user: AuthUser) {
    const dispatchId = await this.ds.transaction(async (m) => {
      const order = await this.lockOrder(m, orderId, user);
      if (user.scope === 'depot' && order.depotId !== user.depotId) throw AppError.outOfScope();
      if (!['ready', 'part_dispatched'].includes(order.status)) throw invalid('order', order.status);
      const lines = await m.getRepository(PrimaryOrderLine).find({ where: { orderId }, relations: { product: true }, order: { lineNo: 'ASC' } });
      const wanted = new Map<string, number>(
        dto.lines ? dto.lines.map((l) => [l.orderLineId, l.qtyOuter]) : lines.map((l) => [l.id, l.qtyOuter - l.qtyDispatched]),
      );
      for (const id of wanted.keys()) if (!lines.some((l) => l.id === id)) throw AppError.notFound('order');
      const dispatchDate = dto.dispatchDate ?? today();
      const invoiceNo = await nextDocNo(m, 'INV');
      const dispatch = await m.getRepository(Dispatch).save(
        m.getRepository(Dispatch).create({
          invoiceNo,
          gatePassNo: await nextDocNo(m, 'GP'),
          orderId,
          distributorId: order.distributorId,
          depotId: order.depotId,
          status: 'dispatched',
          dispatchDate,
          vehicleNo: dto.vehicleNo ?? null,
          driverName: dto.driverName ?? null,
          gross: 0,
          discount: 0,
          net: 0,
          createdBy: user.id,
        }),
      );
      const depotLoc = await this.stock.location(m, 'depot', order.depotId);
      const transit = await this.stock.location(m, 'transit');
      let gross = 0;
      let discount = 0;
      for (const line of lines) {
        const qty = wanted.get(line.id) ?? 0;
        if (qty <= 0) continue;
        const remaining = line.qtyOuter - line.qtyDispatched;
        if (qty > remaining) throw new AppError('QTY_EXCEEDS', 422, { product: line.product!.nameEn, remaining });
        const p = line.product!;
        // Discount share; the last dispatch of a line takes the exact remainder so totals always match the order.
        const [{ done }] = await m.query(
          `SELECT COALESCE(SUM(discount), 0) AS done FROM dispatch_lines WHERE order_line_id = $1`,
          [line.id],
        );
        const lineDiscount = qty === remaining ? line.discount - Number(done) : Math.round((line.discount * qty) / line.qtyOuter);
        const picks = await this.stock.pickFefo(m, depotLoc.id, p.id, qty * p.innerPerOuter, p.innerPerOuter);
        let discLeft = lineDiscount;
        for (const [i, pk] of picks.entries()) {
          const outer = pk.qty / p.innerPerOuter;
          const g = outer * line.unitPrice;
          const dsc = i === picks.length - 1 ? discLeft : Math.round((lineDiscount * outer) / qty);
          discLeft -= dsc;
          await m.getRepository(DispatchLine).insert({
            dispatchId: dispatch.id, orderLineId: line.id, productId: p.id, batchId: pk.batchId, qtyOuter: outer,
            gross: g, discount: dsc, net: g - dsc, isFree: line.isFree,
          });
          await this.stock.move(m, { from: depotLoc.id, to: transit.id, productId: p.id, batchId: pk.batchId, qty: pk.qty, docType: 'dispatch', docId: dispatch.id, docNo: invoiceNo, by: user.id });
          gross += g;
          discount += dsc;
        }
        await m.getRepository(PrimaryOrderLine).update(line.id, { qtyDispatched: line.qtyDispatched + qty });
        line.qtyDispatched += qty;
      }
      if (gross === 0 && discount === 0 && !(await m.getRepository(DispatchLine).exists({ where: { dispatchId: dispatch.id } })))
        throw new AppError('EMPTY_LINES', 422);
      const net = gross - discount;
      await m.getRepository(Dispatch).update(dispatch.id, { gross, discount, net });
      // The invoice is posted to the distributor ledger at dispatch (SRS FR-6.4.4).
      if (net > 0)
        await m.getRepository(LedgerEntry).insert({
          accountType: 'distributor', accountId: order.distributorId, entryDate: dispatchDate, docType: 'invoice',
          docId: dispatch.id, docNo: invoiceNo, debit: net, credit: 0, narration: `Invoice against ${order.orderNo}`, createdBy: user.id,
        });
      const allDone = lines.every((l) => l.qtyDispatched >= l.qtyOuter);
      await m.getRepository(PrimaryOrder).update(orderId, { status: allDone ? 'dispatched' : 'part_dispatched', dispatchedNet: order.dispatchedNet + net });
      await this.audit.log({ actor: user, action: 'dispatch', entity: 'order', entityId: orderId, after: { invoiceNo, net, lines: [...wanted.entries()] } }, m);
      return dispatch.id;
    });
    return this.getDispatch(dispatchId, user);
  }

  /** Distributor (or office on their behalf) confirms what arrived; shortages become a claim. */
  async receive(dispatchId: string, dto: ReceiveDispatchDto, user: AuthUser) {
    await this.ds.transaction(async (m) => {
      const d = await m.getRepository(Dispatch).findOne({ where: { id: dispatchId }, lock: { mode: 'pessimistic_write' } });
      if (!d) throw AppError.notFound('dispatch');
      await this.scope.assertDistributor(user, d.distributorId);
      if (d.status !== 'dispatched') throw invalid('dispatch', d.status);
      const lines = await m.getRepository(DispatchLine).find({ where: { dispatchId }, relations: { product: true } });
      const given = new Map((dto.lines ?? []).map((l) => [l.lineId, l.qtyReceived]));
      const transit = await this.stock.location(m, 'transit');
      const dest = await this.stock.location(m, 'distributor', d.distributorId);
      const loss = await this.stock.location(m, 'loss');
      const shortages: Array<{ productId: string; batchId: string; qtyInner: number; amount: number }> = [];
      for (const l of lines) {
        const rec = given.has(l.id) ? given.get(l.id)! : l.qtyOuter;
        if (rec > l.qtyOuter) throw new AppError('QTY_EXCEEDS', 422, { product: l.product!.nameEn, remaining: l.qtyOuter });
        const per = l.product!.innerPerOuter;
        if (rec > 0) await this.stock.move(m, { from: transit.id, to: dest.id, productId: l.productId, batchId: l.batchId, qty: rec * per, docType: 'dispatch_in', docId: d.id, docNo: d.invoiceNo, by: user.id });
        const short = l.qtyOuter - rec;
        if (short > 0) {
          await this.stock.move(m, { from: transit.id, to: loss.id, productId: l.productId, batchId: l.batchId, qty: short * per, docType: 'dispatch_short', docId: d.id, docNo: d.invoiceNo, reason: dto.note ?? 'Short received', by: user.id });
          shortages.push({ productId: l.productId, batchId: l.batchId, qtyInner: short * per, amount: Math.round((l.net * short) / l.qtyOuter) });
        }
        await m.getRepository(DispatchLine).update(l.id, { qtyReceived: rec });
      }
      const status = shortages.length ? 'received_short' : 'received';
      await m.getRepository(Dispatch).update(dispatchId, { status, receivedBy: user.id, receivedAt: new Date() });
      if (shortages.length)
        await createShortageClaim(m, { distributorId: d.distributorId, depotId: d.depotId, dispatchId, invoiceNo: d.invoiceNo, userId: user.id, note: dto.note, lines: shortages });
      await this.audit.log({ actor: user, action: 'receive', entity: 'dispatch', entityId: dispatchId, after: { status, lines: dto.lines ?? 'all' } }, m);
    });
    return this.getDispatch(dispatchId, user);
  }

  async listDispatches(q: DispatchQuery, user: AuthUser) {
    const qb = this.dispatches.createQueryBuilder('x').leftJoinAndSelect('x.distributor', 'd').orderBy('x.createdAt', 'DESC');
    this.scope.applyToDistributors(qb, user, 'd');
    if (user.scope === 'depot') qb.andWhere('x.depot_id = :myDepot', { myDepot: user.depotId });
    if (q.status) qb.andWhere('x.status = :st', { st: q.status });
    if (q.distributorId) qb.andWhere('x.distributor_id = :dist', { dist: q.distributorId });
    if (q.depotId) qb.andWhere('x.depot_id = :dep', { dep: q.depotId });
    if (q.from) qb.andWhere('x.dispatch_date >= :from', { from: q.from });
    if (q.to) qb.andWhere('x.dispatch_date <= :to', { to: q.to });
    if (q.q) qb.andWhere('(x.invoice_no ILIKE :q OR x.gate_pass_no ILIKE :q OR d.code ILIKE :q)', { q: `%${q.q}%` });
    const [items, total] = await qb.skip((q.page - 1) * q.pageSize).take(q.pageSize).getManyAndCount();
    return pageOf(
      items.map((x) => ({
        ...r({ ...x, distributor: undefined }, ['gross', 'discount', 'net']),
        distributor: { id: x.distributor!.id, code: x.distributor!.code, businessName: x.distributor!.businessName, businessNameUr: x.distributor!.businessNameUr },
      })),
      total,
      q,
    );
  }

  /** Everything needed to print the invoice, gate pass and loading list. */
  async getDispatch(id: string, user: AuthUser) {
    const x = await this.dispatches.findOne({ where: { id }, relations: { distributor: true, depot: true, order: true } });
    if (!x) throw AppError.notFound('dispatch');
    await this.scope.assertDistributor(user, x.distributorId);
    const lines = await this.ds.getRepository(DispatchLine).find({ where: { dispatchId: id }, relations: { product: true, batch: true } });
    const [{ bal }] = await this.ds.query(
      `SELECT COALESCE(SUM(debit - credit), 0) AS bal FROM ledger_entries WHERE account_type = 'distributor' AND account_id = $1`,
      [x.distributorId],
    );
    const dist = x.distributor!;
    return {
      ...r({ ...x, distributor: undefined, depot: undefined, order: undefined }, ['gross', 'discount', 'net']),
      orderNo: x.order!.orderNo,
      distributor: { id: dist.id, code: dist.code, businessName: dist.businessName, businessNameUr: dist.businessNameUr, ownerName: dist.ownerName, phone: dist.phone, address: dist.address },
      depot: { id: x.depot!.id, code: x.depot!.code, nameEn: x.depot!.nameEn, nameUr: x.depot!.nameUr, address: x.depot!.address },
      balanceNow: toRupees(Number(bal)),
      totalKg: lines.reduce((a, l) => a + kgOf(l.qtyOuter * l.product!.innerPerOuter, l.product!.innerWeightG), 0),
      totalOuter: lines.reduce((a, l) => a + l.qtyOuter, 0),
      lines: lines.map((l) => ({
        id: l.id,
        orderLineId: l.orderLineId,
        productId: l.productId,
        productCode: l.product!.code,
        productName: l.product!.nameEn,
        productNameUr: l.product!.nameUr,
        outerUnit: l.product!.outerUnit,
        batchNo: l.batch!.batchNo,
        expiryDate: l.batch!.expiryDate,
        qtyOuter: l.qtyOuter,
        qtyReceived: l.qtyReceived,
        isFree: l.isFree,
        unitPrice: l.qtyOuter ? toRupees(l.gross / l.qtyOuter) : 0,
        gross: toRupees(l.gross),
        discount: toRupees(l.discount),
        net: toRupees(l.net),
        kg: kgOf(l.qtyOuter * l.product!.innerPerOuter, l.product!.innerWeightG),
      })),
    };
  }

  /** Orders ready for dispatch, grouped for the dispatch screen. */
  pendingForDispatch(q: PageQuery, user: AuthUser) {
    return this.list(Object.assign(new OrderQuery(), q, { status: 'ready,part_dispatched' }), user);
  }
}

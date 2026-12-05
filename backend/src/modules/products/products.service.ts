import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Product, ProductPrice } from './product.entities';
import { PriceDto, ProductDto, ProductQuery, UpdateProductDto } from './products.dto';
import { AppError } from '../../common/app-error';
import { AuthUser } from '../../common/auth-user';
import { FilesService } from '../files/files.service';
import { AuditService } from '../audit/audit.service';
import { toPaisa, toRupees } from '../../common/money';
import { pageOf } from '../../common/pagination';

export const kgPerOuter = (p: Pick<Product, 'innerPerOuter' | 'innerWeightG'>) => Math.round(p.innerPerOuter * p.innerWeightG) / 1000;

export const priceView = (pr: ProductPrice | null | undefined) =>
  pr
    ? {
        effectiveFrom: pr.effectiveFrom,
        distributorPrice: toRupees(pr.distributorPrice),
        shopPriceOuter: toRupees(pr.shopPriceOuter),
        shopPriceInner: toRupees(pr.shopPriceInner),
        mrpInner: pr.mrpInner === null ? null : toRupees(pr.mrpInner),
        note: pr.note,
      }
    : null;

const today = () => new Date().toISOString().slice(0, 10);

@Injectable()
export class ProductsService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Product) private readonly products: Repository<Product>,
    @InjectRepository(ProductPrice) private readonly prices: Repository<ProductPrice>,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  /** Latest price on or before the date, for many products at once. */
  async pricesOn(productIds: string[], date = today()): Promise<Map<string, ProductPrice>> {
    if (!productIds.length) return new Map();
    const rows = await this.prices
      .createQueryBuilder('p')
      .distinctOn(['p.product_id'])
      .where('p.product_id IN (:...ids) AND p.effective_from <= :date', { ids: productIds, date })
      .orderBy('p.product_id')
      .addOrderBy('p.effective_from', 'DESC')
      .getMany();
    return new Map(rows.map((r) => [r.productId, r]));
  }

  private view(p: Product, price?: ProductPrice | null) {
    return { ...p, kgPerOuter: kgPerOuter(p), price: priceView(price) };
  }

  async list(q: ProductQuery) {
    const qb = this.products.createQueryBuilder('p').orderBy('p.sort_order', 'ASC').addOrderBy('p.code', 'ASC');
    if (q.active) qb.andWhere('p.active = :a', { a: q.active === 'true' });
    if (q.q) qb.andWhere('(p.code ILIKE :q OR p.name_en ILIKE :q OR p.name_ur ILIKE :q OR p.barcode = :raw)', { q: `%${q.q}%`, raw: q.q });
    const [items, total] = await qb.skip((q.page - 1) * q.pageSize).take(q.pageSize).getManyAndCount();
    const prices = await this.pricesOn(items.map((i) => i.id), q.date);
    return pageOf(items.map((p) => this.view(p, prices.get(p.id))), total, q);
  }

  async get(id: string) {
    const p = await this.products.findOneBy({ id });
    if (!p) throw AppError.notFound('product');
    const prices = await this.pricesOn([id]);
    return this.view(p, prices.get(id));
  }

  async create(dto: ProductDto, actor: AuthUser) {
    if (await this.products.exists({ where: { code: dto.code } })) throw AppError.exists('product', 'code');
    if (dto.imageFileId) await this.files.assertUsable(dto.imageFileId, actor);
    return this.ds.transaction(async (m) => {
      const repo = m.getRepository(Product);
      const saved = await repo.save(repo.create(dto));
      await this.audit.log({ actor, action: 'create', entity: 'product', entityId: saved.id, after: saved }, m);
      return this.view(saved, null);
    });
  }

  async update(id: string, dto: UpdateProductDto, actor: AuthUser) {
    return this.ds.transaction(async (m) => {
      const repo = m.getRepository(Product);
      const before = await repo.findOneBy({ id });
      if (!before) throw AppError.notFound('product');
      if (dto.imageFileId && dto.imageFileId !== before.imageFileId) await this.files.assertUsable(dto.imageFileId, actor);
      if (dto.code && dto.code !== before.code && (await repo.exists({ where: { code: dto.code } }))) throw AppError.exists('product', 'code');
      const saved = await repo.save({ ...before, ...dto });
      await this.audit.log({ actor, action: 'update', entity: 'product', entityId: id, before, after: saved }, m);
      return this.get(id);
    });
  }

  async priceHistory(id: string) {
    if (!(await this.products.exists({ where: { id } }))) throw AppError.notFound('product');
    const rows = await this.prices.find({ where: { productId: id }, order: { effectiveFrom: 'DESC' } });
    return rows.map((r) => ({ id: r.id, ...priceView(r), createdAt: r.createdAt }));
  }

  /** Adds a price from a date. Existing prices are never edited, so old bills keep their price. */
  async setPrice(productId: string, dto: PriceDto, actor: AuthUser, manager?: import('typeorm').EntityManager) {
    const run = async (m: import('typeorm').EntityManager) => {
      if (!(await m.getRepository(Product).exists({ where: { id: productId } }))) throw AppError.notFound('product');
      const repo = m.getRepository(ProductPrice);
      if (await repo.exists({ where: { productId, effectiveFrom: dto.effectiveFrom } })) throw new AppError('PRICE_DATE_EXISTS', 409);
      const saved = await repo.save(
        repo.create({
          productId,
          effectiveFrom: dto.effectiveFrom,
          distributorPrice: toPaisa(dto.distributorPrice),
          shopPriceOuter: toPaisa(dto.shopPriceOuter),
          shopPriceInner: toPaisa(dto.shopPriceInner),
          mrpInner: dto.mrpInner === undefined || dto.mrpInner === null ? null : toPaisa(dto.mrpInner),
          note: dto.note ?? null,
          createdBy: actor.id,
        }),
      );
      await this.audit.log({ actor, action: 'create', entity: 'product_price', entityId: saved.id, after: saved }, m);
      return priceView(saved);
    };
    return manager ? run(manager) : this.ds.transaction(run);
  }
}

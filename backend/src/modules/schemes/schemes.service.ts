import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Type } from 'class-transformer';
import {
  ArrayUnique, IsArray, IsBoolean, IsDateString, IsIn, IsNotEmpty, IsNumber, IsObject, IsOptional, IsString, IsUUID, Matches, MaxLength,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { DataSource, Repository } from 'typeorm';
import { Scheme, SchemeType } from './scheme.entity';
import { AppError } from '../../common/app-error';
import { AuthUser } from '../../common/auth-user';
import { AuditService } from '../audit/audit.service';
import { PageQuery, pageOf } from '../../common/pagination';
import { toPaisa } from '../../common/money';

export class SchemeDto {
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_\-]{0,29}$/) code: string;
  @IsString() @IsNotEmpty() @MaxLength(120) nameEn: string;
  @IsOptional() @IsString() @MaxLength(120) nameUr?: string | null;
  @IsOptional() @IsIn(['primary', 'trade']) level?: 'primary' | 'trade';
  @IsIn(['free_goods', 'percent', 'flat_per_outer', 'order_percent']) type: SchemeType;
  @IsObject() rule: Record<string, number | string>;
  @IsDateString() startDate: string;
  @IsDateString() endDate: string;
  @IsOptional() @IsBoolean() combinable?: boolean;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsArray() @ArrayUnique() @IsUUID('all', { each: true }) productIds?: string[];
  @IsOptional() @IsArray() @ArrayUnique() @IsUUID('all', { each: true }) zoneIds?: string[];
  @IsOptional() @IsArray() @ArrayUnique() @IsUUID('all', { each: true }) distributorIds?: string[];
}
export class UpdateSchemeDto extends PartialType(SchemeDto) {}
export class SchemeQuery extends PageQuery {
  @IsOptional() @IsIn(['true', 'false']) activeOn?: string;
  @IsOptional() @IsDateString() date?: string;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);

/** Validates the rule object for the type. Returns a message or null. */
export function ruleProblem(type: SchemeType, rule: Record<string, unknown>): string | null {
  switch (type) {
    case 'free_goods':
      if (!(Number.isInteger(rule.buyQty) && (rule.buyQty as number) >= 1)) return 'buyQty must be a whole number of cartons/bags (1 or more)';
      if (!(Number.isInteger(rule.freeQty) && (rule.freeQty as number) >= 1)) return 'freeQty must be a whole number (1 or more)';
      if (rule.freeProductId !== undefined && typeof rule.freeProductId !== 'string') return 'freeProductId must be a product id';
      return null;
    case 'percent':
      return num(rule.percent) > 0 && num(rule.percent) <= 100 ? null : 'percent must be between 0 and 100';
    case 'flat_per_outer':
      return num(rule.amount) > 0 ? null : 'amount must be more than 0';
    case 'order_percent':
      if (!(num(rule.minOrderValue) >= 0)) return 'minOrderValue must be 0 or more';
      return num(rule.percent) > 0 && num(rule.percent) <= 100 ? null : 'percent must be between 0 and 100';
  }
}

export interface PricedLine {
  productId: string;
  qtyOuter: number;
  unitPrice: number; // paisa per outer
}

export interface SchemeResult {
  /** Paisa discount per paid line (same order as input). */
  lineDiscounts: number[];
  freeLines: Array<{ productId: string; qtyOuter: number; schemeId: string }>;
  applied: Array<{ schemeId: string; code: string; benefit: number }>;
}

@Injectable()
export class SchemesService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Scheme) private readonly repo: Repository<Scheme>,
    private readonly audit: AuditService,
  ) {}

  private validate(dto: Partial<SchemeDto>, cur?: Scheme) {
    const type = (dto.type ?? cur?.type)!;
    const rule = dto.rule ?? cur?.rule ?? {};
    const problem = ruleProblem(type, rule);
    if (problem) throw AppError.hierarchy(problem);
    const start = dto.startDate ?? cur?.startDate;
    const end = dto.endDate ?? cur?.endDate;
    if (start && end && end < start) throw AppError.hierarchy('End date is before start date.');
  }

  async list(q: SchemeQuery) {
    const qb = this.repo.createQueryBuilder('s').orderBy('s.start_date', 'DESC');
    if (q.activeOn === 'true') qb.andWhere('s.active AND :d BETWEEN s.start_date AND s.end_date', { d: q.date ?? new Date().toISOString().slice(0, 10) });
    if (q.q) qb.andWhere('(s.code ILIKE :q OR s.name_en ILIKE :q)', { q: `%${q.q}%` });
    const [items, total] = await qb.skip((q.page - 1) * q.pageSize).take(q.pageSize).getManyAndCount();
    return pageOf(items, total, q);
  }

  async create(dto: SchemeDto, user: AuthUser) {
    this.validate(dto);
    if (await this.repo.exists({ where: { code: dto.code } })) throw AppError.exists('scheme', 'code');
    return this.ds.transaction(async (m) => {
      const s = await m.getRepository(Scheme).save(m.getRepository(Scheme).create({ ...dto, createdBy: user.id }));
      await this.audit.log({ actor: user, action: 'create', entity: 'scheme', entityId: s.id, after: s }, m);
      return s;
    });
  }

  async update(id: string, dto: UpdateSchemeDto, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const cur = await m.getRepository(Scheme).findOneBy({ id });
      if (!cur) throw AppError.notFound('scheme');
      this.validate(dto, cur);
      const s = await m.getRepository(Scheme).save({ ...cur, ...dto });
      await this.audit.log({ actor: user, action: 'update', entity: 'scheme', entityId: id, before: cur, after: s }, m);
      return s;
    });
  }

  /** Primary schemes valid for this distributor on this date. */
  async applicable(distributor: { id: string; zoneId: string }, date: string, level: 'primary' | 'trade' = 'primary'): Promise<Scheme[]> {
    return this.repo
      .createQueryBuilder('s')
      .where(`s.active AND s.level = :level AND :d BETWEEN s.start_date AND s.end_date`, { d: date, level })
      .andWhere(`(cardinality(s.zone_ids) = 0 OR :z = ANY(s.zone_ids))`, { z: distributor.zoneId })
      .andWhere(`(cardinality(s.distributor_ids) = 0 OR :dist = ANY(s.distributor_ids))`, { dist: distributor.id })
      .getMany();
  }

  evaluate(schemes: Scheme[], lines: PricedLine[], freeUnitPrice: (productId: string) => number): SchemeResult {
    return evaluateSchemes(schemes, lines, freeUnitPrice);
  }
}

/**
 * Applies schemes to priced order lines.
 * All combinable schemes apply together. A non-combinable scheme applies alone, and only when its
 * benefit is larger than all combinable schemes together; the best one wins.
 */
export function evaluateSchemes(schemes: Scheme[], lines: PricedLine[], freeUnitPrice: (productId: string) => number): SchemeResult {
  const single = (s: Scheme) => {
    const disc = lines.map(() => 0);
    const free: SchemeResult['freeLines'] = [];
    let benefit = 0;
    const qualifies = (l: PricedLine) => !s.productIds.length || s.productIds.includes(l.productId);
    const r = s.rule as Record<string, number | string>;
    if (s.type === 'free_goods') {
      lines.forEach((l) => {
        if (!qualifies(l)) return;
        const qty = Math.floor(l.qtyOuter / (r.buyQty as number)) * (r.freeQty as number);
        if (qty > 0) {
          const productId = (r.freeProductId as string) || l.productId;
          free.push({ productId, qtyOuter: qty, schemeId: s.id });
          benefit += qty * freeUnitPrice(productId);
        }
      });
    } else if (s.type === 'percent') {
      lines.forEach((l, i) => {
        if (qualifies(l)) disc[i] = Math.round((l.qtyOuter * l.unitPrice * (r.percent as number)) / 100);
      });
    } else if (s.type === 'flat_per_outer') {
      lines.forEach((l, i) => {
        if (qualifies(l)) disc[i] = Math.min(l.qtyOuter * l.unitPrice, l.qtyOuter * toPaisa(r.amount as number));
      });
    } else if (s.type === 'order_percent') {
      const gross = lines.reduce((a, l) => a + l.qtyOuter * l.unitPrice, 0);
      if (gross >= toPaisa(r.minOrderValue as number)) {
        lines.forEach((l, i) => (disc[i] = Math.round((l.qtyOuter * l.unitPrice * (r.percent as number)) / 100)));
      }
    }
    benefit += disc.reduce((a, b) => a + b, 0);
    return { disc, free, benefit };
  };

  const results = schemes.map((s) => ({ s, ...single(s) })).filter((x) => x.benefit > 0);
  const combinable = results.filter((x) => x.s.combinable);
  const sumCombinable = combinable.reduce((a, x) => a + x.benefit, 0);
  const bestAlone = results.filter((x) => !x.s.combinable).sort((a, b) => b.benefit - a.benefit)[0];
  const chosen = bestAlone && bestAlone.benefit > sumCombinable ? [bestAlone] : combinable;

  const lineDiscounts = lines.map((l, i) => Math.min(l.qtyOuter * l.unitPrice, chosen.reduce((a, x) => a + x.disc[i], 0)));
  return {
    lineDiscounts,
    freeLines: chosen.flatMap((x) => x.free),
    applied: chosen.map((x) => ({ schemeId: x.s.id, code: x.s.code, benefit: x.benefit })),
  };
}

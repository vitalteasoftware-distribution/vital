import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditLog } from './audit-log.entity';
import { AuthUser } from '../../common/auth-user';
import { PageQuery, pageOf } from '../../common/pagination';

const SECRET_FIELDS = ['passwordHash', 'refreshHash'];

/** Keeps only plain data and removes secrets before storing a snapshot. */
export function snapshot(obj: unknown): Record<string, unknown> | null {
  if (!obj || typeof obj !== 'object') return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (SECRET_FIELDS.includes(k)) continue;
    if (v !== null && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v)) continue; // skip relations
    out[k] = v;
  }
  return out;
}

export interface AuditInput {
  actor?: Pick<AuthUser, 'id' | 'deviceRowId' | 'ip'> | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
}

@Injectable()
export class AuditService {
  constructor(@InjectRepository(AuditLog) private readonly repo: Repository<AuditLog>) {}

  /** Write an audit row; pass the transaction's manager so it commits or rolls back with the change. */
  async log(input: AuditInput, manager?: EntityManager) {
    const repo = manager ? manager.getRepository(AuditLog) : this.repo;
    const before = snapshot(input.before);
    const after = snapshot(input.after);
    // On updates keep only the fields that changed.
    if (before && after) {
      for (const k of Object.keys(after)) {
        if (JSON.stringify(before[k]) === JSON.stringify(after[k]) && k !== 'id') {
          delete before[k];
          delete after[k];
        }
      }
      delete before.updatedAt;
      delete after.updatedAt;
    }
    await repo.insert({
      userId: input.actor?.id ?? null,
      deviceId: input.actor?.deviceRowId ?? null,
      ip: input.actor?.ip ?? null,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId ?? null,
      before: before as any,
      after: after as any,
    });
  }

  async list(q: PageQuery & { userId?: string; entity?: string; entityId?: string; from?: string; to?: string }) {
    const qb = this.repo.createQueryBuilder('a').orderBy('a.id', 'DESC');
    if (q.userId) qb.andWhere('a.user_id = :userId', { userId: q.userId });
    if (q.entity) qb.andWhere('a.entity = :entity', { entity: q.entity });
    if (q.entityId) qb.andWhere('a.entity_id = :entityId', { entityId: q.entityId });
    if (q.from) qb.andWhere('a.at >= :from', { from: q.from });
    if (q.to) qb.andWhere(`a.at < (CAST(:to AS date) + interval '1 day')`, { to: q.to });
    if (q.q) qb.andWhere('(a.action ILIKE :q OR a.entity ILIKE :q)', { q: `%${q.q}%` });
    const [items, total] = await qb.skip((q.page - 1) * q.pageSize).take(q.pageSize).getManyAndCount();
    return pageOf(items, total, q);
  }
}

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ObjectLiteral, Repository, SelectQueryBuilder } from 'typeorm';
import { AuthUser } from '../../common/auth-user';
import { AppError } from '../../common/app-error';
import { Distributor } from './org.entities';

/**
 * Data scope (SRS 3): each user sees only distributors at or below their level.
 * all = office roles; depot = depot keeper; zone = ZM; so = SO; distributor/salesman = own distributor.
 */
@Injectable()
export class ScopeService {
  constructor(@InjectRepository(Distributor) private readonly distributors: Repository<Distributor>) {}

  /** SQL condition on a distributors alias, or null when the user sees everything. */
  distributorCondition(user: AuthUser, alias: string): { sql: string; params: Record<string, unknown> } | null {
    switch (user.scope) {
      case 'all':
        return null;
      case 'depot':
        return user.depotId ? { sql: `${alias}.depot_id = :scopeDepot`, params: { scopeDepot: user.depotId } } : { sql: '1=0', params: {} };
      case 'zone':
        return user.zoneId ? { sql: `${alias}.zone_id = :scopeZone`, params: { scopeZone: user.zoneId } } : { sql: '1=0', params: {} };
      case 'so':
        return { sql: `${alias}.so_user_id = :scopeSo`, params: { scopeSo: user.id } };
      case 'distributor':
      case 'salesman':
        return user.distributorId ? { sql: `${alias}.id = :scopeDist`, params: { scopeDist: user.distributorId } } : { sql: '1=0', params: {} };
    }
  }

  /** Adds the scope to a query that has a distributors alias. */
  applyToDistributors<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, user: AuthUser, alias = 'd') {
    const c = this.distributorCondition(user, alias);
    if (c) qb.andWhere(c.sql, c.params);
    return qb;
  }

  /** Adds the scope to a query over a table with a distributor_id column. */
  applyByDistributorId<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, user: AuthUser, column: string) {
    const c = this.distributorCondition(user, 'sd');
    if (c) qb.andWhere(`${column} IN (SELECT sd.id FROM distributors sd WHERE ${c.sql})`, c.params);
    return qb;
  }

  async canSeeDistributor(user: AuthUser, distributorId: string): Promise<boolean> {
    const qb = this.distributors.createQueryBuilder('d').where('d.id = :id', { id: distributorId });
    this.applyToDistributors(qb, user);
    return (await qb.getCount()) > 0;
  }

  async assertDistributor(user: AuthUser, distributorId: string) {
    const exists = await this.distributors.exists({ where: { id: distributorId } });
    if (!exists) throw AppError.notFound('distributor');
    if (!(await this.canSeeDistributor(user, distributorId))) throw AppError.outOfScope();
  }
}

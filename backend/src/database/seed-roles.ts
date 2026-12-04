import { EntityManager } from 'typeorm';
import { Role } from '../modules/rbac/role.entity';
import { SYSTEM_ROLES } from '../modules/rbac/permissions';

/**
 * Creates the system roles if missing. Existing roles keep any permission changes the Admin made,
 * except `admin`, which always gets the full list (so new permissions reach it).
 */
export async function seedRoles(m: EntityManager) {
  const repo = m.getRepository(Role);
  for (const def of SYSTEM_ROLES) {
    const existing = await repo.findOne({ where: { code: def.code } });
    if (!existing) await repo.save(repo.create({ ...def, isSystem: true }));
    else if (def.code === 'admin') await repo.update(existing.id, { permissions: def.permissions });
  }
}

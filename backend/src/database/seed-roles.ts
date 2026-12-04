import { EntityManager } from 'typeorm';
import { Role } from '../modules/rbac/role.entity';
import { SYSTEM_ROLES } from '../modules/rbac/permissions';

/**
 * Creates missing system roles and gives existing ones any NEW default permissions (added in a later
 * version). Permissions the Admin removed on purpose stay removed. The admin role always has everything.
 * Runs at every API start, so an update reaches existing installations.
 */
export async function seedRoles(m: EntityManager) {
  const repo = m.getRepository(Role);
  for (const def of SYSTEM_ROLES) {
    const existing = await repo.findOne({ where: { code: def.code } });
    if (!existing) {
      await repo.save(repo.create({ ...def, isSystem: true, seededPermissions: def.permissions }));
      continue;
    }
    if (def.code === 'admin') {
      await repo.update(existing.id, { permissions: def.permissions, seededPermissions: def.permissions });
      continue;
    }
    const added = def.permissions.filter((p) => !existing.seededPermissions.includes(p) && !existing.permissions.includes(p));
    await repo.update(existing.id, { permissions: [...existing.permissions, ...added], seededPermissions: def.permissions });
  }
}

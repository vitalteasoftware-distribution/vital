import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from './database/data-source';
import { seedRoles } from './database/seed-roles';
import { Role } from './modules/rbac/role.entity';
import { User } from './modules/users/user.entity';
import { hashPassword } from './common/password';

/** Runs migrations, creates the system roles and the first admin account. Safe to run again. */
async function main() {
  const ds = await new DataSource(dataSourceOptions()).initialize();
  await ds.runMigrations();
  await seedRoles(ds.manager);
  const username = (process.env.SEED_ADMIN_USERNAME ?? 'admin').toLowerCase();
  const users = ds.getRepository(User);
  if (!(await users.exists({ where: { username } }))) {
    const password = process.env.SEED_ADMIN_PASSWORD;
    if (!password) throw new Error('Set SEED_ADMIN_PASSWORD');
    const role = await ds.getRepository(Role).findOneByOrFail({ code: 'admin' });
    await users.save(users.create({ username, fullName: 'System Admin', roleId: role.id, passwordHash: await hashPassword(password), mustChangePassword: true }));
    console.log(`Created admin user "${username}" (must change password at first login).`);
  } else console.log(`Admin user "${username}" already exists.`);
  await ds.destroy();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/database/data-source';
import { seedRoles } from '../src/database/seed-roles';
import { Role } from '../src/modules/rbac/role.entity';
import { User } from '../src/modules/users/user.entity';
import { hashPassword } from '../src/common/password';

export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgres://vital:vital@localhost:5432/vital_test';

/** Fresh schema + roles + one admin (password already changed). */
export async function resetDatabase() {
  const ds = await new DataSource(dataSourceOptions(TEST_DB)).initialize();
  await ds.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await ds.runMigrations();
  await seedRoles(ds.manager);
  const role = await ds.getRepository(Role).findOneByOrFail({ code: 'admin' });
  await ds.getRepository(User).save({
    username: 'admin', fullName: 'Admin', roleId: role.id, passwordHash: await hashPassword('Admin@1234'), mustChangePassword: false,
  });
  await ds.destroy();
}

export async function createApp(): Promise<INestApplication> {
  process.env.DATABASE_URL = TEST_DB;
  process.env.JWT_ACCESS_SECRET = 'test-access-secret';
  process.env.ACCESS_TOKEN_TTL = '15m';
  const { AppModule } = await import('../src/app.module');
  const { configureApp } = await import('../src/bootstrap');
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = configureApp(mod.createNestApplication());
  await app.init();
  return app;
}

export class Client {
  token = '';
  refreshToken = '';
  constructor(private readonly app: INestApplication, public readonly deviceId = `dev-${Math.random().toString(36).slice(2)}`) {}

  private req(method: 'get' | 'post' | 'patch' | 'put', url: string) {
    const r = request(this.app.getHttpServer())[method](`/api/v1${url}`);
    if (this.token) r.set('Authorization', `Bearer ${this.token}`);
    return r;
  }
  get(url: string) { return this.req('get', url); }
  post(url: string, body?: object) { return this.req('post', url).send(body ?? {}); }
  patch(url: string, body: object) { return this.req('patch', url).send(body); }
  put(url: string, body: object) { return this.req('put', url).send(body); }
  upload(url: string, file: Buffer, fields: Record<string, string> = {}) {
    const r = this.req('post', url).attach('file', file, 'data.xlsx');
    for (const [k, v] of Object.entries(fields)) r.field(k, v);
    return r;
  }

  async login(username: string, password: string, platform = 'android') {
    const res = await request(this.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username, password, deviceId: this.deviceId, platform, deviceName: 'Test' });
    if (res.status === 200) {
      this.token = res.body.accessToken;
      this.refreshToken = res.body.refreshToken;
    }
    return res;
  }

  /** Logs in with a temporary password and sets a permanent one. */
  async firstLogin(username: string, tempPassword: string, newPassword = 'Strong@1234') {
    const res = await this.login(username, tempPassword);
    expect(res.status).toBe(200);
    const ch = await this.post('/auth/change-password', { currentPassword: tempPassword, newPassword });
    expect(ch.status).toBe(200);
    return res;
  }
}

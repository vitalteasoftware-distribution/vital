import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { seedRoles } from './seed-roles';

/** Keeps system roles up to date at every start (new permissions from new versions). */
@Injectable()
export class RoleSeeder implements OnApplicationBootstrap {
  constructor(private readonly ds: DataSource) {}
  async onApplicationBootstrap() {
    await this.ds.transaction((m) => seedRoles(m));
  }
}

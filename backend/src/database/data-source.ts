import 'reflect-metadata';
import { DataSource, DataSourceOptions } from 'typeorm';
import { ENTITIES } from './entities';
import * as path from 'path';

// Loads .env when run from the CLI (npm run migration:*)
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require('fs').readFileSync(path.join(process.cwd(), '.env'), 'utf8').split('\n').forEach((line: string) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  });
} catch {
  /* no .env file */
}

export const dataSourceOptions = (url = process.env.DATABASE_URL): DataSourceOptions => ({
  type: 'postgres',
  url,
  entities: ENTITIES,
  migrations: [path.join(__dirname, 'migrations', '*.{ts,js}')],
  synchronize: false,
  migrationsRun: false,
});

export default new DataSource(dataSourceOptions());

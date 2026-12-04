import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Setting } from './setting.entity';
import { AppError } from '../../common/app-error';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../../common/auth-user';

type Validator = (v: unknown) => boolean;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isVersion = (v: unknown) => typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v);
const isPosInt = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
const isPct = (v: unknown) => v === null || (typeof v === 'number' && v >= 0 && v <= 100);

/** Known settings with defaults (SRS 11.2). Later phases add their own keys. */
export const SETTING_DEFS: Record<string, { default: unknown; validate: Validator; description: string }> = {
  'company.profile': {
    default: { nameEn: 'Vital Tea', nameUr: 'وائٹل ٹی', phone: '', address: '', receiptFooterEn: '', receiptFooterUr: '' },
    validate: isObj,
    description: 'Company name, contact details and receipt footer',
  },
  'app.min_version': {
    default: { android: '1.0.0', windows: '1.0.0' },
    validate: (v) => isObj(v) && Object.values(v).every(isVersion),
    description: 'Oldest app version allowed to connect, per platform',
  },
  'security.max_failed_logins': { default: 5, validate: isPosInt, description: 'Wrong passwords before lock' },
  'security.lock_minutes': { default: 15, validate: isPosInt, description: 'Lock duration after too many wrong passwords' },
  'stock.near_expiry_days': { default: 60, validate: isPosInt, description: 'Batches expiring within this many days are flagged' },
  'credit.default_mode_distributor': {
    default: 'off', validate: (v) => ['off', 'warning', 'block'].includes(v as string), description: 'Default credit-limit mode for new distributors',
  },
  'credit.default_mode_shop': {
    default: 'off', validate: (v) => ['off', 'warning', 'block'].includes(v as string), description: 'Default credit-limit mode for new shops',
  },
  'discount.zm_so_confirmation_default': { default: true, validate: (v) => typeof v === 'boolean', description: 'ZM/SO discount needs confirmation (default ON)' },
  'discount.so_monthly_budget': { default: null, validate: (v) => v === null || isPosInt(v), description: 'SO monthly discount budget in Rs (null = no limit)' },
  'discount.zm_monthly_budget': { default: null, validate: (v) => v === null || isPosInt(v), description: 'ZM monthly discount budget in Rs (null = no limit)' },
  'discount.so_max_pct': { default: null, validate: isPct, description: 'SO max discount % per bill (null = no limit)' },
  'discount.zm_max_pct': { default: null, validate: isPct, description: 'ZM max discount % per bill (null = no limit)' },
  'dayclose.max_unsettled_days': { default: null, validate: (v) => v === null || isPosInt(v), description: 'Block salesman after this many unsettled days (null = off)' },
  'reports.so_reminder_time': { default: '21:00', validate: (v) => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v), description: 'Remind ZM if SO report not submitted by' },
  'helpdesk.flag_after_hours': { default: 24, validate: isPosInt, description: 'Flag open tickets after this many hours' },
};

@Injectable()
export class SettingsService {
  private cache = new Map<string, unknown>();
  private loadedAt = 0;

  constructor(
    @InjectRepository(Setting) private readonly repo: Repository<Setting>,
    private readonly audit: AuditService,
  ) {}

  private async load() {
    if (Date.now() - this.loadedAt < 30_000) return;
    const rows = await this.repo.find();
    this.cache = new Map(rows.map((r) => [r.key, r.value]));
    this.loadedAt = Date.now();
  }

  async get<T = unknown>(key: string): Promise<T> {
    const def = SETTING_DEFS[key];
    if (!def) throw new AppError('SETTING_UNKNOWN', 400, { key });
    await this.load();
    return (this.cache.has(key) ? this.cache.get(key) : def.default) as T;
  }

  async all() {
    await this.load();
    return Object.entries(SETTING_DEFS).map(([key, def]) => ({
      key,
      description: def.description,
      value: this.cache.has(key) ? this.cache.get(key) : def.default,
      isDefault: !this.cache.has(key),
    }));
  }

  async set(key: string, value: unknown, actor: AuthUser) {
    const def = SETTING_DEFS[key];
    if (!def) throw new AppError('SETTING_UNKNOWN', 400, { key });
    if (!def.validate(value)) throw new AppError('SETTING_INVALID', 422, { key });
    const before = await this.get(key);
    await this.repo.manager.transaction(async (m) => {
      await m.getRepository(Setting).save({ key, value: value as object, updatedBy: actor.id });
      await this.audit.log({ actor, action: 'setting', entity: 'setting', entityId: key, before: { value: before }, after: { value } }, m);
    });
    this.loadedAt = 0;
    return { key, value };
  }
}

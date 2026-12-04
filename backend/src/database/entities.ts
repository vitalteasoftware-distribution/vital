import { Role } from '../modules/rbac/role.entity';
import { User } from '../modules/users/user.entity';
import { Device } from '../modules/auth/device.entity';
import { Session } from '../modules/auth/session.entity';
import { Depot, Distributor, RouteEntity, Shop, Zone } from '../modules/org/org.entities';
import { Product, ProductPrice } from '../modules/products/product.entities';
import { LedgerEntry } from '../modules/ledger/ledger-entry.entity';
import { AuditLog } from '../modules/audit/audit-log.entity';
import { Setting } from '../modules/settings/setting.entity';
import { ImportJob } from '../modules/imports/import-job.entity';

export const ENTITIES = [
  Role, User, Device, Session, Zone, Depot, Distributor, RouteEntity, Shop,
  Product, ProductPrice, LedgerEntry, AuditLog, Setting, ImportJob,
];

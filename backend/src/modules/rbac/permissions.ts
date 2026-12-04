/**
 * Permission catalogue. Roles are lists of these codes. New phases add codes here.
 * Data scope (which distributors a user can see) is separate: see ScopeService.
 */
export const PERMISSIONS = {
  'users.view': 'View users',
  'users.manage': 'Create and edit users (any role)',
  'salesmen.manage': 'Create and edit own salesmen (distributor)',
  'devices.reset': 'Reset phone binding and passwords',
  'roles.manage': 'Edit roles and permissions',
  'org.view': 'View zones, depots and distributors',
  'org.manage': 'Create and edit zones, depots and distributors',
  'routes.manage': 'Create and edit routes',
  'shops.view': 'View shops',
  'shops.manage': 'Create and edit shops',
  'products.view': 'View products and prices',
  'products.manage': 'Create and edit products',
  'prices.manage': 'Set prices',
  'ledger.view': 'View ledgers and balances',
  'ledger.opening': 'Post opening balances',
  'settings.view': 'View settings',
  'settings.manage': 'Change settings',
  'imports.run': 'Import data from Excel',
  'audit.view': 'View audit log',
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export type ScopeType = 'all' | 'depot' | 'zone' | 'so' | 'distributor' | 'salesman';

export interface RoleDef {
  code: string;
  nameEn: string;
  nameUr: string;
  scope: ScopeType;
  bindDevice: boolean;
  permissions: Permission[];
}

const VIEW_ALL: Permission[] = ['users.view', 'org.view', 'shops.view', 'products.view', 'ledger.view', 'settings.view'];

/** System roles from SRS section 3. */
export const SYSTEM_ROLES: RoleDef[] = [
  { code: 'admin', nameEn: 'System Admin', nameUr: 'سسٹم ایڈمن', scope: 'all', bindDevice: false, permissions: ALL_PERMISSIONS },
  {
    code: 'it_support', nameEn: 'IT Support', nameUr: 'آئی ٹی سپورٹ', scope: 'all', bindDevice: false,
    permissions: ['users.view', 'devices.reset', 'org.view', 'products.view', 'settings.view'],
  },
  { code: 'owner', nameEn: 'Owner', nameUr: 'مالک', scope: 'all', bindDevice: false, permissions: [...VIEW_ALL, 'audit.view'] },
  {
    code: 'accounts', nameEn: 'Accounts', nameUr: 'اکاؤنٹس', scope: 'all', bindDevice: false,
    permissions: ['org.view', 'shops.view', 'products.view', 'ledger.view', 'ledger.opening', 'settings.view'],
  },
  { code: 'dispatch', nameEn: 'Dispatch / Store', nameUr: 'ڈسپیچ / اسٹور', scope: 'all', bindDevice: false, permissions: ['org.view', 'products.view'] },
  { code: 'depot_keeper', nameEn: 'Depot Keeper', nameUr: 'ڈپو کیپر', scope: 'depot', bindDevice: false, permissions: ['org.view', 'products.view'] },
  {
    code: 'zm', nameEn: 'Zonal Manager', nameUr: 'زونل مینیجر', scope: 'zone', bindDevice: true,
    permissions: ['users.view', 'org.view', 'shops.view', 'products.view', 'ledger.view'],
  },
  {
    code: 'so', nameEn: 'Sales Officer', nameUr: 'سیلز آفیسر', scope: 'so', bindDevice: true,
    permissions: ['users.view', 'org.view', 'shops.view', 'products.view', 'ledger.view'],
  },
  {
    code: 'distributor', nameEn: 'Distributor', nameUr: 'ڈسٹری بیوٹر', scope: 'distributor', bindDevice: true,
    permissions: ['users.view', 'salesmen.manage', 'org.view', 'routes.manage', 'shops.view', 'shops.manage', 'products.view', 'ledger.view'],
  },
  { code: 'salesman', nameEn: 'Salesman', nameUr: 'سیلز مین', scope: 'salesman', bindDevice: true, permissions: ['shops.view', 'products.view'] },
];

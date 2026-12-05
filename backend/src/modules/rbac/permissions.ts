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
  // Phase 2
  'stock.view': 'View stock',
  'stock.manage': 'Stock in from production and adjustments',
  'transfers.manage': 'Send transfers between depots',
  'transfers.receive': 'Receive transfers at a depot',
  'schemes.manage': 'Create and edit company schemes',
  'orders.view': 'View distributor orders',
  'orders.create': 'Create and submit distributor orders',
  'orders.approve': 'Release orders for dispatch, cancel orders',
  'dispatch.manage': 'Dispatch orders, print invoices and gate passes',
  'dispatch.receive': 'Confirm receipt of dispatched stock',
  'payments.view': 'View payments',
  'payments.create': 'Record payments',
  'payments.verify': 'Verify, reject and clear payments and cheques',
  'claims.view': 'View claims',
  'claims.create': 'Raise claims',
  'claims.verify': 'Verify claims (Sales Officer)',
  'claims.receive': 'Receive returned stock at depot',
  'claims.approve': 'Approve claims and credit the ledger',
  'reports.view': 'View reports',
  // Phase 3
  'plans.view': 'View morning deposit plans',
  'plans.manage': 'Enter deposit plans',
  'stock.count': 'Count own distributor stock',
  'distributor.settings': 'Change own distributor settings',
  // Phase 4
  'field.sell': 'Salesman: van sale, booking, delivery, recovery, returns',
  'loads.manage': 'Issue stock to salesmen (load sheets)',
  'dayclose.manage': 'Settle salesmen at day closing',
  'discounts.decide': 'Confirm or reject ZM/SO discounts given in my name',
  'discounts.rules': 'Switch ZM/SO discount confirmation on or off for my zone',
  'secondary.view': 'View shop sales (secondary sales)',
  // Phase 5
  'targets.view': 'View targets and achievement',
  'targets.manage': 'Set company, zone, SO and distributor targets',
  'targets.salesmen': 'Set own salesmen targets (distributor)',
  'dailyreports.submit': 'Submit the SO daily report',
  'dailyreports.view': 'View SO daily reports',
  'dailyreports.comment': 'Comment on SO daily reports',
  'tickets.create': 'Ask for help (help desk tickets)',
  'tickets.manage': 'Answer and close help desk tickets',
  'announcements.manage': 'Send announcements',
  'monitoring.view': 'See phones, sync and login monitoring',
  'territory.transfer': 'Move routes, shops and salesmen between distributors',
  'dashboard.view': 'Owner dashboard and alerts',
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

const VIEW_ALL: Permission[] = [
  'users.view', 'org.view', 'shops.view', 'products.view', 'ledger.view', 'settings.view',
  'stock.view', 'orders.view', 'payments.view', 'claims.view', 'reports.view', 'plans.view', 'secondary.view',
  'targets.view', 'dailyreports.view', 'tickets.create', 'dashboard.view',
];

/** System roles from SRS section 3. */
export const SYSTEM_ROLES: RoleDef[] = [
  { code: 'admin', nameEn: 'System Admin', nameUr: 'سسٹم ایڈمن', scope: 'all', bindDevice: false, permissions: ALL_PERMISSIONS },
  {
    code: 'it_support', nameEn: 'IT Support', nameUr: 'آئی ٹی سپورٹ', scope: 'all', bindDevice: false,
    permissions: ['users.view', 'devices.reset', 'org.view', 'products.view', 'settings.view', 'tickets.create', 'tickets.manage', 'monitoring.view'],
  },
  { code: 'owner', nameEn: 'Owner', nameUr: 'مالک', scope: 'all', bindDevice: false, permissions: [...VIEW_ALL, 'audit.view', 'targets.manage', 'dailyreports.comment', 'announcements.manage'] },
  {
    code: 'accounts', nameEn: 'Accounts', nameUr: 'اکاؤنٹس', scope: 'all', bindDevice: false,
    permissions: [
      'org.view', 'shops.view', 'products.view', 'ledger.view', 'ledger.opening', 'settings.view',
      'stock.view', 'orders.view', 'orders.create', 'orders.approve', 'payments.view', 'payments.create', 'payments.verify',
      'claims.view', 'claims.approve', 'reports.view', 'plans.view', 'secondary.view', 'targets.view', 'dailyreports.view', 'tickets.create', 'dashboard.view',
    ],
  },
  {
    code: 'dispatch', nameEn: 'Dispatch / Store', nameUr: 'ڈسپیچ / اسٹور', scope: 'all', bindDevice: false,
    permissions: [
      'org.view', 'products.view', 'stock.view', 'stock.manage', 'transfers.manage', 'transfers.receive', 'orders.view', 'orders.create',
      'dispatch.manage', 'dispatch.receive', 'claims.view', 'claims.receive', 'reports.view', 'plans.view', 'tickets.create',
    ],
  },
  {
    code: 'depot_keeper', nameEn: 'Depot Keeper', nameUr: 'ڈپو کیپر', scope: 'depot', bindDevice: false,
    permissions: ['org.view', 'products.view', 'stock.view', 'transfers.manage', 'transfers.receive', 'orders.view', 'dispatch.manage', 'claims.view', 'claims.receive', 'tickets.create'],
  },
  {
    code: 'zm', nameEn: 'Zonal Manager', nameUr: 'زونل مینیجر', scope: 'zone', bindDevice: true,
    permissions: [
      'users.view', 'org.view', 'shops.view', 'products.view', 'ledger.view', 'stock.view', 'orders.view', 'payments.view', 'claims.view',
      'reports.view', 'plans.view', 'secondary.view', 'discounts.decide', 'discounts.rules',
      'targets.view', 'dailyreports.view', 'dailyreports.comment', 'tickets.create', 'dashboard.view',
    ],
  },
  {
    code: 'so', nameEn: 'Sales Officer', nameUr: 'سیلز آفیسر', scope: 'so', bindDevice: true,
    permissions: [
      'users.view', 'org.view', 'shops.view', 'products.view', 'ledger.view', 'stock.view', 'orders.view', 'orders.create',
      'payments.view', 'payments.create', 'claims.view', 'claims.create', 'claims.verify', 'reports.view', 'plans.view', 'plans.manage',
      'secondary.view', 'discounts.decide', 'targets.view', 'dailyreports.submit', 'dailyreports.view', 'tickets.create',
    ],
  },
  {
    code: 'distributor', nameEn: 'Distributor', nameUr: 'ڈسٹری بیوٹر', scope: 'distributor', bindDevice: true,
    permissions: [
      'users.view', 'salesmen.manage', 'org.view', 'routes.manage', 'shops.view', 'shops.manage', 'products.view', 'ledger.view',
      'stock.view', 'orders.view', 'orders.create', 'dispatch.receive', 'payments.view', 'payments.create', 'claims.view', 'claims.create',
      'plans.view', 'plans.manage', 'stock.count', 'distributor.settings', 'loads.manage', 'dayclose.manage', 'secondary.view',
      'targets.view', 'targets.salesmen', 'tickets.create',
    ],
  },
  { code: 'salesman', nameEn: 'Salesman', nameUr: 'سیلز مین', scope: 'salesman', bindDevice: true, permissions: ['shops.view', 'products.view', 'field.sell', 'tickets.create', 'targets.view'] },
];

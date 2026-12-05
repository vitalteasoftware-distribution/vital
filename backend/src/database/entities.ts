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
import { DocSequence } from '../modules/numbering/numbering';
import { Batch, StockDoc, StockLocation, StockMovement } from '../modules/stock/stock.entities';
import { Transfer, TransferLine } from '../modules/transfers/transfer.entities';
import { Scheme } from '../modules/schemes/scheme.entity';
import { Dispatch, DispatchLine, PrimaryOrder, PrimaryOrderLine } from '../modules/orders/order.entities';
import { StoredFile } from '../modules/files/stored-file.entity';
import { Payment } from '../modules/payments/payment.entity';
import { Claim, ClaimLine } from '../modules/claims/claim.entities';
import { DepositPlanLine } from '../modules/plans/plan.entities';
import { Announcement, AnnouncementRead, DailyReport, Notification, TerritoryTransfer, Target, Ticket, TicketMessage } from '../modules/control/control.entities';
import { BillDiscount, DiscountRule, LoadLine, LoadSheet, SalesmanDay, ShopBill, ShopBillLine, ShopDelivery, ShopReceipt, ShopReturn, SyncEvent, Visit } from '../modules/field/field.entities';

export const ENTITIES = [
  Role, User, Device, Session, Zone, Depot, Distributor, RouteEntity, Shop,
  Product, ProductPrice, LedgerEntry, AuditLog, Setting, ImportJob,
  // Phase 2
  DocSequence, StockLocation, Batch, StockMovement, StockDoc, Transfer, TransferLine, Scheme,
  PrimaryOrder, PrimaryOrderLine, Dispatch, DispatchLine, StoredFile, Payment, Claim, ClaimLine,
  // Phase 3
  DepositPlanLine,
  // Phase 4
  SalesmanDay, LoadSheet, LoadLine, ShopBill, ShopBillLine, BillDiscount, ShopDelivery, ShopReceipt, ShopReturn, Visit, SyncEvent, DiscountRule,
  // Phase 5
  Target, DailyReport, Ticket, TicketMessage, Announcement, AnnouncementRead, Notification, TerritoryTransfer,
];

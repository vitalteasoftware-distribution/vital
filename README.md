# Vital Tea Distribution Management System (VDMS)

Tracks stock, sales, payments and reports from the company through depots, ~500 distributors and 2,000+ salesmen to shopkeepers. English and Urdu throughout.

The full requirements are in the approved SRS (Claude Docs: "Vital Tea Distribution Management System — SRS").

## What is in this repository

| Folder | What it is |
| --- | --- |
| `backend/` | API server: Node.js 22, NestJS, PostgreSQL 16 |
| `apps/office/` | Office desktop app for Windows (Flutter) |
| `apps/field/` | Android app for salesmen, Sales Officers, Zonal Managers and distributors (Flutter) |
| `packages/core/` | Shared Flutter code: API client, login session, English/Urdu text, used by both apps |
| `scripts/backup.sh` | Nightly database backup with 30-day retention |
| `docs/` | Deployment guide for IT, Phase 1 setup guide, Phase 2–5 guides |

## Status

| Phase | Scope | Status |
| --- | --- | --- |
| 1. Foundation | Login and roles, phone binding, English/Urdu, zones, depots, distributors, routes, shops, products, dated prices, opening balances, settings, audit log, Excel import, office desktop app | **Done** |
| 2. Company operations | Stock with batches and expiry, transfers, schemes, orders with credit check, dispatch with invoice/gate pass/loading list, receipt and shortage claims, payments and cheques, return claims, reports with Excel export | **Done** |
| 3. SO and distributor app | Morning deposit plan, Android app for SO/ZM/distributor (orders, payments with slip photo, ledger, receive stock, returns, stock count, salesmen, routes, shops), office plan view and planned-vs-actual report | **Done** |
| 4. Salesman app | Offline salesman app (van sale, booking, delivery, recovery, returns, new shops, GPS visits), schemes and three discount types, receipts on Bluetooth printer and WhatsApp, vehicle loading, evening day closing, SO/ZM discount confirmation | **Done** |
| 5. Reports and control | Monthly targets and ranking, SO → ZM → Owner daily report chain, month-end ZM/SO discount claim, help desk, announcements and messages, owner dashboard with alerts, IT monitoring, territory transfer, full report catalogue | **Done** |

## Run it on a developer machine

```bash
# 1. Database
createuser -P vital            # password: vital
createdb -O vital vital_dev
createdb -O vital vital_test

# 2. API
cd backend
cp .env.example .env           # adjust if needed
npm install
npm run build
npm run seed                   # creates tables, roles and the first admin (see .env)
npm start                      # http://localhost:3000/api/v1/health
npm test                       # end-to-end tests (uses vital_test)

# 3. Office app (needs Flutter 3.50+)
cd ../apps/office
flutter run -d windows --dart-define=API_URL=http://localhost:3000
```

## Windows installer

Every push to `main` runs CI (`.github/workflows/ci.yml`). The **windows-app** job builds the desktop app; download it from the run's *Artifacts* section. Set the repository variable `API_URL` (Settings → Secrets and variables → Actions → Variables) to the live server address so the app opens with it pre-filled.

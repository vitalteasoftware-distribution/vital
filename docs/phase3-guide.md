# Phase 3 guide: Android app for SOs, ZMs and distributors

One app, installed from the Play Store (or the APK built by CI). After sign-in it shows only what that role can do. It opens in Urdu; English is under More → Language.

## Sales Officer

| Tab | What you do |
| --- | --- |
| Plan | Every morning: for each distributor enter the planned deposit, payment method and order demand. The status updates itself from real payments: Planned → Deposited → Verified (or Short / Missed). Tap **Create order from demand** to send the order. If nothing was deposited, enter the reason. |
| Orders | See your distributors' orders; place new ones with live prices, schemes and credit check. |
| Payments | Record a deposit for a distributor with a photo of the slip. |
| More | Distributors with balances and ledgers; returns (tap a submitted return to verify it after checking the stock). |

## Zonal Manager

Same screens, read-only plans for the whole zone.

## Distributor

| Screen | What you do |
| --- | --- |
| Home | Your balance, credit limit, today's plan, stock on the way, orders in progress, payments being checked. |
| Orders / Payments | Place orders; record deposits with a photo of the slip or screenshot. |
| More → Receive stock | Confirm what arrived; shortages become a claim automatically. |
| More → Returns | Raise a return for damaged or expired stock with photos. |
| More → My stock | Your warehouse stock in cartons, packs and KG. **Count my stock** corrects the system to your physical count (do this once at go-live). |
| More → Salesmen | Add salesmen (they get a temporary password), reset password or phone, block. |
| More → Routes and shops | Shops on each route; add new shops. |
| More → Settings | Order-booking invoice timing (at booking or at delivery). |

## Office

**Today's Plan** (desktop, Sales group) shows every distributor's plan, deposits and order demand for any day, filterable by depot, so dispatch can prepare stock. **Reports → Deposit plan vs actual** gives the monthly picture per SO and distributor, with Excel export.

## Phones

- Each field user is linked to one phone. A new phone needs **Users → Reset phone** (or the distributor resets their own salesmen).
- Blocking a user signs them out at once; the app removes its data.

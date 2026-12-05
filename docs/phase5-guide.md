# Phase 5 guide: targets, daily reports, claims, help desk and control

Phase 5 adds the control layer on top of the daily work. Office screens are in the **Control** group of the desktop app. Phone screens are under **More**.

## Targets

| Level | Who sets it | Measured on |
| --- | --- | --- |
| Company, zone (ZM), SO, distributor | Admin or Owner (desktop: Targets → Edit targets) | Primary sales (dispatched invoices), KG and Rs |
| Salesman | Distributor (phone: More → Targets → Edit) | Secondary sales: van sales plus delivered bookings |

* Targets are monthly. Zone, SO and company targets are the **sum of their distributors' targets** unless you set them directly. Set 0 to go back to the sum.
* Every target shows achieved, %, days left and the **KG needed per day** for the rest of the month (for example "11.8 kg/day for the remaining 27 days").
* Rankings: the desktop Targets screen and the Targets report rank every level by % achieved.
* The salesman sees their own target on **My day** (needs signal).

## Daily report chain

1. **Salesmen** do nothing extra: their synced sales build the report.
2. **SO** (More → My daily report): the report is already filled in per distributor and salesman (KG, Rs, cash sale, recovery, new credit, visits, productive, missed and off-route shops, new shops, returns, discounts, unsettled days, planned vs deposited, closing stock). Add remarks about the market and tap **Send report**. It can be sent again until the ZM comments.
3. **ZM** (More → Team reports, or desktop Daily reports): every SO for the day, sent or not, with zone totals. Open a report to comment; the SO is notified. After the reminder time (setting `reports.so_reminder_time`, default 21:00) a missing report is marked **Not sent** and the ZM gets a message.
4. **Owner**: sees all zones on the desktop and can open any report down to the salesman.

## Month-end ZM/SO discount claim

1. SO: More → **ZM/SO discount claim**, pick the distributor and month.
2. The list shows every confirmed ZM/SO discount of that month with SO and ZM subtotals. Discounts still waiting for confirmation must be confirmed or rejected first.
3. **Submit claim**. Each discount can be claimed only once.
4. Accounts: desktop Claims → open the claim → **Approve**. Approve fully or partly; a rejected line needs a reason. The approved amount is credited to the distributor's ledger.

## Help desk

* Anyone taps **Help → Ask for help**, picks the problem (login, wrong balance, sync, order, printer, app error, other), writes what happened and can add a screenshot. The app adds the role, app version, phone and last sync time.
* Admin sees every ticket in desktop **Help desk**; IT support sees the technical ones (login, sync, printer, app error).
* Status: Open → In progress → Resolved → Closed. The user is notified at each step and rates the answer (1–5 stars). Tickets open longer than the setting `helpdesk.flag_after_hours` (default 24) are flagged.

## Announcements and messages

* Desktop **Announcements → New announcement**: choose roles and/or zones (none = everyone) and an optional end date.
* On the phone the newest unread announcement shows as a banner on the first screen; **More → Messages** lists announcements and notifications (ticket answers, report comments, missing reports).
* The desktop bell icon shows the same messages.
* Phone push notifications (when the app is closed) need a Firebase project. Mr. Adil can create one; until then messages appear when the app is opened.

## Owner dashboard (desktop: Dashboard)

Today and this month: primary and secondary sales in KG and Rs, money received, distributor outstanding and over-limit count, stock in KG (central, depots, in transit, distributors, vehicles), target achievement by zone, top and bottom 10 distributors, and alerts: bounced cheques, over-limit distributors, large day-closing shortages (Rs 5,000 or more), salesman phones not synced for 24 hours, help tickets waiting too long, SO reports not sent.

## Monitoring (desktop, Admin and IT)

Salesmen not synced for 24 hours, sync errors of the last 7 days, failed logins and locked accounts, users online today, and server uptime, memory and database size.

## Territory transfer (desktop, Admin)

1. **Territory transfer → New transfer**: choose the old and new distributor and, if not all, which routes move.
2. Optionally move the salesmen of those routes (only when their days are settled and the vehicle is empty) and close the old distributor for new business.
3. The routes and their shops move with their balances. Each shop ledger gets a "transferred out / transferred in" pair, so history is never edited. A transfer report lists every shop and balance.
4. Money between the two distributors is settled outside the system.

## Reports added

Secondary sales (by distributor, salesman, route, shop, zone or day), shop balances with ageing (0–15, 16–30, 31–60, 60+ days), field activity, booked vs delivered, day closing differences, discounts (scheme, ZM/SO by status, distributor), shop returns by product and reason, targets and ranking. All export to Excel.

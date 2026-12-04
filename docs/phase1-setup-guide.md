# Phase 1 setup guide (for the Admin)

Do these in order. Each step needs the one before it.

1. **First sign-in.** Use `admin` and the password from the server setup. You must set your own password.
2. **Settings.** Set the company name and receipt footer (`company.profile`). Defaults are fine for the rest.
3. **Zones & Depots.** Add every zone. Add the central warehouse (tick *Central warehouse*) and each depot.
4. **Users: ZMs and SOs.** Add each Zonal Manager (with zone), then each Sales Officer (with zone and ZM). Or fill the **Users** Excel template and import all at once. Give each person the temporary password shown; they set their own at first sign-in.
5. **Distributors.** Add each distributor with zone, Sales Officer, supplying depot, payment terms and credit settings.
6. **Products & Prices.** Fill the **Products and prices** Excel template from the company price list and import it. Prices start from the date you choose; future prices can be entered in advance.
7. **Opening balances.** Import **Distributor opening balances** with the cut-off date (e.g. the last day of the month before go-live). Positive = distributor owes the company; negative = advance.
8. **Shops.** For each pilot distributor, fill the **Shops and opening balances** template (route code = Area, e.g. `A`) and import it with the same cut-off date. Routes are created automatically; then open the distributor → Routes and set visit days and the salesman.
9. **Distributor and salesman accounts.** Import or add a *Distributor* user for each distributor and *Salesman* users (distributors can also add their own salesmen later from their app).

## Excel import rules

- Download the template from the app; fill only the **Data** sheet; keep the header row.
- The file is checked first. If anything is wrong, every problem is listed with row and column, and **nothing is saved**. Fix the file and choose it again.
- When the check passes, press **Save to system**. Everything is saved together.
- User imports show temporary passwords **once** — copy them before leaving the screen.

## Everyday admin tasks

| Task | Where |
| --- | --- |
| Someone forgot their password | Users → ⋮ → Reset password |
| Salesman changed phone | Users → ⋮ → Reset phone |
| Someone left | Users → ⋮ → Block (signs them out at once; their phone app wipes its data) |
| Who changed what | Audit Log |

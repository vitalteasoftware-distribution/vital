# Phase 4 guide: salesman app, vehicle loading and day closing

The salesman uses the same Android app as SOs and distributors. When a salesman signs in, the app shows the salesman screens. It opens in Urdu; English is under More → Language.

## Before the first day

1. The distributor adds the salesman (More → Salesmen). The salesman gets a temporary password and changes it at first sign-in. The app then works only on that phone. If the phone changes, the distributor or office uses **Reset phone**.
2. The office or distributor gives the salesman a route with weekdays (More → Routes and shops). Shops on today's route appear first in the app.
3. Optional: set the salesman's **discount limit (%)** (Users → edit). This limits the distributor discount the salesman can give.
4. The distributor pairs the Bluetooth printer in Android settings. In the app, the salesman picks it under **More → Printer** and chooses the paper width (58 mm or 80 mm).

## Salesman's day

| Step | Where | What happens |
| --- | --- | --- |
| Load | Distributor: More → Load vehicles | The distributor issues a load. The app suggests quantities from bookings waiting for delivery. Stock moves from the warehouse to the vehicle, oldest expiry first. |
| Start day | Salesman: Route tab → **Start day** | If earlier days were not settled, the salesman must give a reason. If the company setting "block after N unsettled days" is reached, the day cannot start until the distributor settles. |
| Visit shops | Route tab → tap a shop | **Van sale**, **Book order**, **Deliver** (for bookings), **Recovery only**, **Return**, or **No sale** with a reason. The phone records GPS at each visit. The first visit with GPS saves the shop's location. |
| Receipt | After saving | Prints automatically if the shop takes paper receipts. **WhatsApp** sends the receipt as text to the shop's number. **Share image** sends a picture of the receipt. |
| New shop | Route tab → **New shop** | The shop can be used straight away. It shows as *pending* until the office approves it. |
| My day | My day tab | Van sales, bookings and cash collected today, stock left on the vehicle, and today's records. A green cloud means a record reached the server; orange means it is waiting; red means the server refused it (tap **Try again** after the office fixes the cause). |

### Working without signal

Everything is saved on the phone first, encrypted, and sent when there is signal. Bill numbers are made on the phone (`D001-AB12CD-000123`) so receipts can be printed offline. The bill is priced on the phone with the same formula as the server. If prices changed and the server's total differs, the bill is kept and flagged for the office.

If a salesman is blocked, the app signs out and deletes the data on the phone at its next connection.

## Bills, discounts and credit

* **Schemes** (company trade schemes) apply automatically. Free goods appear on the bill as free lines.
* **ZM/SO discount**: given only when the SO or ZM tells the salesman (usually on the phone). The salesman chooses who approved it and enters % or rupees, with a note. The discount line prints only on that shop's receipt. If confirmation is on (the default), the SO/ZM sees it under **More → Discounts to confirm** and confirms or rejects it. Rejected discounts are not claimable from the company. A ZM can switch confirmation off for the zone or for a single SO (Discounts to confirm → rules icon).
* **Distributor discount**: % or rupees, paid by the distributor, limited by the salesman's discount limit.
* **Credit**: the bill shows previous balance, today's net, received now and new balance. If the shop's credit mode is *Warning*, the salesman sees a warning. If it is *Block*, the bill cannot be saved over the limit unless the shop pays enough now.
* **Invoice timing**: van sales are charged at once. Bookings are charged at booking or at delivery, depending on the distributor's setting. If a booking charged at booking is delivered short or refused, the shop gets a credit note automatically.
* **Payments** always reduce the shop's oldest balance first.

## Returns

The salesman records expired or damaged packs/sachets per product. **Credit** reduces the shop's balance at the shop price. **Replace** gives fresh stock from the vehicle. Returned stock is kept separate on the vehicle and goes to the distributor's returns store at day closing.

## Day closing (distributor)

More → **Day closing** shows each salesman: today's sales and collection, last sync time, and how many days are waiting to be settled.

1. Open the salesman. The app shows van sales, deliveries, returns, payments by JazzCash/Easypaisa/bank, and **cash expected**.
2. Enter the **cash received** and count the stock back from the vehicle (cartons + packs). The expected figures are filled in.
3. **Settle day**. Counted stock goes back to the warehouse, returns go to the returns store, and all pending days up to this one close together.
   * Missing stock is charged to the salesman's account at the shop pack price.
   * A cash difference (short or extra) goes to the salesman's account.

## What the company sees

Secondary sales (shop bills) are view-only for the office, SOs and ZMs. The bills, receipts, deliveries, returns, visits and day settlements are all stored for the Phase 5 reports.

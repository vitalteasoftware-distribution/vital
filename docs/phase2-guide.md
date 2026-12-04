# Phase 2 guide: daily company operations

Everything below is in the office desktop app. Each step is recorded in the Audit Log.

## The order-to-cash flow

| Step | Who | Screen | What happens in the system |
| --- | --- | --- | --- |
| 1. Stock arrives from the factory | Store | Stock → Receive from production | Batch number and expiry recorded; stock added to the depot |
| 2. Send stock to a depot (if needed) | Store | Transfers → Send transfer | Oldest expiry leaves first; stock is "in transit" until received |
| 3. Depot confirms arrival | Depot keeper | Transfers → open → Confirm receipt | Missing cartons are written off as a transit shortage |
| 4. Distributor order | Office / SO | Orders → New order | Prices and schemes applied automatically; credit checked |
| 5. Release for dispatch | Accounts | Orders → open → Release for dispatch | Credit checked again (Block mode stops it) |
| 6. Dispatch | Store / depot | Orders → open → Dispatch | Batches picked oldest expiry first; invoice posted to the distributor ledger; print invoice, gate pass, loading list |
| 7. Distributor confirms receipt | Distributor / office | Dispatches → open → Confirm receipt | Short cartons create a shortage claim automatically |
| 8. Payment | Distributor / SO / accounts | Payments → Record payment | Slip or screenshot attached; duplicates flagged |
| 9. Verification | Accounts | Payments → To verify | Verified payments credit the ledger |

## Cheques

Received → **Mark deposited** → **Mark cleared** (ledger credited). If the bank returns it: **Mark bounced** with the reason. A cleared-then-bounced cheque is reversed in the ledger automatically, and the distributor's bounce count goes up. *Payments → Cheques due* lists cheques due within 7 days, including post-dated ones.

## Claims

| Claim | Flow |
| --- | --- |
| Return (damaged/expired) | Raised by distributor/SO/office → SO **Verify** → depot **Receive stock** (goes to the Returns store, never mixed with saleable stock) → accounts **Approve and credit** (full or part, reason needed for any cut) |
| Dispatch shortage | Created automatically at receipt → accounts **Approve and credit** |

## Credit limit modes (per distributor)

| Mode | What happens when balance + open orders + new order is over the limit |
| --- | --- |
| Off | Nothing is checked |
| Warning | Order goes through; a warning shows on the order and the Orders list |
| Block | Order cannot be submitted or released until a payment is received or the limit is raised |

## Schemes

Schemes apply automatically on orders between their start and end dates, for the chosen products and zones.
Schemes marked *can combine* apply together. A scheme that cannot combine applies alone, and only when it gives more than all the combinable ones together.

## Printing

Invoices, gate passes, loading lists and payment receipts print in **English or Urdu** (switch at the top of the print preview), and can be saved as PDF. Set the company name and footer in Settings → `company.profile`.

## Reports

Reports → choose a report → Show → **Excel** to save. Primary sales can be grouped by distributor, product, zone, Sales Officer, depot, day or month, and show cartons, KG and rupees.

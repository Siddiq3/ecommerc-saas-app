# Bill book and khata

Open **Account → Bill book**, or use the Bill book card on Home. The book is a
manual register for shop-counter business. Online store orders remain in Orders;
they are not automatically added to the book.

## Daily balance

Amounts are stored as integer paise. Enter rupees in the app.

- Starting cash adds the cash held when the register begins.
- Cash and UPI bills increase sales and money in hand.
- Credit bills increase sales and the customer's dues, without adding cash.
- Collections increase money in hand and reduce the customer's dues.
- Expenses reduce money in hand; choose chit, dealer, rent, salary, bills or other.
- Old dues carry a customer's paper-khata balance into the app without moving cash.

## Bill items

A bill can list what was bought: item name, quantity, unit and price per unit.
Tap **Add items** on a bill, then either type the item (works offline) or pick
from **My products** (needs the internet; name and price are copied onto the
bill, so later product edits don't change old bills). Units: pcs, meter, kg,
gram, litre, ml, pair, set, dozen, box. Quantities allow up to 3 decimals
(2.5 m). Once a bill has items, its amount is their total and can't be typed.
Bills without items still work as before. The day book and the customer's
khata show a short list of the items on each bill.

Items are stored per entry in an `items` column (JSON) on the phone; existing
books gain the column on first open. On the server they are a plain list on the
entry record. Deploy the backend first: an older backend rejects entries with
items. A phone on an older app version ignores items and, if it edits such a
bill, saves it without them.

Each day's closing balance becomes the next day's opening balance. Editing or
deleting an earlier entry recalculates later balances. A customer's negative
balance is shown as an advance. Entries can be opened from the day book or the
customer history to edit or delete them.

Khata customers are separate from online-order customers. Add a customer from
Khata or while entering a credit bill, and optionally save a mobile number for
call, WhatsApp and SMS reminders. The app opens the external service; it does not
automatically send a reminder.

A customer's history reads like Khatabook: "You gave" (credit bills, old dues)
and "You got" (payments) columns, each entry showing the balance after it.
**PDF report** builds a statement on the phone (expo-print) and opens the share
sheet. The khata list shows each customer's last entry date and, when customers
hold advances, the total you will give back.

### Suppliers

Khata has **Customers** and **Suppliers** tabs. A party's `partyType` is `customer` or
`supplier`; parties saved before this have none and are customers. For a
supplier, **Got goods on credit** is a `due` entry (no cash moves, you owe more)
and **Paid supplier** is a "Dealer payment" expense naming the supplier (cash out
of the day, you owe less). An expense in the day book can also name a supplier.
Phones gain the `parties.partyType` column on first open. (Not `type`: the change
feed tags each record with its own `type`, and a party field of that name overwrote it.) Deploy the backend first:
an older backend rejects `type` and expenses that name a party, and those records
stay unsynced on the phone until it is updated. Older app versions show
suppliers as customers.

### Add from contacts

**Add from contacts** in the new-customer/supplier sheet opens the phone's
contact picker and fills the name and number (last 10 digits). iOS needs no
permission for the picker; Android asks for `READ_CONTACTS` first. `WRITE_CONTACTS`
is blocked in app.json. `expo-contacts` is a native module: make a new build.
Google Play asks for a contacts declaration in the Data safety form.

### After saving

A new entry for a customer or supplier opens **Transaction saved**
(`app/book/saved.jsx`): the amount, a message with the balance ready to share or
SMS, and buttons to add the next entry for the same party.

## Local storage and sync

Entries save to a SQLite database on the phone before any network request.
Pending records sync after a short delay, when the app returns to the foreground,
every minute while open, or when the sync badge is tapped. The server stores
records per business and exposes a paginated change feed. Deletes sync as flags.

For conflicting edits, the later revision timestamp wins. Timestamps for a local
record increase even if two edits happen in the same millisecond or the phone's
clock moves backwards. Acknowledgements clear only the revision actually sent;
an older response cannot replace a newer unsynced edit. Local writes and sync
transactions are serialized. Changing stores remounts the book session, cancels
timers, and waits for its active sync before closing the old database.

Unsynced records exist only on that phone. Clearing app data or uninstalling
before sync loses those records. The two-phone conflict policy uses device clocks;
it does not merge two edits to the same record field by field.

## Build and API

Install dependencies with `npm ci`. `expo-sqlite` is a native module, so rebuild
the native app when adopting this change. An existing binary without the module
cannot gain it through a JavaScript-only update.

Deploy the companion backend change before distributing the app:

- `POST /v1/businesses/:businessId/book/sync` accepts up to 100 records.
- `GET /v1/businesses/:businessId/book/changes` returns changes and a resume position.

The routes require `book:write` and `book:read`, respectively. Owner and manager
roles receive those permissions. The book uses existing table indexes and its
own business-scoped partition. Store/account removal also purges that partition.
The app and backend copies of the shared validation schemas and roles must match.

## Validation

On 8 November 2026, mobile lint, verification scripts, nine-language catalog
checks, and endpoint matching passed. Both platform bundles and a native iOS
Release build passed. The new storage checks execute production SQL against real
SQLite databases and exercise totals, same-millisecond revisions, offline retry,
delayed conflicts, two-phone restore/deletion and interrupted sync.
The native Android debug build passed, and the companion backend regression
suite passed all 1,507 tests, including 12 bill-book route tests. Backend lint
also passed.

The iPhone Simulator checks passed for starting cash; cash, UPI and credit bills;
required customer validation; expenses; customer creation/editing; collections;
old dues; credit-bill editing/deletion; advance balances; and daily totals. A bill
saved with the local API paused survived an app cold start and synced after the
API resumed. English and Hindi were exercised on the native app. Other languages
have catalog completeness checks, not a full native layout pass.

Screenshots and logs are in ignored `.local-qa/` directories. Call/WhatsApp
handoffs need a suitably configured device; the QA run does not establish actual
message delivery or phone calls.

## Bills, expenses, khata and reports (23 November 2026)

**Bills.** New bills get a number `DDMMYY-n` (the day and that phone's count; two
phones billing offline on the same day can repeat a number). A bill with items can
take a discount (amount = items − discount). A GST slab (5/12/18/28%) marks prices
as GST-inclusive; the bill PDF shows taxable value and CGST/SGST halves. **Share
bill** makes a PDF from the saved bill screen or when you open a bill. On a credit
bill, **Paid now** writes a payment entry for that part, so the khata keeps only the
rest. When a synced bill names catalogue products with whole-number quantities, the
server takes them off stock once (a claim record stops a resent bill from taking
twice). Products with variants or untracked stock are skipped; editing or deleting
a bill does not put stock back.

**Expenses.** "Other" expenses can carry your own name (Tea, Petrol). The names you
use most show as chips. A receipt photo can be added to a bill or expense; it is kept
on this phone only (not synced or backed up). **Repeat every month** adds the expense
on the same day each month on this phone; stop it from Reports.

**Khata.** Delete a customer or supplier from Edit: the party leaves the khata, and
their bills and payments stay in the day book. Set a due date; this phone reminds
you at 9 am that day. Sort the list by highest due, recent, oldest, due date or
name. **PDF report** on the list covers everyone in the tab. **Share ledger link**
gives a customer a page at `storeflick.in/k/<token>` with their balance, dates,
amounts and items (never your notes). The token is 130 random bits made on the
phone. **Turn off ledger link** removes it and the page stops working. The link works
once the party has synced.

**Reports.** Day book → Reports and export: a week or month of sales (cash, UPI,
credit), collections, expenses, sales minus expenses, goods bought on credit,
opening and closing cash, and expenses by head. Export as PDF or CSV (Excel opens
it; formula-like text in notes is neutralised).

Deploy order: backend (schema, `GET /v1/public/khata/:shareToken`, stock), then
web (`/k/[token]`), then a new app build.

## Fixes from emulator testing (24 November 2026)

- Parties sync as `partyType`. A field named `type` was overwritten by the change
  feed's record tag, so customers and suppliers never reached a second phone or a
  reinstall. Covered by a backend test and checked on the emulator (wipe, sign in,
  suppliers restored).
- A new entry, its part payment, and a new party keep one id for the life of the
  form, so a save that fails after writing can be retried without a duplicate.
- Deleted parties are listed under **Recently deleted** in the khata, with Restore.
- Paying a customer's balance to zero clears their due date and its reminder.
- Receipt photos live in a folder per store; deleting the entry or the store's
  offline book deletes them.
- Turning a ledger link off, replacing it, or deleting the store removes its
  lookup record on the server.
- The khata list shows each party's last entry date again (and Recent/Oldest sort
  works); "1 customer owes you" / "You owe 1 supplier" read correctly.

## Entry date

Every entry form (full bill, expense, payment, and the simple khata forms) has a **Date**
field. Tap it to pick an earlier day; future days are disabled so cash in hand is never
counted for a day that has not happened. The bill number follows the chosen day
(`211126-1` for a bill dated 21 Nov), and later days' opening balances update on their own.

## Search, custom reports, stock, bill numbers, reminders (24 November 2026)

- **Search** (day book → search icon): every bill, payment and expense by party name, bill
  number, item, note, expense name, or an exact amount ("250"). Works offline.
- **Reports → Custom**: any From–To range (no future days); opening balance is the cash
  carried into the range.
- **Bill numbers** are `DDMMYY-<phone code>-<n>` (`241126-FV4-1`). Each phone makes a
  three-letter code once per store (kept in the book's `meta` table) and counts only its own
  bills, deleted ones included, so two phones never print the same number. (Two phones drawing
  the same code is a 1-in-32,768 chance.)
- **Stock**: the server keeps, beside each bill, the lines it has taken off stock. Every newer
  copy moves stock by the difference: editing 3 → 1 puts 2 back, deleting puts all back, a resent
  copy changes nothing. Bill items picked from a product sold in variants must name the size
  or colour (`variantId`); that variant's stock is used. Part quantities (2.5 m) and untracked
  products are still left alone.
- **Part-paid bills**: the bill PDF shows "Paid now (Cash/UPI)" and "Balance on credit".
- **Reminders (free)**: every Monday at 10 the phone tells the owner how many customers owe
  and how much; tapping opens the khata's **Remind all** sheet, which steps through everyone
  who owes with one tap each (WhatsApp opens with the amount written). Due-date reminders as
  before. Nothing is sent without the owner tapping: automatic customer messages need a paid
  WhatsApp Business or SMS provider.

## Purchases, returns, receipts, UPI QR, GST summary (24 November 2026)

- **Purchase** (stock bought), **Sales return** (from a customer, a credit note) and **Return to
  supplier** (a debit note) are entry kinds beside Bill. Each can list items, carry GST and be
  paid by cash, UPI or credit. Cash and UPI move the day's money (purchases and refunds out,
  supplier refunds in); credit moves the party's balance. A purchase can keep the supplier's
  own bill number. Catalogue items move stock: purchases and customer returns add, sales and
  returns to suppliers take away; edits and deletions correct it on the server.
- **Receipt printing**: "Print receipt" makes a 58 mm or 80 mm till receipt and opens
  Android's print dialog. A Bluetooth thermal printer needs a print-service app (RawBT, or the
  printer maker's) installed once; then it appears as a printer.
- **UPI QR**: with a UPI ID in Store settings → Payments, bills and receipts show a scan-to-pay
  QR for what is left to pay (credit balance or a UPI bill), reminders add "Pay by UPI: <id>",
  and the customer's ledger page has a "Pay ₹X by UPI" button. Store details are cached in the
  book so bills made offline still carry them (after the app has been online once).
- **GST summary** (Reports, PDF, CSV): GST collected on sales less sales returns, GST paid on
  purchases less returns, by rate, and the net to pay (or credit to carry forward). A summary
  from the book, not a GSTR-1: no HSN codes or customer GSTINs.

## Khata only (25 November 2026)

Each shop has a `usage`: `store` (the online store plus bills and khata: a 3-day trial, then a plan) or `books`
(bills, khata and expenses only: free, never locked, no trial spent).

- **Setup** asks first ("How will you use StoreFlick?"). Khata only skips what-you-sell, the store link (one is made
  from the name with a random tail and kept hidden) and the design step, and lands on a khata Home.
- **Khata only in the app**: Home, Products and Account tabs; no plan banner or lock. Account has "Start online
  store", which starts the email's one free trial if unused, otherwise turns the store on locked until a plan is
  bought on the website. The last known usage is kept on the phone (`sk.usage.<businessId>`) so the right Home shows
  offline.
- **Lock screen** (trial or plan ended) has "Continue free with khata only". Account has "Turn off online store".
  Either closes the public store at once; products, orders and settings are kept.
- **Server**: `POST /v1/businesses/:id/usage` (owner only, works while locked). A khata-only shop may write only
  `/book`, `/products`, `/categories`, `/uploads`, `/notifications`, `/members`, the shop profile and settings
  (`isBooksWrite` in `middleware/entitlement.js`). The public store answers "not open right now" for a khata-only
  shop and, new with this change, for a store whose trial or plan has run out. Paying for a plan on the website
  sets `usage` back to `store`.

## Scan and item code billing (25 November 2026)

Two fast ways to put items on a bill, next to **Type item** and **From my products**. Both work offline.

**Item codes.** A product's or size's `sku` is its item code (no new field). Saved without one, the server makes a
short code: three letters of the name, the size/colour, a number — `COT-M-001`, upper-case A–Z, 0–9 and `-`, at most
20 characters (`packages/shared/src/itemCodes.js`). A product sold in sizes gets codes per size, not on the product.
Codes are unique per store across products and sizes: each has a claim record `SKU#<code>` in the store's partition,
written with a condition, so a duplicate is refused with "Item code X is already used by another product" (409). A
changed code, a removed size or a deleted product frees its codes. A size saved without its code keeps the one it had
(the web dashboard does not send codes). Products made before this get codes the next time they are saved; until then
their typed SKUs are found through the phone's copy only (below), not by the server lookup.

- `GET /v1/businesses/:businessId/products/by-code/:itemCode` → `{ product, variant }`, exact match, any case.
  Permission `product:read`.
- `GET /v1/businesses/:businessId/products/catalog?cursor=` → every product and size row, small, 500 a page: what the
  phone copies.

In the product form, the item code field has a **barcode** button (scan a branded item's existing barcode into it) and
**Generate** (the next free code for the name, from the phone's copy; the server still checks it on save). The code is
shown on each row in Products, on each size in product detail, and in the My products picker on a bill.

**The phone's copy.** A `catalog` table in the book's SQLite database (local only, never synced): one row per thing
that can go on a bill — productId, variantId (`''` for none), name, size label, sku, price, unit, stockTracked — with
an index on `sku`. It is refreshed after a book sync at most every 10 minutes, row by row when a product is saved or
deleted on this phone, and in full after an import (`src/lib/productCache.js`). A code is looked up in the copy first;
when it is missing and the phone is online, the by-code API is asked once and the answer kept.

**Item code box.** At the top of **Add item**: type a code and press Enter (or let a USB/Bluetooth scanner type it);
the item goes on the bill, the box clears and the keyboard stays up for the next code. A whole code that no other code
starts with is added without Enter. Up to 5 suggestions show while typing: code prefix or name. The same product and
size again adds 1 to its quantity.

**Scan billing.** The big **Scan** button on a bill with items (sale, purchase, returns), or **Scan** in Add item,
opens the camera (expo-camera). It stays open: each code adds its item or 1 more; the same code is taken once per 1.2 s.
Success beeps and taps; an unknown code buzzes and offers **Add as new product** (the form opens with the code filled
in) or **Type item**. Below the camera: the bill's list with −/+ and the running count and total; **Done** returns to the
bill. Torch toggle. Reads EAN-13, EAN-8, UPC-A, UPC-E, Code128, Code39 and QR. Scanned items are bill lines exactly like
My products (name with the size, price, unit, productId, variantId), so stock, GST, discount and PDFs work unchanged.

**Labels and the counter scan card** (for items with no barcode). Product detail → **Print labels**: choose sizes and
copies, then an A4 sheet of 65 stickers (38.1 × 21.2 mm, 5 × 13) or a 50 × 25 mm thermal label per copy. Each label has
the store name, product, size, price, a Code128 barcode and the code. Products → barcode button → **Counter scan card**:
an A4 page of chosen products with price and barcode to scan from at the counter. Built with `src/lib/labels.js`
(jsbarcode's DOM-free encoder, bars drawn as SVG) and printed with expo-print.

Khata-only shops (usage `books`) can still add products and use all of this: product reads and writes are allowed there.

**Build and deploy order.** 1) Deploy the backend (by-code, catalog, code uniqueness). An older backend has no
by-code or catalog route: the app then finds nothing offline and every lookup reports "not found". 2) Ship a **new
native app build**: `expo-camera` and `expo-audio` are native modules (camera permission added in app.json, no
microphone), so an existing binary cannot get them through an over-the-air update. Google Play's Data safety form
should list the camera (used on the device only, nothing uploaded).

**Fixed while testing this.** (1) The book opens its own SQLite connection (`useNewConnection`). expo-sqlite shares
one connection per file name, so when the screens remounted right after sign-in, the session that was closing closed
the connection the new one had been handed: every book read and save then failed until the app restarted. This is the
likely cause of the one-off "Something went wrong" bill save and stuck sync seen in earlier QA. (2) A bill that takes
a size's stock now also updates the product's total (it is the sum of its sizes): `adjustStock` recomputes it for every
caller, so the bulk stock route is fixed too.

Checked on the Android emulator with a new debug build: item codes (suggestions, auto-add, +1, unknown code → new
product with the code filled in), the scanner screen (permission, camera, torch, −/+, Done back to the bill), saving a
scanned bill, codes in Products and product detail, and label printing to the print preview. Not checked: reading a
real barcode with the camera (the emulator camera shows a virtual room), a thermal label printer, and iOS.

**Counter-only shops and hidden products.** A shop without a website (usage `books`) sees no website settings on
products: no photos, no store preview, no "Visible in store" or "Feature on the home page", no WhatsApp Status
sharing, no Live/Hidden pill, Hide button or Orders count, and no "Hidden" filter. A save from such a shop sends no
`active`/`featured`, so turning the website on later shows products exactly as they were (`src/lib/productSettings.js`).
Online visibility never decides what the counter can sell: a product or size hidden from the store is still in My
products, item codes, the scanner, labels and the scan card, and its stock still comes off the shared count. The
storefront keeps hiding it. The bill book has a **Products & barcodes** link to the Products tab.

## Fertilizer shop: Tally gaps closed (7 December 2026)

Checked the fertilizer version against what TallyPrime offers a trader. Already in the app: GST bills with per-line
HSN and slab, CGST/SGST or IGST, batches with manufacture and expiry months (soonest expiry sold first, expired never
offered), licences on every bill, GSTR-1 tables and the 3B summary, profit and loss with stock at cost, receivables and
payables by age, crop-season due dates with interest, and PDF/Excel export. Added here:

- **Units a fertilizer shop sells in**: `bag`, `packet`, `bottle` and `qtl` (quintal) join `BOOK_UNITS`, with ½, 1, 2, 5,
  10 quick quantities. Supplier invoices read "bags", "pkt", "btl" and "quintal" as these units.
- **Low-stock alert**: the product's existing low-stock level (`lowStockThreshold`, default 5) against all its batches
  together. A card on the home screen and a **Running low** filter in Stock. Only products the book has stocked count;
  level 0 turns it off (`lowStockAlerts` in `src/lib/agri.js`).
- **Item-wise and company-wise sales**: a **Sales** tab in GST & accounts, by month or financial year: quantity and
  sales less returns without GST, cost at each item's latest purchase price, and the margin; grouped by item or by
  company. Items never bought have no cost and are left out of the margin; bills typed as an amount are counted apart.
  PDF and Excel like the other reports (`salesByItem`, `salesHtml`, `salesCsv`).
- **Company on a product**: an optional **Company / brand** field in the product form (the existing `brand`).

The catalog feed now also sends each product's `brand` and `lowStockThreshold`, and the phone's `catalog` table gets
`brand` and `lowStock` columns (added on open for existing books, filled at the next catalog refresh).

**Deploy order.** Deploy the backend first: an older backend refuses bills and products with the new units, and its
catalog feed has no company or low-stock level (the app then shows no low-stock card and "No company").

Not added, and why: e-invoice and e-way bills (only above ₹5 crore turnover or for goods moved over ₹50,000, rare for
a village shop), multiple godowns, cheque and bank reconciliation, and a separate bill of supply for composition
dealers. Credit limits per farmer would need a new khata field on the server.

### Price levels: dealer price

Like Tally's price levels, for the common case of a farmer rate and a sub-dealer rate:

- A product (without sizes) can have an optional **dealer price** (`dealerPrice`, no higher than the selling price;
  `null` clears it). It is never sent to the online store; the catalog feed carries it for the phone.
- A customer can be set to **Bill at: Dealer price** in their khata settings (`priceLevel: 'dealer'` on the party).
- On a new sale or sales return, choosing a dealer customer reprices every line picked from My products to its dealer
  price (and back when the customer changes). Each line added afterwards gets the dealer price too. A price typed by
  hand, a line billed by amount, typed items and products with sizes are left alone. Editing an old bill never
  reprices it. (`applyPriceLevel` and `readDealerPrices` in `src/lib/productCache.js`.)

## Pharmacy (usage 'pharmacy')

A medical shop's GST billing, on the same books as the fertilizer shop (`src/lib/agri.js`): batches with expiry
(soonest first, expired never offered), HSN and GST per line, GST returns, profit and loss, stock, item and company
sales, low stock, khata with interest. Paid like the fertilizer shop: the free trial, then a plan; no online store.
`usePlan()` gives `agri: true` and `pharmacy: true`; `agri && !pharmacy` is a fertilizer shop.

Different from a fertilizer shop:

- **Licences on every bill**: drug licence numbers (Form 20 and Form 21) and the registered pharmacist
  (`licences.drug20`, `drug21`, `pharmacist`), set in Account → Shop licences & GST.
- **Patient and doctor** on a sale or sales return (`entry.patient`, `entry.doctor`), printed as "Patient · Prescribed
  by". Required when the bill has a Schedule H1 medicine.
- **Schedule H / H1** per line (`item.schedule`), marked "(Sch. H1)" on the bill with a prescription-only note.
- **Strips and loose tablets**: units `strip`, `tab`, `tube`, `vial`. A line in strips or tablets names the tablets in
  a strip (`item.pack`); stock, cost and item sales count in tablets (`baseQty`), so a strip bought and 3 tablets sold
  come off one batch. Switching a line between strip and tablet converts the price (₹120 a strip of 10 → ₹12). The
  server counts a product's stock the same way.
- **H1 register** tab in GST & accounts: every H1 medicine sold, with date, bill no, patient, doctor, batch and
  quantity (returns as minus), by month or year, as PDF and Excel (`scheduleRegister`, `registerHtml`, `registerCsv`).
- No crop-season due dates in the khata; "Village" reads "Area".

Not yet: search by composition (salt) for substitutes, and a Schedule H register (only H1 is kept).

## Garage: bike and car job billing (8 December 2026)

A fourth way to use StoreFlick, beside the online store, khata only and the fertilizer shop: usage `garage`, chosen in
setup ("Bike & car garage") or from Account. Like khata only it has no online store and is **free and never locked**,
with the bill book's ads (banner and full-screen) like every free shop. It spends no trial: the email's one trial stays
for the day the shop starts an online store, and buying a plan on the website makes it an online store.

**Bills.** A bill, estimate or sales return can name the **vehicle**: number, model and km reading. The number is kept
as capitals and digits only (`AP39AB1234`, however it was typed) and shown as `AP 39 AB 1234`. Typing a number the
garage has billed before fills the model and customer, and shows the last visit and km. Each line is a **Part** (the
usual item: typed, picked from products or scanned, and stock comes off) or **Labour** (`labour: true`): work done, with
one-tap job names (General service, Water wash, Full bore charges…) that fill the garage's own last price for that job.
A bill with a vehicle can set the **next service** (in 1, 2, 3 or 6 months).

**Estimates** (entry kind `estimate`): the job priced before the work, with items, discount, GST, customer and vehicle,
numbered `EST-<day>-<phone code>-<n>`. No money, stock or dues move: the day book, khata, reports and the customer's
ledger link leave them out (`kind != 'estimate'` in `bookQueries.js`; `partyEffect` is 0 and the server moves no stock
for them). **Make bill** opens a new bill with the estimate's lines, customer and vehicle; saving it deletes the
estimate. **Share estimate** makes the PDF.

**The printed bill** (`src/lib/garagePrint.js`): the garage, "Bill to" and a vehicle card, then **Parts** and **Labour**
tables with their subtotals, discount, GST split, total in words, paid and balance due on a credit bill, the next
service date and the UPI QR. An estimate prints "ESTIMATE" with no payment.

**Garage screen** (`/garage`, from the Home tiles and Account): **Service due** (vehicles whose latest bill set a next
service, soonest first, overdue in red, with WhatsApp and Call buttons; the message is written, nothing is sent until the
owner taps Send), **Estimates**, and **Vehicles** (search by number, customer or model; tap for the vehicle's history and
"New bill for this vehicle"). Home shows a card when vehicles are overdue or due within 7 days, and the phone reminds the
owner at 9 am on a day a vehicle is due (`khata-garage-service`, removed on sign-out with the khata reminders). Search
finds a vehicle number however it is spaced.

**Storage.** Entries gain `vehicle` (JSON) and `nextService` columns, added on first open for existing books.

**Deploy order.** Deploy the backend first: an older backend refuses the `garage` usage, estimates, vehicles, labour
lines and next service dates, and those records stay unsynced on the phone until it is updated. Then ship the app
(JavaScript only: no new native module). The website needs no change.

Checked: `scripts/verify-garage.mjs` (plates, months, the service list, estimates moving no money, the printed bill),
the i18n catalogue (every new string in all nine languages, machine-drafted: have a native speaker review), routes and
the bill-book storage checks. Backend: `api/tests/routes/garage.spec.js`. Not yet run on a phone or emulator.

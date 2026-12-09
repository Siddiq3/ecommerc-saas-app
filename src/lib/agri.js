import { itemTotal, partyEffect } from '@storeflick/validation';
import { taxInside } from './book.js';

/**
 * A fertilizer, seed and pesticide shop's books (usage 'agri'), as plain functions over the bill book's entries, so
 * they work offline and are checked without a phone (scripts/verify-agri.mjs).
 *
 * Prices include GST, as on every bill in the book. Each line carries its own GST slab and HSN code, because one bill
 * mixes fertilizer (5%), pesticide (18%) and seed (0%); a line without one uses the bill's slab, else 0%.
 * Tax is split CGST + SGST for a sale in the shop's own state and IGST for a business customer in another state
 * (the first two digits of the GSTINs). Amounts are integer paise.
 */

/** Which way each kind of entry moves stock. */
export const STOCK_SIGN = { sale: -1, purchaseReturn: -1, purchase: 1, salesReturn: 1, openingStock: 1 };
const INWARD_COST = new Set(['purchase', 'openingStock']);

/** One product (or a typed name) across every bill. */
export const itemKey = (item) => (item.productId
  ? `p:${item.productId}:${item.variantId ?? ''}`
  : `n:${String(item.name ?? '').trim().toLowerCase()}`);
/** One batch of one product; lines with no batch share the product's '' batch. */
export const batchKey = (item) => `${itemKey(item)}#${String(item.batch ?? '').toUpperCase()}`;

const round3 = (n) => Math.round(n * 1000) / 1000;

/**
 * A pharmacy's strips and loose tablets share one stock, counted in tablets: a line names the tablets in its strip
 * (`pack`), and a line in strips counts `qty × pack` tablets. Every other line counts as it is.
 */
export const baseQty = (item) => (item.pack && item.unit === 'strip' ? round3(Number(item.qty) * item.pack) : Number(item.qty));
/** The unit stock is counted in: tablets for a medicine with a strip size, else the line's own unit. */
export const baseUnit = (item) => (item.pack ? 'tab' : item.unit);
/** A line's price for one stock unit: a strip's price shared over its tablets. */
const basePrice = (item) => (item.pack && item.unit === 'strip' ? item.price / item.pack : item.price);
const byDate = (a, b) => a.date.localeCompare(b.date) || String(a.entryId).localeCompare(String(b.entryId));
const live = (entries) => entries.filter((e) => e && !e.deleted);

/** The last day of an expiry month: a bag marked 2027-06 is good through 30 June 2027. */
export const expiryDay = (month) => {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** 'expired' once past its month, 'soon' within `soonDays` of the month's end, else null. */
export const expiryStatus = (expiry, today, soonDays = 30) => {
  if (!expiry) return null;
  const last = expiryDay(expiry);
  if (last < today) return 'expired';
  return daysBetween(today, last) <= soonDays ? 'soon' : null;
};

/** A line's GST slab: its own, else the bill's, else none. */
export const lineRate = (item, entry) => Number(item?.gstRate ?? entry?.gstRate ?? 0);

/**
 * Each line of an entry with its share of the bill discount, and the tax inside it. The discount is spread over the
 * lines by value, the last line taking the rounding, so the lines always add up to the bill. A bill typed as just an
 * amount is one line at the bill's slab.
 */
export const taxLines = (entry) => {
  if (!Array.isArray(entry.items) || !entry.items.length) {
    const rate = Number(entry.gstRate ?? 0);
    return [{ name: null, hsn: null, qty: 0, unit: null, rate, amount: entry.amount, ...taxInside(entry.amount, rate) }];
  }
  const gross = entry.items.map(itemTotal);
  const sum = gross.reduce((a, b) => a + b, 0);
  const discount = Number(entry.discount ?? 0);
  let given = 0;
  return entry.items.map((item, i) => {
    const last = i === entry.items.length - 1;
    const share = last ? discount - given : sum ? Math.round((discount * gross[i]) / sum) : 0;
    given += share;
    const amount = gross[i] - share;
    const rate = lineRate(item, entry);
    return { name: item.name, hsn: item.hsn ?? null, qty: Number(item.qty), unit: item.unit, rate, amount, ...taxInside(amount, rate) };
  });
};

/** CGST/SGST halves of a tax amount (SGST takes the odd paisa), or all IGST. */
export const splitTax = (tax, interState) => {
  if (interState) return { cgst: 0, sgst: 0, igst: tax };
  const cgst = Math.trunc(tax / 2);
  return { cgst, sgst: tax - cgst, igst: 0 };
};

/** Whether a sale to this party crosses a state line: both GSTINs known and their state codes differ. */
export const isInterState = (shopGstin, partyGstin) =>
  Boolean(shopGstin && partyGstin && String(shopGstin).slice(0, 2) !== String(partyGstin).slice(0, 2));

/** A month as printed on a bag, typed as MM/YYYY ('9/2028' too) → '2028-09'; '' → undefined; anything else → null. */
export const parseMonth = (text) => {
  const v = String(text ?? '').trim();
  if (!v) return undefined;
  const m = /^(\d{1,2})\s*[/-]\s*(\d{4})$/.exec(v);
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) return null;
  return `${m[2]}-${m[1].padStart(2, '0')}`;
};
/** '2028-09' → '09/2028', for the field it was typed in. */
export const monthText = (month) => (month ? `${month.slice(5, 7)}/${month.slice(0, 4)}` : '');

/** Kinds whose lines bring a batch in (its number and dates are typed) and those that take one out (it is picked). */
export const INWARD_KINDS = ['purchase', 'salesReturn', 'openingStock'];

/**
 * Before a fertilizer shop's entry is saved: a line with no HSN or slab takes the product's last ones, and a line
 * going out with no batch takes the batch that expires first. Lines the owner filled in are left as they are.
 */
export const fillAgriLines = (items, { kind, stock, today, last }) => items.map((item) => {
  const known = last(item);
  const next = { ...item };
  if (!next.hsn && known.hsn) next.hsn = known.hsn;
  if (next.gstRate === undefined && known.gstRate !== undefined) next.gstRate = known.gstRate;
  if (!INWARD_KINDS.includes(kind) && !next.batch) {
    const first = batchesFor(stock, item, today)[0];
    if (first) Object.assign(next, { batch: first.batch, ...(first.mfg ? { mfg: first.mfg } : {}), ...(first.expiry ? { expiry: first.expiry } : {}) });
  }
  return next;
});

/* ───────────── Stock by batch ───────────── */

/**
 * Stock by batch, from the whole book: what came in (purchases, returns from customers, opening stock), what went
 * out (bills, returns to suppliers), what is left and what it is worth at cost (the latest inward price, without
 * GST). Only entries dated on or before `upTo` count, when it is given. Batches are sorted soonest expiry first.
 */
export const batchStock = (entries, { upTo } = {}) => {
  const batches = new Map();
  const productCost = new Map();
  for (const e of live(entries).filter((x) => STOCK_SIGN[x.kind] && Array.isArray(x.items) && (!upTo || x.date <= upTo)).sort(byDate)) {
    for (const item of e.items) {
      const key = batchKey(item);
      const row = batches.get(key) ?? {
        key, product: itemKey(item), productId: item.productId ?? null, variantId: item.variantId ?? null,
        name: item.name, batch: item.batch ?? '', unit: baseUnit(item), qtyIn: 0, qtyOut: 0, unitCost: null,
      };
      if (item.pack) row.pack = item.pack;
      if (item.schedule) row.schedule = item.schedule;
      const qty = baseQty(item);
      if (STOCK_SIGN[e.kind] > 0) row.qtyIn = round3(row.qtyIn + qty);
      else row.qtyOut = round3(row.qtyOut + qty);
      if (STOCK_SIGN[e.kind] > 0) {
        // Dates, HSN and slab come from the bag as it came in.
        for (const f of ['mfg', 'expiry', 'hsn']) if (item[f]) row[f] = item[f];
        if (item.gstRate !== undefined) row.gstRate = item.gstRate;
      }
      if (INWARD_COST.has(e.kind)) {
        const cost = Math.round((basePrice(item) * 100) / (100 + lineRate(item, e)));
        row.unitCost = cost;
        productCost.set(row.product, cost);
      }
      batches.set(key, row);
    }
  }
  return [...batches.values()]
    .map((row) => {
      const qty = round3(row.qtyIn - row.qtyOut);
      const unitCost = row.unitCost ?? productCost.get(row.product) ?? 0;
      return { ...row, qty, unitCost, value: Math.round(Math.max(qty, 0) * unitCost) };
    })
    .sort((a, b) => (a.expiry ?? '9999-99').localeCompare(b.expiry ?? '9999-99') || a.name.localeCompare(b.name));
};

/** What all the stock on hand is worth at cost. */
export const stockValue = (entries, upTo) => batchStock(entries, { upTo }).reduce((acc, b) => acc + b.value, 0);

/**
 * The batches a bill line can come from, for one product: those with stock, soonest expiry first (sell what expires
 * first). Expired batches are left out: a shop may not sell expired pesticide or seed.
 */
export const batchesFor = (stock, item, today) => stock
  .filter((b) => b.product === itemKey(item) && b.batch && b.qty > 0 && expiryStatus(b.expiry, today) !== 'expired');

/** Batches that have expired or will within `soonDays`, with stock still on the shelf. */
export const expiryAlerts = (stock, today, soonDays = 30) => stock
  .filter((b) => b.qty > 0 && b.expiry)
  .map((b) => ({ ...b, status: expiryStatus(b.expiry, today, soonDays) }))
  .filter((b) => b.status);

/** The newest HSN, slab and batch dates a product came in with, to fill in its next line. */
export const lastDetailsFor = (entries, item) => {
  const key = itemKey(item);
  const lines = live(entries).filter((e) => Array.isArray(e.items)).sort(byDate).flatMap((e) => e.items.map((i) => ({ i, e })));
  const mine = lines.reverse().filter(({ i }) => itemKey(i) === key);
  const hit = mine.find(({ i }) => i.hsn || i.gstRate !== undefined);
  // A pharmacy's medicine keeps its strip size and schedule from line to line.
  const pack = mine.find(({ i }) => i.pack)?.i.pack;
  const schedule = mine.find(({ i }) => i.schedule)?.i.schedule;
  return {
    ...(hit ? { ...(hit.i.hsn ? { hsn: hit.i.hsn } : {}), gstRate: lineRate(hit.i, hit.e) } : {}),
    ...(pack ? { pack } : {}), ...(schedule ? { schedule } : {}),
  };
};

/* ───────────── GST returns ───────────── */

const SIDE = { sale: ['outward', 1], salesReturn: ['outward', -1], purchase: ['inward', 1], purchaseReturn: ['inward', -1] };
const emptyTotals = () => ({ taxable: 0, tax: 0, cgst: 0, sgst: 0, igst: 0, total: 0 });
const add = (into, line, sign, inter) => {
  const { cgst, sgst, igst } = splitTax(line.tax, inter);
  into.taxable += sign * line.taxable;
  into.tax += sign * line.tax;
  into.cgst += sign * cgst;
  into.sgst += sign * sgst;
  into.igst += sign * igst;
  into.total += sign * line.amount;
};

/**
 * The month's GST, the way GSTR-1 and GSTR-3B ask for it:
 *   outward.byRate  sales less sales returns, by slab (Table 7 B2C and the 3B outward line)
 *   b2b             each bill to a customer with a GSTIN, with its tax (Table 4; returns are credit notes, Table 9B)
 *   hsn             sales by HSN code and slab, with quantity (Table 12)
 *   inward          purchases less returns to suppliers: the input tax credit (3B Table 4)
 *   payable         output tax less input credit; `carryForward` when the credit is larger.
 * `parties` maps partyId to the party (for its GSTIN); `shopGstin` decides intra- or inter-state.
 */
export const gstReturn = (entries, { parties = new Map(), shopGstin = null } = {}) => {
  const outward = new Map();
  const inward = new Map();
  const hsn = new Map();
  const b2b = [];
  const totals = { outward: emptyTotals(), inward: emptyTotals() };
  for (const e of live(entries).sort(byDate)) {
    const [side, sign] = SIDE[e.kind] ?? [];
    if (!side) continue;
    const party = e.partyId ? parties.get(e.partyId) : null;
    const inter = side === 'outward' && isInterState(shopGstin, party?.gstin);
    const lines = taxLines(e);
    for (const line of lines) {
      const byRate = side === 'outward' ? outward : inward;
      const row = byRate.get(line.rate) ?? { rate: line.rate, ...emptyTotals() };
      add(row, line, sign, inter);
      byRate.set(line.rate, row);
      add(totals[side], line, sign, inter);
      if (side === 'outward') {
        const code = line.hsn ?? '';
        const key = `${code}#${line.rate}#${line.unit ?? ''}`;
        const h = hsn.get(key) ?? { hsn: code, rate: line.rate, unit: line.unit, qty: 0, ...emptyTotals() };
        h.qty = round3(h.qty + sign * line.qty);
        add(h, line, sign, inter);
        hsn.set(key, h);
      }
    }
    if (side === 'outward' && party?.gstin) {
      const bill = { ...emptyTotals(), date: e.date, billNo: e.billNo ?? null, kind: e.kind, gstin: party.gstin, name: party.name, interState: inter };
      for (const line of lines) add(bill, line, sign, inter);
      b2b.push(bill);
    }
  }
  const sortRate = (m) => [...m.values()].sort((a, b) => a.rate - b.rate);
  const net = totals.outward.tax - totals.inward.tax;
  return {
    outward: { byRate: sortRate(outward), ...totals.outward },
    inward: { byRate: sortRate(inward), ...totals.inward },
    b2b,
    hsn: [...hsn.values()].sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate),
    payable: Math.max(0, net),
    carryForward: Math.max(0, -net),
  };
};

/* ───────────── Profit and loss ───────────── */

/** Expense categories that are not a cost of the business: paying a dealer is paying for stock already in purchases,
 *  and a chit is savings. A payment to a supplier on the khata is the same: it settles a purchase. */
const NOT_EXPENSES = new Set(['dealer', 'chit']);

/**
 * Trading and profit & loss for `from`..`to`, without GST (it is the government's, not income or cost):
 *   sales − sales returns                              = net sales
 *   opening stock + purchases − returns − closing stock = cost of goods sold
 *   net sales − cost of goods sold                      = gross profit
 *   gross profit − expenses                             = net profit
 * Stock is valued at cost by batch (batchStock). Opening stock entered during the period counts as opening stock.
 */
export const profitAndLoss = (entries, from, to, { parties = new Map() } = {}) => {
  const all = live(entries);
  const inPeriod = all.filter((e) => e.date >= from && e.date <= to);
  const taxable = (kind) => inPeriod.filter((e) => e.kind === kind).reduce((acc, e) => acc + taxLines(e).reduce((a, l) => a + l.taxable, 0), 0);
  const sales = taxable('sale') - taxable('salesReturn');
  const purchases = taxable('purchase') - taxable('purchaseReturn');
  const before = all.filter((e) => e.date < from);
  const openingStock = stockValue(before) + taxable('openingStock');
  const closingStock = stockValue(all, to);
  const costOfGoods = openingStock + purchases - closingStock;
  const grossProfit = sales - costOfGoods;
  const byCategory = new Map();
  for (const e of inPeriod) {
    if (e.kind !== 'expense' || NOT_EXPENSES.has(e.category)) continue;
    if (e.partyId && parties.get(e.partyId)?.partyType === 'supplier') continue;
    const name = e.category === 'other' && e.label ? e.label : e.category;
    byCategory.set(name, (byCategory.get(name) ?? 0) + e.amount);
  }
  const expenses = [...byCategory.entries()].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
  const expenseTotal = expenses.reduce((a, x) => a + x.amount, 0);
  return { from, to, sales, purchases, openingStock, closingStock, costOfGoods, grossProfit, expenses, expenseTotal, netProfit: grossProfit - expenseTotal };
};

/* ───────────── Outstanding and interest ───────────── */

export const AGE_BUCKETS = [30, 60, 90];

/**
 * What a party owes, by age: their dues matched to payments oldest first, the unpaid rest in 0–30, 31–60, 61–90 and
 * over-90-day buckets by the day it was given. A party who has paid ahead shows a negative total and no buckets.
 */
export const ageing = (entries, today) => {
  const open = [];
  let credit = 0;
  for (const e of live(entries).sort(byDate)) {
    const effect = partyEffect(e);
    if (effect > 0) open.push({ date: e.date, left: e.amount });
    if (effect < 0) credit += e.amount;
    while (credit > 0 && open.length) {
      const take = Math.min(credit, open[0].left);
      open[0].left -= take;
      credit -= take;
      if (!open[0].left) open.shift();
    }
  }
  const buckets = [0, 0, 0, 0];
  for (const d of open) {
    const age = daysBetween(d.date, today);
    const i = AGE_BUCKETS.findIndex((limit) => age <= limit);
    buckets[i < 0 ? 3 : i] += d.left;
  }
  const total = buckets.reduce((a, b) => a + b, 0) - credit;
  return { total, buckets };
};

/** The note an interest charge is saved with; its date is where the next charge starts. */
export const interestNote = (to) => `Interest to ${to}`;
const INTEREST = /^Interest to (\d{4}-\d{2}-\d{2})$/;

/**
 * Simple interest on what a farmer owes, at `rate` % a month (30 days), day by day on the balance, from the later of
 * their due date (no interest before harvest) and the last interest charged, up to `today`. Interest already charged
 * is never charged on again. Returns { amount, from } with `amount` in paise, or 0 when nothing is due.
 */
export const interestDue = (entries, rate, today, { dueDate } = {}) => {
  const list = live(entries).sort(byDate);
  const charged = list.map((e) => INTEREST.exec(e.note ?? '')?.[1]).filter(Boolean).sort().at(-1);
  const principal = list.filter((e) => !(e.kind === 'due' && INTEREST.test(e.note ?? '')));
  if (!rate || !principal.length) return { amount: 0, from: null };
  const from = [principal[0].date, dueDate, charged].filter(Boolean).sort().at(-1);
  if (from >= today) return { amount: 0, from };
  let balance = 0;
  let i = 0;
  for (; i < principal.length && principal[i].date <= from; i += 1) balance += partyEffect(principal[i]) * principal[i].amount;
  let interest = 0;
  let day = from;
  for (; i <= principal.length; i += 1) {
    const next = i < principal.length ? principal[i].date : today;
    const until = next < today ? next : today;
    if (until > day) {
      interest += Math.max(balance, 0) * daysBetween(day, until) * (rate / 100 / 30);
      day = until;
    }
    if (i < principal.length && principal[i].date <= today) balance += partyEffect(principal[i]) * principal[i].amount;
  }
  return { amount: Math.round(interest), from };
};

/** The next Kharif (30 November) and Rabi (30 April) harvest days after `today`, for a farmer's due date. */
export const cropDueDates = (today) => {
  const year = Number(today.slice(0, 4));
  const next = (md) => (`${year}-${md}` > today ? `${year}-${md}` : `${year + 1}-${md}`);
  return [{ season: 'kharif', date: next('11-30') }, { season: 'rabi', date: next('04-30') }];
};

/* ───────────── Low stock ───────────── */

/** The catalogue row's key, the same as itemKey gives a bill line picked from it. */
const catalogKey = (row) => `p:${row.productId}:${row.variantId ?? ''}`;

/**
 * Products running low: all their batches together at or below the low-stock level set on the product (the catalogue
 * copy's `lowStock`; 0 or none turns the alert off). Only products the book has stocked count: one never bought is
 * not running out. Emptiest first, as a share of its level.
 */
export const lowStockAlerts = (stock, catalog = []) => {
  const levels = new Map(catalog.filter((r) => r.stockTracked !== 0 && Number(r.lowStock) > 0).map((r) => [catalogKey(r), Number(r.lowStock)]));
  const byProduct = new Map();
  for (const b of stock) {
    const level = levels.get(b.product);
    if (!level) continue;
    const row = byProduct.get(b.product) ?? { product: b.product, name: b.name, unit: b.unit, qty: 0, level };
    row.qty = round3(row.qty + b.qty);
    byProduct.set(b.product, row);
  }
  return [...byProduct.values()].filter((r) => r.qty <= r.level).sort((a, b) => a.qty / a.level - b.qty / b.level || a.name.localeCompare(b.name));
};

/* ───────────── Sales by item and company ───────────── */

/**
 * What sold in `from`..`to`, item by item, without GST: quantity and sales (less customers' returns, after each
 * bill's discount), what it cost at the item's latest purchase price up to `to`, and the margin. An item never bought
 * or opened as stock has no cost (`cost` null) and is left out of the margin total. Bills typed as just an amount
 * cannot be split by item: their sales are `unlisted`.
 *
 * `catalog` (the phone's product copy) gives each product's company, for `byBrand`; typed items have none.
 */
export const salesByItem = (entries, from, to, { catalog = [] } = {}) => {
  const all = live(entries);
  const brands = new Map(catalog.map((r) => [catalogKey(r), r.brand || null]));
  const costs = new Map();
  for (const e of all.filter((x) => INWARD_COST.has(x.kind) && Array.isArray(x.items) && x.date <= to).sort(byDate)) {
    for (const item of e.items) costs.set(itemKey(item), Math.round((basePrice(item) * 100) / (100 + lineRate(item, e))));
  }
  const rows = new Map();
  let unlisted = 0;
  for (const e of all.filter((x) => (x.kind === 'sale' || x.kind === 'salesReturn') && x.date >= from && x.date <= to).sort(byDate)) {
    const sign = e.kind === 'sale' ? 1 : -1;
    if (!Array.isArray(e.items) || !e.items.length) {
      unlisted += sign * taxLines(e)[0].taxable;
      continue;
    }
    taxLines(e).forEach((line, i) => {
      const item = e.items[i];
      const key = itemKey(item);
      const row = rows.get(key) ?? { key, name: item.name, unit: baseUnit(item), brand: brands.get(key) ?? null, qty: 0, sales: 0 };
      row.qty = round3(row.qty + sign * baseQty(item));
      row.sales += sign * line.taxable;
      rows.set(key, row);
    });
  }
  const items = [...rows.values()].map((r) => {
    const unitCost = costs.get(r.key);
    const cost = unitCost === undefined ? null : Math.round(r.qty * unitCost);
    return { ...r, cost, profit: cost === null ? null : r.sales - cost };
  }).sort((a, b) => b.sales - a.sales || a.name.localeCompare(b.name));

  const brandRows = new Map();
  for (const r of items) {
    const b = brandRows.get(r.brand) ?? { brand: r.brand, items: 0, sales: 0, cost: 0, profit: 0 };
    b.items += 1;
    b.sales += r.sales;
    if (r.cost !== null) { b.cost += r.cost; b.profit += r.profit; }
    brandRows.set(r.brand, b);
  }
  const costed = items.filter((r) => r.cost !== null);
  return {
    from, to, items, unlisted,
    // Companies by sales; items with no company last.
    byBrand: [...brandRows.values()].sort((a, b) => (a.brand === null) - (b.brand === null) || b.sales - a.sales),
    sales: items.reduce((a, r) => a + r.sales, 0),
    cost: costed.reduce((a, r) => a + r.cost, 0),
    profit: costed.reduce((a, r) => a + r.profit, 0),
    noCost: items.length - costed.length,
  };
};

/* ───────────── Pharmacy: Schedule H1 register ───────────── */

/**
 * The Schedule H1 register a pharmacy keeps (Drugs and Cosmetics Rules): every H1 medicine sold in `from`..`to`,
 * oldest first, with the patient, the prescribing doctor, the batch and the quantity. `schedules` widens it to
 * Schedule H too. A customer's return is listed with a negative quantity.
 */
export const scheduleRegister = (entries, from, to, { schedules = ['H1'] } = {}) => live(entries)
  .filter((e) => (e.kind === 'sale' || e.kind === 'salesReturn') && Array.isArray(e.items) && e.date >= from && e.date <= to)
  .sort(byDate)
  .flatMap((e) => e.items
    .filter((i) => schedules.includes(i.schedule))
    .map((i) => ({
      entryId: e.entryId, date: e.date, billNo: e.billNo ?? null, patient: e.patient ?? null, doctor: e.doctor ?? null,
      name: i.name, schedule: i.schedule, batch: i.batch ?? null, expiry: i.expiry ?? null,
      qty: e.kind === 'salesReturn' ? -Number(i.qty) : Number(i.qty), unit: i.unit,
    })));

/* ───────────── Export ───────────── */

/**
 * A CSV table that Excel and Google Sheets open. Text that starts like a formula (= + - @, tab, return) gets a
 * leading apostrophe, so an item name like "=HYPERLINK(...)" can never run as a formula on the accountant's computer.
 */
export const csvCell = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
export const toCsv = (rows) => rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
/** Paise as rupees with two decimals, a number for the spreadsheet. */
export const rupees = (paise) => Math.round(paise) / 100;

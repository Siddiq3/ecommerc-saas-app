/**
 * A fertilizer shop's books (src/lib/agri.js): batch stock and expiry, GST returns with per-line slabs and HSN,
 * profit and loss at cost, ageing, crop-season interest and a CSV that cannot carry a formula.
 */
import assert from 'node:assert/strict';
import { bookEntrySchema } from '@storeflick/validation';
import {
  ageing, batchStock, batchesFor, cropDueDates, csvCell, expiryAlerts, expiryStatus, gstReturn, interestDue, interestNote,
  baseQty, fillAgriLines, isInterState, lastDetailsFor, lowStockAlerts, monthText, parseMonth, profitAndLoss, salesByItem, scheduleRegister, splitTax, stockValue,
  taxLines, toCsv,
} from '../src/lib/agri.js';

let n = 0;
const id = () => `01JB${String((n += 1)).padStart(22, '0')}`;
const at = '2026-12-01T00:00:00.000Z';
const entry = (e) => {
  const parsed = bookEntrySchema.safeParse({ entryId: id(), updatedAt: at, ...e });
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
  return parsed.data;
};
const line = (o) => ({ unit: 'pcs', ...o });
const sum = (items) => items.reduce((a, i) => a + Math.round(i.qty * i.price), 0);

/* Expiry: good through the month's last day. */
assert.equal(expiryStatus('2026-12', '2026-12-31'), 'soon');
assert.equal(expiryStatus('2026-11', '2026-12-01'), 'expired');
assert.equal(expiryStatus('2027-06', '2026-12-01'), null);
assert.equal(expiryStatus('2027-01', '2026-12-20'), null, 'Jan 31 is 42 days away: not yet');
assert.equal(expiryStatus('2027-01', '2027-01-02'), 'soon');
assert.equal(expiryStatus(undefined, '2026-12-01'), null);

/* Stock by batch: opening stock and purchases in, bills out, valued at cost without GST. */
const dapA = line({ name: 'DAP 50 kg', productId: id(), qty: 10, price: 105_000, hsn: '3105', gstRate: 5, batch: 'A1', expiry: '2027-08' });
const dapB = { ...dapA, batch: 'B2', expiry: '2027-02', qty: 5, price: 126_000 };
const mono = line({ name: 'Monocrotophos 1 l', qty: 4, price: 59_000, hsn: '38089199', gstRate: 18, batch: 'M9', mfg: '2025-01', expiry: '2026-11' });
const book = [
  entry({ kind: 'openingStock', date: '2026-11-01', amount: sum([dapA, mono]), items: [dapA, mono] }),
  entry({ kind: 'purchase', mode: 'credit', partyId: id(), date: '2026-11-10', amount: sum([dapB]), items: [dapB], billNo: 'SUP-77' }),
  entry({ kind: 'sale', mode: 'cash', date: '2026-11-15', amount: 3 * 140_000, items: [{ ...dapB, qty: 3, price: 140_000 }] }),
];
const stock = batchStock(book);
const b2 = stock.find((b) => b.batch === 'B2');
assert.deepEqual([b2.qtyIn, b2.qtyOut, b2.qty], [5, 3, 2]);
assert.equal(b2.unitCost, 120_000, '₹1,260 with 5% GST is ₹1,200 at cost');
assert.equal(b2.value, 240_000);
assert.equal(stock[0].batch, 'M9', 'soonest expiry first');
assert.equal(stockValue(book), 10 * 100_000 + 240_000 + 4 * 50_000);
assert.equal(stockValue(book, '2026-11-05'), 10 * 100_000 + 4 * 50_000, 'only what was in by that day');

const picks = batchesFor(stock, dapA, '2026-12-01');
assert.deepEqual(picks.map((b) => b.batch), ['B2', 'A1'], 'sell what expires first');
assert.deepEqual(batchesFor(stock, mono, '2026-12-01'), [], 'expired pesticide is never offered');
const alerts = expiryAlerts(stock, '2026-12-01', 90);
assert.deepEqual(alerts.map((a) => [a.batch, a.status]), [['M9', 'expired'], ['B2', 'soon']]);
assert.deepEqual(lastDetailsFor(book, { name: 'DAP 50 kg', productId: dapA.productId }), { hsn: '3105', gstRate: 5 });

/* Tax lines: per-line slabs, the discount spread by value, the lines adding up to the bill. */
const seed = line({ name: 'Paddy seed', qty: 1, price: 50_000, hsn: '1006', gstRate: 0, batch: 'S1' });
const mixed = entry({ kind: 'sale', mode: 'cash', date: '2026-11-20', amount: sum([{ ...dapA, qty: 1 }, seed]) - 1_000, discount: 1_000, items: [{ ...dapA, qty: 1, price: 105_000 }, seed] });
const lines = taxLines(mixed);
assert.equal(lines.reduce((a, l) => a + l.amount, 0), mixed.amount);
assert.deepEqual(lines.map((l) => [l.rate, l.amount]), [[5, 104_323], [0, 49_677]]);
assert.equal(lines[1].tax, 0);
assert.deepEqual(splitTax(101, false), { cgst: 50, sgst: 51, igst: 0 });
assert.deepEqual(splitTax(101, true), { cgst: 0, sgst: 0, igst: 101 });
assert.equal(isInterState('36ABCDE1234F1Z5', '29ABCDE1234F1Z5'), true);
assert.equal(isInterState('36ABCDE1234F1Z5', null), false);
assert.equal(taxLines({ kind: 'sale', amount: 10_500, gstRate: 5 })[0].tax, 500, 'a bill typed as an amount');

/* GST return: outward less returns, B2B by GSTIN, HSN with quantity, input credit, net payable. */
const dealer = { partyId: id(), name: 'Sai Agro', gstin: '29ABCDE1234F1Z5' };
const local = { partyId: id(), name: 'Ramulu', gstin: '36PQRSX1234F1Z5' };
const parties = new Map([[dealer.partyId, dealer], [local.partyId, local]]);
const month = [
  entry({ kind: 'sale', mode: 'credit', partyId: dealer.partyId, date: '2026-11-02', amount: 105_000, items: [{ ...dapA, qty: 1 }], billNo: 'X-1' }),
  entry({ kind: 'sale', mode: 'cash', partyId: local.partyId, date: '2026-11-03', amount: 2 * 105_000, items: [{ ...dapA, qty: 2 }], billNo: 'X-2' }),
  entry({ kind: 'sale', mode: 'cash', date: '2026-11-04', amount: 59_000, items: [{ ...mono, qty: 1 }] }),
  entry({ kind: 'salesReturn', mode: 'cash', date: '2026-11-05', amount: 59_000, items: [{ ...mono, qty: 1 }] }),
  entry({ kind: 'purchase', mode: 'cash', date: '2026-11-06', amount: 210_000, items: [{ ...dapA, qty: 2 }] }),
  entry({ kind: 'expense', mode: 'cash', category: 'rent', date: '2026-11-07', amount: 500_000 }),
];
const g = gstReturn(month, { parties, shopGstin: '36ABCDE1234F1Z5' });
assert.equal(g.outward.tax, 3 * 5_000, 'the pesticide sale and its return cancel');
assert.equal(g.outward.igst, 5_000, 'Karnataka dealer: IGST');
assert.equal(g.outward.cgst + g.outward.sgst, 10_000);
assert.deepEqual(g.outward.byRate.map((r) => [r.rate, r.tax]), [[5, 15_000], [18, 0]]);
assert.deepEqual(g.b2b.map((b) => [b.gstin, b.taxable, b.interState]), [['29ABCDE1234F1Z5', 100_000, true], ['36PQRSX1234F1Z5', 200_000, false]]);
assert.deepEqual(g.hsn.map((h) => [h.hsn, h.qty, h.taxable]), [['3105', 3, 300_000], ['38089199', 0, 0]]);
assert.equal(g.inward.tax, 10_000);
assert.equal(g.payable, 5_000);
assert.equal(g.carryForward, 0);
assert.equal(gstReturn(month.slice(4)).carryForward, 10_000, 'more credit than tax carries forward');

/* Profit and loss at cost: GST out, dealer payments and chits are not expenses. */
const pl = profitAndLoss([
  entry({ kind: 'openingStock', date: '2026-10-01', amount: 10 * 105_000, items: [{ ...dapA }] }),
  entry({ kind: 'purchase', mode: 'cash', date: '2026-11-01', amount: 5 * 105_000, items: [{ ...dapA, qty: 5 }] }),
  entry({ kind: 'sale', mode: 'cash', date: '2026-11-10', amount: 8 * 126_000, items: [{ ...dapA, qty: 8, price: 126_000 }] }),
  entry({ kind: 'expense', mode: 'cash', category: 'rent', date: '2026-11-12', amount: 300_000 }),
  entry({ kind: 'expense', mode: 'cash', category: 'dealer', date: '2026-11-12', amount: 900_000 }),
  entry({ kind: 'expense', mode: 'cash', category: 'chit', date: '2026-11-13', amount: 200_000 }),
], '2026-11-01', '2026-11-30');
assert.equal(pl.openingStock, 1_000_000);
assert.equal(pl.purchases, 500_000);
assert.equal(pl.closingStock, 7 * 100_000);
assert.equal(pl.sales, 8 * 120_000);
assert.equal(pl.costOfGoods, 800_000);
assert.equal(pl.grossProfit, 160_000);
assert.deepEqual(pl.expenses, [{ name: 'rent', amount: 300_000 }]);
assert.equal(pl.netProfit, -140_000);

/* Ageing: payments clear the oldest dues first. */
const farmer = id();
const dues = [
  entry({ kind: 'sale', mode: 'credit', partyId: farmer, date: '2026-07-01', amount: 100_000 }),
  entry({ kind: 'sale', mode: 'credit', partyId: farmer, date: '2026-10-15', amount: 50_000 }),
  entry({ kind: 'collection', mode: 'cash', partyId: farmer, date: '2026-11-01', amount: 60_000 }),
];
assert.deepEqual(ageing(dues, '2026-12-01'), { total: 90_000, buckets: [0, 50_000, 0, 40_000] });
assert.deepEqual(ageing([...dues, entry({ kind: 'collection', mode: 'cash', partyId: farmer, date: '2026-11-20', amount: 100_000 })], '2026-12-01'),
  { total: -10_000, buckets: [0, 0, 0, 0] }, 'paid ahead');

/* Interest: simple, only after the due date, never on interest already charged. */
const loan = [entry({ kind: 'sale', mode: 'credit', partyId: farmer, date: '2026-01-01', amount: 1_000_000 })];
assert.deepEqual(interestDue(loan, 2, '2026-01-31'), { amount: 20_000, from: '2026-01-01' }, '2% of ₹10,000 for 30 days');
assert.equal(interestDue(loan, 2, '2026-01-31', { dueDate: '2026-02-15' }).amount, 0, 'before harvest: nothing');
assert.equal(interestDue(loan, 2, '2026-03-17', { dueDate: '2026-02-15' }).amount, 20_000, '30 days after the due date');
const paidHalf = [...loan, entry({ kind: 'collection', mode: 'cash', partyId: farmer, date: '2026-01-16', amount: 500_000 })];
assert.equal(interestDue(paidHalf, 2, '2026-01-31').amount, 15_000, '15 days on ₹10,000 and 15 on ₹5,000');
const charged = [...loan, entry({ kind: 'due', partyId: farmer, date: '2026-01-31', amount: 20_000, note: interestNote('2026-01-31') })];
assert.equal(interestDue(charged, 2, '2026-01-31').amount, 0, 'already charged to today');
assert.equal(interestDue(charged, 2, '2026-03-02').amount, 20_000, 'next month: on the ₹10,000, not on the interest');
assert.equal(interestDue(loan, 0, '2026-03-02').amount, 0);

/* Crop due dates. */
assert.deepEqual(cropDueDates('2026-12-02'), [{ season: 'kharif', date: '2027-11-30' }, { season: 'rabi', date: '2027-04-30' }]);
assert.deepEqual(cropDueDates('2026-06-01').map((d) => d.date), ['2026-11-30', '2027-04-30']);

/* CSV: quoted where needed, and a cell can never start a formula. */
assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
assert.equal(csvCell('-2+3'), "'-2+3");
assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
assert.equal(csvCell(-12.5), '-12.5', 'numbers stay numbers');
assert.equal(toCsv([['Item', 'Qty'], ['Urea, 45 kg', 2]]), 'Item,Qty\r\n"Urea, 45 kg",2');

/* Months as typed, and filling in a fertilizer shop's lines. */
assert.equal(parseMonth('09/2028'), '2028-09');
assert.equal(parseMonth('9/2028'), '2028-09');
assert.equal(parseMonth(''), undefined);
assert.equal(parseMonth('13/2028'), null);
assert.equal(parseMonth('2028'), null);
assert.equal(monthText('2028-09'), '09/2028');
const filled = fillAgriLines([{ name: 'DAP 50 kg', productId: dapA.productId, qty: 1, unit: 'pcs', price: 140_000 }], {
  kind: 'sale', stock, today: '2026-12-01', last: (i) => lastDetailsFor(book, i),
});
assert.deepEqual([filled[0].hsn, filled[0].gstRate, filled[0].batch, filled[0].expiry], ['3105', 5, 'B2', '2027-02'], 'FEFO batch, last HSN');
const typed = fillAgriLines([{ ...dapA, batch: 'A1', gstRate: 0 }], { kind: 'sale', stock, today: '2026-12-01', last: () => ({ gstRate: 5 }) });
assert.deepEqual([typed[0].batch, typed[0].gstRate], ['A1', 0], 'what the owner chose stays');
assert.equal(fillAgriLines([{ name: 'New', qty: 1, unit: 'pcs', price: 1 }], { kind: 'purchase', stock, today: '2026-12-01', last: () => ({}) })[0].batch, undefined,
  'a purchase brings its own batch in');

/* Low stock: a product's batches together, against the level set on the product. */
const catalog = [{ productId: dapA.productId, variantId: '', name: 'DAP 50 kg', unit: 'bag', stockTracked: 1, brand: 'IFFCO', lowStock: 15 }];
assert.deepEqual(lowStockAlerts(stock, catalog).map((a) => [a.name, a.qty, a.level]), [['DAP 50 kg', 12, 15]], '10 + 5 − 3 = 12 bags, alert at 15');
assert.deepEqual(lowStockAlerts(stock, [{ ...catalog[0], lowStock: 10 }]), [], 'above its level');
assert.deepEqual(lowStockAlerts(stock, [{ ...catalog[0], lowStock: 0 }]), [], 'level 0 turns it off');
assert.deepEqual(lowStockAlerts(stock, [{ ...catalog[0], stockTracked: 0 }]), [], 'stock not tracked');
assert.deepEqual(lowStockAlerts(stock, []), [], 'typed items and unknown products have no level');

/* Sales by item and company: less returns, without GST, margin over the latest purchase price. */
const neem = line({ name: 'Neem oil', qty: 2, unit: 'bottle', price: 25_000, gstRate: 18 });
const returned = entry({ kind: 'salesReturn', mode: 'cash', date: '2026-11-20', amount: 140_000, items: [{ ...dapB, qty: 1, price: 140_000 }] });
const neemSale = entry({ kind: 'sale', mode: 'cash', date: '2026-11-21', amount: 50_000, items: [neem] });
const loose = entry({ kind: 'sale', mode: 'cash', date: '2026-11-22', amount: 10_000 });
const late = entry({ kind: 'sale', mode: 'cash', date: '2026-12-02', amount: 140_000, items: [{ ...dapB, qty: 1, price: 140_000 }] });
const sales = salesByItem([...book, returned, neemSale, loose, late], '2026-11-01', '2026-11-30', { catalog });
const dap = sales.items.find((r) => r.name === 'DAP 50 kg');
const taxable = (e) => taxLines(e)[0].taxable;
assert.equal(dap.qty, 2, '3 sold, 1 brought back; December not counted');
assert.equal(dap.sales, taxable(book[2]) - taxable(returned));
assert.equal(dap.cost, 2 * 120_000, 'latest purchase ₹1,260 incl. 5% = ₹1,200 a bag');
assert.equal(dap.profit, dap.sales - dap.cost);
assert.equal(dap.brand, 'IFFCO');
const neemRow = sales.items.find((r) => r.name === 'Neem oil');
assert.deepEqual([neemRow.cost, neemRow.profit, neemRow.brand], [null, null, null], 'never bought: no cost, no company');
assert.equal(sales.noCost, 1);
assert.equal(sales.unlisted, 10_000, 'a bill typed as an amount is counted apart');
assert.equal(sales.sales, dap.sales + neemRow.sales);
assert.equal(sales.profit, dap.profit, 'the margin leaves out items with no cost');
assert.deepEqual(sales.byBrand.map((b) => [b.brand, b.items]), [['IFFCO', 1], [null, 1]], 'companies first, no company last');
assert.equal(salesByItem([], '2026-11-01', '2026-11-30').items.length, 0);

/* Pharmacy: strips bought, loose tablets sold, one stock in tablets; the Schedule H1 register. */
const azi = { name: 'Azithral 500', productId: id(), pack: 5, hsn: '3004', gstRate: 5, batch: 'AZ1', expiry: '2028-03', schedule: 'H1' };
const ph = [
  entry({ kind: 'purchase', mode: 'credit', partyId: id(), date: '2026-12-01', amount: 10 * 10_500, items: [{ ...azi, qty: 10, unit: 'strip', price: 10_500 }] }),
  entry({ kind: 'sale', mode: 'cash', date: '2026-12-05', amount: 2 * 11_950 + 3 * 2_390, patient: 'Lakshmi', doctor: 'Dr. Rao', billNo: '12',
    items: [{ ...azi, qty: 2, unit: 'strip', price: 11_950 }, { ...azi, qty: 3, unit: 'tab', price: 2_390 }] }),
  entry({ kind: 'salesReturn', mode: 'cash', date: '2026-12-06', amount: 2_390, patient: 'Lakshmi', doctor: 'Dr. Rao', items: [{ ...azi, qty: 1, unit: 'tab', price: 2_390 }] }),
];
assert.equal(baseQty({ qty: 2, unit: 'strip', pack: 5 }), 10);
assert.equal(baseQty({ qty: 3, unit: 'tab', pack: 5 }), 3);
assert.equal(baseQty({ qty: 2, unit: 'bag' }), 2, 'no strip size: as it is');
const azStock = batchStock(ph);
assert.equal(azStock.length, 1, 'strips and tablets are one batch');
assert.deepEqual([azStock[0].qty, azStock[0].unit], [50 - 10 - 3 + 1, 'tab'], '10 strips of 5 in, 2 strips and 3 tablets out, 1 back');
assert.equal(azStock[0].unitCost, 2_000, '₹105 a strip incl. 5% is ₹100, ₹20 a tablet');
assert.equal(azStock[0].value, 38 * 2_000);
const azSales = salesByItem(ph, '2026-12-01', '2026-12-31').items[0];
assert.deepEqual([azSales.qty, azSales.unit, azSales.cost], [12, 'tab', 12 * 2_000], 'sales in tablets, less the return');
assert.deepEqual(lastDetailsFor(ph, azi).pack, 5, 'the strip size comes back for the next line');
assert.equal(lastDetailsFor(ph, azi).schedule, 'H1');
const register = scheduleRegister(ph, '2026-12-01', '2026-12-31');
assert.deepEqual(register.map((r) => [r.date, r.patient, r.doctor, r.qty, r.unit]), [
  ['2026-12-05', 'Lakshmi', 'Dr. Rao', 2, 'strip'], ['2026-12-05', 'Lakshmi', 'Dr. Rao', 3, 'tab'], ['2026-12-06', 'Lakshmi', 'Dr. Rao', -1, 'tab'],
], 'H1 sales with patient and doctor; a return goes in as minus');
assert.equal(scheduleRegister(ph, '2026-12-06', '2026-12-31').length, 1, 'by date');
assert.equal(scheduleRegister(ph.map((e) => ({ ...e, items: e.items.map((i) => ({ ...i, schedule: 'H' })) })), '2026-12-01', '2026-12-31').length, 0, 'H is not H1');
for (const e of ph) assert.ok(bookEntrySchema.safeParse(e).success, `pharmacy ${e.kind} is valid`);
assert.ok(!bookEntrySchema.safeParse({ ...ph[0], patient: 'X' }).success, 'a purchase has no patient');
assert.ok(!bookEntrySchema.safeParse({ ...ph[1], items: [{ ...ph[1].items[0], unit: 'bottle' }, ph[1].items[1]] }).success, 'strip size only on strip or tablet');

console.log('verify-agri: ok');

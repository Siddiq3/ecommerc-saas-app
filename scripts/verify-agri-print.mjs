/**
 * A fertilizer shop's printed bill and reports (src/lib/agriPrint.js): licences and batch details on the bill, tax by
 * slab split CGST/SGST or IGST, every book value escaped in HTML, and CSV cells that cannot run as formulas.
 */
import assert from 'node:assert/strict';
import {
  agriBillHtml, gstReportCsv, gstReportHtml, licenceLines, outstandingCsv, profitHtml, registerCsv, registerHtml, salesCsv, salesHtml, stockCsv, stockHtml,
} from '../src/lib/agriPrint.js';
import { batchStock, gstReturn, profitAndLoss, salesByItem, scheduleRegister } from '../src/lib/agri.js';

const store = {
  name: 'Sri Rama Fertilizers', gstin: '36ABCDE1234F1Z5', contact: { phone: '9876543210', city: 'Siddipet' },
  licences: { fertilizer: 'FL/SDP/2026/12', pesticide: 'PL-88', seed: '' },
};
const evil = '<img src=x onerror=alert(1)>';
const entry = {
  entryId: '01JB0000000000000000000001', kind: 'sale', mode: 'credit', date: '2026-12-01', billNo: '011226-K7Q-1', amount: 105_000 + 59_000,
  items: [
    { name: 'DAP 50 kg', qty: 1, unit: 'pcs', price: 105_000, hsn: '3105', gstRate: 5, batch: 'A1', mfg: '2026-10', expiry: '2028-09' },
    { name: evil, qty: 1, unit: 'l', price: 59_000, hsn: '3808', gstRate: 18, batch: 'M9', expiry: '2027-03' },
  ],
};
const farmer = { name: 'Ramulu', village: `Kondapur ${evil}`, mobile: '9123456780' };

let html = agriBillHtml({ store, entry, party: farmer });
assert.deepEqual(licenceLines(store), ['Fertilizer licence: FL/SDP/2026/12', 'Pesticide licence: PL-88']);
for (const text of ['TAX INVOICE', 'FL/SDP/2026/12', 'PL-88', 'GSTIN: 36ABCDE1234F1Z5', '3105', 'A1', 'Sep 2028', 'Village: Kondapur',
  'CGST 2.5% on ₹1,000.00', 'SGST 9% on ₹500.00', '₹1,640.00']) assert.ok(html.includes(text), text);
assert.ok(!html.includes('Seed licence'), 'a blank licence is left out');
assert.ok(!html.includes('<img'), 'book values are escaped');
assert.ok(html.includes('&lt;img'));

html = agriBillHtml({ store, entry, party: { name: 'Sai Agro', gstin: '29ABCDE1234F1Z5' } });
assert.ok(html.includes('IGST 5% on ₹1,000.00') && !html.includes('CGST'), 'another state: IGST');
html = agriBillHtml({ store: { ...store, gstin: '' }, entry });
assert.ok(!html.includes('TAX INVOICE') && !html.includes('CGST') && html.includes('Batch'), 'no GSTIN: a plain bill, batches still shown');

const report = gstReturn([entry], { parties: new Map(), shopGstin: store.gstin });
assert.ok(gstReportHtml({ store, from: '2026-12-01', to: '2026-12-31', report }).includes('&lt;img') === false, 'GST report shows no item names');
const csv = gstReportCsv({ from: '2026-12-01', to: '2026-12-31', report });
assert.ok(csv.includes('3105,5,pcs,1,1000'), csv);

const stock = batchStock([{ ...entry, kind: 'openingStock', mode: undefined, items: entry.items.map((i) => ({ ...i, name: `=cmd|' /C calc'!A0 ${i.name}` })) }]);
assert.ok(stockCsv({ stock, today: '2026-12-01' }).includes("\r\n'=cmd|"), 'a formula-looking name is neutralised');
assert.ok(stockHtml({ store, stock, today: '2026-12-01' }).includes('Stock value at cost'));
assert.ok(!stockHtml({ store, stock, today: '2026-12-01' }).includes('<img'));
assert.ok(profitHtml({ store, pl: profitAndLoss([entry], '2026-12-01', '2026-12-31') }).includes('Net'));
assert.equal(outstandingCsv({ rows: [{ name: '@Ramu', buckets: [100, 0, 0, 0], total: 100 }], today: '2026-12-01' }).split('\r\n')[2], "'@Ramu,,,1,0,0,0,1");

const sold = salesByItem([{ ...entry, items: entry.items.map((i) => ({ ...i, name: `<b>${i.name}` })) }], '2026-12-01', '2026-12-31');
assert.ok(salesHtml({ store, sales: sold }).includes('ITEM-WISE SALES'));
assert.ok(salesHtml({ store, sales: sold }).includes('&lt;b&gt;') && !salesHtml({ store, sales: sold }).includes(`<b>${entry.items[0].name}`),
  'item names are escaped');
assert.ok(salesCsv({ sales: sold }).startsWith('Item-wise sales,2026-12-01,2026-12-31'));

// A pharmacy's bill: drug licences and pharmacist, patient and doctor, schedule and strip size; the H1 register.
const chemist = { ...store, licences: { drug20: 'TS/20/118', drug21: 'TS/21/118', pharmacist: 'K. Srinivas' } };
assert.deepEqual(licenceLines(chemist), ['D.L. No. (20): TS/20/118', 'D.L. No. (21): TS/21/118', 'Pharmacist: K. Srinivas']);
const rx = { ...entry, patient: 'Lakshmi <b>', doctor: 'Dr. Rao', items: entry.items.map((i) => ({ ...i, unit: 'tab', pack: 10, schedule: 'H1' })) };
const rxHtml = agriBillHtml({ store: chemist, entry: rx, party: null });
for (const text of ['D.L. No. (20): TS/20/118', 'Patient: <b>Lakshmi &lt;b&gt;</b>', 'Prescribed by: <b>Dr. Rao</b>', '(Sch. H1)', 'of 10', 'on prescription only']) {
  assert.ok(rxHtml.includes(text), text);
}
assert.ok(!agriBillHtml({ store, entry, party: null }).includes('prescription'), 'no prescription note without scheduled medicines');
const h1 = scheduleRegister([rx], '2026-12-01', '2026-12-31');
assert.equal(h1.length, entry.items.length);
assert.ok(registerHtml({ store: chemist, rows: h1, from: '2026-12-01', to: '2026-12-31' }).includes('SCHEDULE H1 REGISTER'));
assert.ok(registerHtml({ store: chemist, rows: [], from: '2026-12-01', to: '2026-12-31' }).includes('No Schedule H1 medicines'));
assert.ok(registerCsv({ rows: h1, from: '2026-12-01', to: '2026-12-31' }).split('\r\n')[2].includes('Dr. Rao'));

console.log('verify-agri-print: ok');

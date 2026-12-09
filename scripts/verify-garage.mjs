/**
 * A garage's books (src/lib/garage.js) and its printed bill (src/lib/garagePrint.js): number plates kept and shown,
 * parts and labour apart, next service dates and the service-due list, estimates that move no money, and every
 * book value escaped in the HTML.
 */
import assert from 'node:assert/strict';
import { bookEntrySchema, BUSINESS_USAGES, partyEffect } from '@storeflick/validation';
import {
  addMonths, billFromEstimate, dueCount, dueStatus, estimateNumber, lastPrices, plateKey, plateText, serviceDue, splitLines,
  vehicleHistory, vehicles,
} from '../src/lib/garage.js';
import { garageBillHtml } from '../src/lib/garagePrint.js';
import { summarize } from '../src/lib/book.js';

assert.ok(BUSINESS_USAGES.includes('garage'));

// Number plates: stored as capitals and digits, shown with spaces where letters and digits meet.
assert.equal(plateText('AP39AB1234'), 'AP 39 AB 1234');
assert.equal(plateText('KA01X9'), 'KA 01 X 9');
assert.equal(plateKey(' ap 39-ab 1234 '), 'AP39AB1234');

// Months ahead for the next service; the 31st in a short month becomes its last day.
assert.equal(addMonths('2026-12-04', 3), '2027-03-04');
assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
assert.equal(addMonths('2026-11-30', 6), '2027-05-30');
assert.equal(dueStatus('2026-12-01', '2026-12-08'), 'overdue');
assert.equal(dueStatus('2026-12-08', '2026-12-08'), 'today');
assert.equal(dueStatus('2026-12-15', '2026-12-08'), 'soon');
assert.equal(dueStatus('2026-12-16', '2026-12-08'), 'later');

const clutch = { name: 'Clutch plate', qty: 1, unit: 'pcs', price: 25_000 };
const oil = { name: 'Engine oil 20w40lt', qty: 2, unit: 'pcs', price: 57_300 };
const bore = { name: 'Full bore charges', qty: 1, unit: 'pcs', price: 750_000, labour: true };
const wash = { name: 'Water wash', qty: 1, unit: 'pcs', price: 8_000, labour: true };
const id = (n) => `01JF${String(n).padStart(22, '0')}`;
const now = '2026-12-04T10:00:00.000Z';

// The schema: a vehicle, labour lines and the next service on a bill; an estimate with no payment or stock.
const bill = bookEntrySchema.parse({
  entryId: id(1), kind: 'sale', mode: 'credit', partyId: id(90), date: '2026-12-04', billNo: '041226-K7Q-1',
  amount: 25_000 + 114_600 + 750_000 + 8_000, items: [clutch, oil, bore, wash],
  vehicle: { number: 'ap 39 ab 1234', model: 'Splendor Plus', km: 42_150 }, nextService: '2027-03-04', updatedAt: now,
});
assert.deepEqual(bill.vehicle, { number: 'AP39AB1234', model: 'Splendor Plus', km: 42_150 });
const estimate = bookEntrySchema.parse({
  entryId: id(2), kind: 'estimate', date: '2026-12-03', amount: 25_000 + 750_000, items: [clutch, bore], partyId: id(90),
  vehicle: { number: 'AP39AB1234' }, billNo: estimateNumber('2026-12-03', 0, 'K7Q'), updatedAt: now,
});
assert.equal(estimate.billNo, 'EST-031226-K7Q-1');
assert.equal(partyEffect(estimate), 0, 'an estimate is never owed');
assert.equal(summarize([{ kind: 'estimate', total: estimate.amount }]).net, 0, 'an estimate moves no cash');
assert.equal(summarize([{ kind: 'estimate', total: estimate.amount }]).sales.total, 0, 'and is not a sale');
const refused = (entry) => !bookEntrySchema.safeParse(entry).success;
assert.ok(refused({ ...estimate, mode: 'cash' }), 'an estimate takes no payment');
assert.ok(refused({ ...estimate, nextService: '2027-01-01' }), 'only a bill sets the next service');
assert.ok(refused({ ...bill, nextService: '2026-12-04' }), 'the next service is after the bill');
assert.ok(refused({ ...bill, vehicle: { number: 'A1' } }), 'a plate has 4 to 12 characters');

// Parts and labour apart.
const split = splitLines(bill.items);
assert.deepEqual(split.parts.map((i) => i.name), ['Clutch plate', 'Engine oil 20w40lt']);
assert.equal(split.partsTotal, 139_600);
assert.equal(split.labourTotal, 758_000);

// Vehicles and the service list, from the latest bill of each.
const older = { ...bill, entryId: id(0), date: '2026-09-01', nextService: '2026-12-01', vehicle: { number: 'AP39AB1234', km: 39_000 }, partyName: 'Siva' };
const other = {
  entryId: id(3), kind: 'sale', mode: 'cash', date: '2026-11-01', amount: 8_000, items: [wash], vehicle: { number: 'TS09EA4321', model: 'Activa' },
  nextService: '2026-12-06', partyName: 'Ravi', partyMobile: '9000000001', partyId: id(91),
};
const noDate = { ...other, entryId: id(4), date: '2026-11-20', kind: 'sale', vehicle: { number: 'KA01X9' }, nextService: undefined };
const rows = [{ ...bill, partyName: 'Siva Ramaya', partyMobile: '9491342486' }, estimate, older, other, noDate];
const today = '2026-12-04';
const list = vehicles(rows, today);
const splendor = list.find((v) => v.number === 'AP39AB1234');
assert.equal(splendor.visits, 2, 'two bills; the estimate is not a visit');
assert.equal(splendor.nextService, '2027-03-04', 'the latest bill sets the date');
assert.equal(splendor.km, 42_150);
assert.equal(splendor.partyMobile, '9491342486');
const due = serviceDue(rows, today);
assert.deepEqual(due.map((v) => v.number), ['TS09EA4321', 'AP39AB1234'], 'soonest first; no date, no reminder');
assert.equal(due[0].status, 'soon');
assert.equal(dueCount(rows, today), 1);
assert.equal(dueCount(rows, '2026-12-10'), 1, 'overdue still counts');
assert.equal(serviceDue(rows, '2026-12-10')[0].status, 'overdue');
assert.deepEqual(vehicleHistory(rows, 'AP39AB1234').map((e) => e.entryId), [id(1), id(2), id(0)]);

// The garage's own rate fills a labour preset.
assert.equal(lastPrices(rows).get('water wash'), 8_000);

// An estimate becomes a bill with its lines, customer and vehicle.
const fromEstimate = billFromEstimate(estimate, '2026-12-05');
assert.deepEqual(fromEstimate, { kind: 'sale', date: '2026-12-05', items: estimate.items, partyId: id(90), vehicle: { number: 'AP39AB1234' } });

// The printed bill.
const store = { name: 'NEW A1. BIKE GARAGE', contact: { phone: '9542971420', addressLine: 'Perusomula' } };
const evil = '<img src=x onerror=alert(1)>';
let html = garageBillHtml({ store, entry: bill, party: { name: 'Siva Ramaya', mobile: '9491342486' }, paid: { amount: 100_000, mode: 'cash' } });
for (const text of ['INVOICE', '041226-K7Q-1', 'BILL TO', 'Siva Ramaya', 'AP 39 AB 1234', 'Splendor Plus', '42,150 km', 'PARTS', 'LABOUR',
  'Parts subtotal', '1,396.00', 'Labour subtotal', '7,580.00', 'Grand total', '8,976.00', 'AMOUNT PAID', '1,000.00', 'BALANCE DUE', '7,976.00',
  'Next service due', 'Thank you for your business']) assert.ok(html.includes(text), text);
assert.ok(html.indexOf('PARTS') < html.indexOf('LABOUR'), 'parts first');

html = garageBillHtml({ store, entry: estimate, party: { name: evil } });
for (const text of ['ESTIMATE', 'EST-031226-K7Q-1', 'ESTIMATE FOR', 'Estimated total', 'This is an estimate']) assert.ok(html.includes(text), text);
assert.ok(!html.includes('Payment:') && !html.includes('AMOUNT PAID'), 'an estimate has no payment');
assert.ok(!html.includes('<img') && html.includes('&lt;img'), 'book values are escaped');

html = garageBillHtml({ store: { ...store, gstin: '36ABCDE1234F1Z5' }, entry: { ...bill, mode: 'cash', gstRate: 18, nextService: undefined } });
assert.ok(html.includes('TAX INVOICE') && html.includes('CGST 9%') && !html.includes('BALANCE DUE') && !html.includes('Next service'));
html = garageBillHtml({ store, entry: { ...bill, items: [clutch], amount: 25_000 } });
assert.ok(html.includes('PARTS') && !html.includes('LABOUR') && !html.includes('Subtotal</td>'), 'one group: no empty table, no repeated subtotal');
html = garageBillHtml({ store, entry: { entryId: id(9), kind: 'sale', mode: 'cash', date: '2026-12-04', amount: 50_000, note: 'Tyre change' } });
assert.ok(html.includes('Tyre change') && html.includes('500.00'), 'a bill typed as an amount');

console.log('✓ garage: plates, parts and labour, estimates, service due and the printed bill');

import { itemTotal } from '@storeflick/validation';

/**
 * A bike or car garage's books (usage 'garage'), as plain functions over the bill book's entries, so they can be
 * checked in node (scripts/verify-garage.mjs). A garage bill is an ordinary bill with two extras: the vehicle worked
 * on ({ number, model, km }) and, optionally, the next service date. Its lines are parts (stock) or labour
 * (`labour: true`: work done, no stock). An estimate (kind 'estimate') is the same bill before the work: no money,
 * stock or dues move until it becomes a bill.
 */

/**
 * Labour a garage bills most, one tap each in the item sheet. English, as printed on the customer's bill, like the
 * size lists in variants.js. The price is the garage's own: the last price it billed for the same name is filled in.
 */
export const LABOUR_PRESETS = [
  'General service', 'Oil change', 'Water wash', 'Brake work', 'Clutch work', 'Chain adjustment', 'Puncture repair',
  'Wheel alignment', 'Wheel balancing', 'Engine work', 'Full bore charges', 'Electrical work', 'Battery charging',
  'Denting', 'Painting', 'Labour charges',
];

/** How far ahead the next service is set, in months, as chips on the bill. */
export const SERVICE_GAPS = [1, 2, 3, 6];

/** Days ahead that count as "due soon" on the service list and home card. */
export const SOON_DAYS = 7;

/**
 * "AP39AB1234" → "AP 39 AB 1234": a space wherever letters turn to digits or back, the way a number plate is read.
 * Numbers are stored without spaces (validation's vehicleNumber), so this is only for showing them.
 */
export const plateText = (number) => String(number ?? '').replace(/([A-Z])(?=\d)|(\d)(?=[A-Z])/g, '$1$2 ');

/** A vehicle number as stored: capitals and digits only. */
export const plateKey = (text) => String(text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** A bill's lines in two groups, as the printed bill shows them: parts first, then labour, with their totals. */
export const splitLines = (items = []) => {
  const parts = items.filter((i) => !i.labour);
  const labour = items.filter((i) => i.labour);
  const sum = (list) => list.reduce((acc, i) => acc + itemTotal(i), 0);
  return { parts, labour, partsTotal: sum(parts), labourTotal: sum(labour) };
};

/** YYYY-MM-DD plus whole months; the 31st in a shorter month becomes its last day. */
export const addMonths = (date, months) => {
  const [y, m, d] = date.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
};

export const addDays = (date, days) => {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
};

/** Newest first: by date, then by id (ids are time-ordered ULIDs). */
const newestFirst = (a, b) => b.date.localeCompare(a.date) || String(b.entryId).localeCompare(String(a.entryId));

/** 'overdue', 'today', 'soon' (within SOON_DAYS) or 'later'. */
export const dueStatus = (date, today) => {
  if (date < today) return 'overdue';
  if (date === today) return 'today';
  return date <= addDays(today, SOON_DAYS) ? 'soon' : 'later';
};

/**
 * Every vehicle the garage has billed, newest visit first: its number, model, last km reading, customer, how many
 * bills, and the next service the latest bill set (a later bill without a date clears it: that visit was the service).
 * `entries` are live entries with `vehicle` decoded; estimates do not count as visits.
 */
export const vehicles = (entries = [], today) => {
  const byNumber = new Map();
  for (const e of [...entries].filter((x) => x.vehicle?.number && x.kind === 'sale').sort(newestFirst)) {
    const key = e.vehicle.number;
    const seen = byNumber.get(key);
    if (seen) {
      seen.visits += 1;
      if (!seen.model && e.vehicle.model) seen.model = e.vehicle.model;
      if (seen.km == null && e.vehicle.km != null) seen.km = e.vehicle.km;
      if (!seen.partyId && e.partyId) Object.assign(seen, { partyId: e.partyId, partyName: e.partyName ?? null, partyMobile: e.partyMobile ?? null });
      continue;
    }
    byNumber.set(key, {
      number: key,
      model: e.vehicle.model ?? null,
      km: e.vehicle.km ?? null,
      partyId: e.partyId ?? null,
      partyName: e.partyName ?? null,
      partyMobile: e.partyMobile ?? null,
      lastDate: e.date,
      lastEntryId: e.entryId,
      visits: 1,
      nextService: e.nextService ?? null,
      ...(e.nextService && today ? { status: dueStatus(e.nextService, today) } : {}),
    });
  }
  return [...byNumber.values()];
};

/** Vehicles whose next service is set, soonest (and most overdue) first. */
export const serviceDue = (entries, today) =>
  vehicles(entries, today).filter((v) => v.nextService).sort((a, b) => a.nextService.localeCompare(b.nextService));

/** How many vehicles are overdue, due today or due within a week: the home card's count. */
export const dueCount = (entries, today) => serviceDue(entries, today).filter((v) => v.status !== 'later').length;

/** One vehicle's bills, estimates and returns, newest first. */
export const vehicleHistory = (entries = [], number) =>
  entries.filter((e) => e.vehicle?.number === number).sort(newestFirst);

/** The last price billed for each line name (lower-cased), so a labour preset fills the garage's own rate. */
export const lastPrices = (entries = []) => {
  const out = new Map();
  for (const e of [...entries].filter((x) => x.kind === 'sale' || x.kind === 'estimate').sort(newestFirst)) {
    for (const i of e.items ?? []) {
      const key = i.name.trim().toLowerCase();
      if (!out.has(key)) out.set(key, i.price);
    }
  }
  return out;
};

/** An estimate's printed number: "EST-" and the day, this phone's code and its count, like a bill's. */
export const estimateNumber = (date, countSoFar, code) =>
  `EST-${date.slice(2).split('-').reverse().join('')}-${code}-${countSoFar + 1}`;

/**
 * An estimate turned into a bill: the same lines, discount, customer, vehicle and GST, dated today. What the bill is
 * paid by, and its number, are the bill form's to set.
 */
export const billFromEstimate = (estimate, today) => ({
  kind: 'sale',
  date: today,
  items: estimate.items ?? [],
  ...(estimate.discount ? { discount: estimate.discount } : {}),
  ...(estimate.gstRate ? { gstRate: estimate.gstRate } : {}),
  ...(estimate.partyId ? { partyId: estimate.partyId } : {}),
  ...(estimate.vehicle ? { vehicle: estimate.vehicle } : {}),
  ...(estimate.note ? { note: estimate.note } : {}),
});

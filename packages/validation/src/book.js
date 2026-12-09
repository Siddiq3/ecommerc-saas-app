import { z } from 'zod';
import { dateOnly, gstinNumber, isoDateTime, mobile, money, objectId, optionalProse, pageLimit, shortText } from './primitives.js';

/**
 * The phone's clock orders copies of a record (the later one is kept), so it is stored in one canonical
 * form and never later than a day ahead of the server: otherwise "9999-…" would lock a record against
 * every later edit, and "…:00Z" would sort above "…:00.001Z".
 */
const MAX_CLOCK_AHEAD_MS = 86_400_000;
const syncStamp = isoDateTime.transform((v, ctx) => {
  const at = Date.parse(v);
  if (Number.isNaN(at)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Use an ISO date and time' });
    return z.NEVER;
  }
  return new Date(Math.min(at, Date.now() + MAX_CLOCK_AHEAD_MS)).toISOString();
});

/**
 * Bill book and khata: the shop's own daily register, kept on the phone and synced.
 *
 * Records are created offline, so the phone mints the ids (ULIDs) and stamps `updatedAt`;
 * the server keeps whichever copy of a record was changed last. Deletion is a flag, never
 * a removed row, so a deletion made on one phone reaches the others.
 *
 * Entry kinds and what they do to the day's money and to a customer's dues:
 *   sale       a bill. Cash or UPI is money in; credit is owed by the customer instead.
 *   expense    money out: chit, dealer payment, rent, salary, bills, anything else.
 *   collection a customer paying their dues: money in, and their dues go down.
 *   opening    the cash in hand on the day the book was started: money in.
 *   due        dues carried over from the paper khata: owed by the customer, no money moves.
 *              With a supplier: goods bought on credit, owed by the shop to the supplier.
 *   purchase       stock bought: cash or UPI is money out; credit is owed to the supplier.
 *   salesReturn    goods a customer brought back: cash or UPI refunded (money out), or on
 *                  credit taken off what the customer owes.
 *   purchaseReturn goods sent back to a supplier: cash or UPI refunded (money in), or on
 *                  credit taken off what the shop owes the supplier.
 *   openingStock   the stock on the shelf the day the book was started (a fertilizer shop's batches, with their
 *                  expiry): goods in at their purchase price, no money moves and no party.
 *   estimate       a garage's quote before the work (usage 'garage'): parts and labour priced for the customer to
 *                  approve. No money moves, no stock moves and no dues: it becomes a bill when the work is done.
 * Bills, purchases, both returns and opening stock can list items; those from the catalogue move stock.
 *
 * An expense can name a supplier (a party with partyType 'supplier'): that is paying the supplier,
 * money out of the day and off what the shop owes them.
 */
export const BOOK_PARTY_TYPES = ['customer', 'supplier'];

/** Which price a customer is billed at: the product's selling price, or its dealer (wholesale) price. */
export const PRICE_LEVELS = ['retail', 'dealer'];
/** GST slabs a counter bill can carry. Bill prices include the tax; the bill only shows the split. */
export const BOOK_GST_RATES = [0, 5, 12, 18, 28];

/**
 * What an entry does to its party's balance: +1 adds to it (credit bill, dues, goods from a
 * supplier on credit), -1 takes off (a customer paying, paying a supplier), 0 leaves it.
 * Shared by the phone and the customer's ledger page, so both read a balance the same way.
 */
export const partyEffect = (entry) => {
  const credit = entry.mode === 'credit';
  if (entry.kind === 'due' || (credit && (entry.kind === 'sale' || entry.kind === 'purchase'))) return 1;
  if (entry.kind === 'collection' || entry.kind === 'expense') return -1;
  if (credit && (entry.kind === 'salesReturn' || entry.kind === 'purchaseReturn')) return -1;
  return 0;
};

/** Entry kinds that list goods bought or sold (and can move stock). */
export const BOOK_GOODS_KINDS = ['sale', 'purchase', 'salesReturn', 'purchaseReturn'];
/** Every entry kind that may list items: the goods kinds, opening stock and a garage's estimate. */
export const BOOK_ITEM_KINDS = [...BOOK_GOODS_KINDS, 'openingStock', 'estimate'];
/** Entry kinds that can carry a garage's vehicle: the job's bill, its estimate, and a return against the bill. */
export const BOOK_VEHICLE_KINDS = ['sale', 'salesReturn', 'estimate'];

/** A customer's ledger link token: 26 random base32 characters (130 bits), made on the phone. */
export const bookShareToken = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'Invalid link');
export const BOOK_ENTRY_KINDS = ['sale', 'expense', 'collection', 'opening', 'due', 'purchase', 'salesReturn', 'purchaseReturn', 'openingStock', 'estimate'];
export const BOOK_PAY_MODES = ['cash', 'upi', 'credit'];
export const BOOK_EXPENSE_CATEGORIES = ['chit', 'dealer', 'rent', 'salary', 'bills', 'other'];
export const BOOK_SYNC_MAX = 100;
/**
 * How an item on a bill is counted: pieces, length (cloth), weight, volume or packs. A fertilizer shop also sells by
 * the bag (urea, DAP), the packet (seeds), the bottle (pesticide) and the quintal (100 kg).
 */
export const BOOK_UNITS = [
  'pcs', 'm', 'kg', 'g', 'l', 'ml', 'pair', 'set', 'dozen', 'box', 'bag', 'packet', 'bottle', 'qtl',
  // A pharmacy: a strip of tablets (bought and sold whole, or opened), a loose tablet, a tube, a vial.
  'strip', 'tab', 'tube', 'vial',
];

/** A medicine's schedule, for the prescription rules: H and H1 need a prescription; H1 sales go in a register. */
export const DRUG_SCHEDULES = ['H', 'H1'];
export const BOOK_ITEMS_MAX = 50;
export const BOOK_QTY_MAX = 100_000;

const note = optionalProse(200, { multiline: false, label: 'Note' });

/** HSN code of a line: 4, 6 or 8 digits (fertilizers 3101–3105, pesticides 3808, seeds 1209). */
export const hsnCode = z.string().trim().regex(/^(?:\d{4}|\d{6}|\d{8})$/, 'HSN code is 4, 6 or 8 digits');
/** A batch's month of manufacture or expiry, as printed on the bag: YYYY-MM. */
export const monthOnly = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/, 'Use YYYY-MM');
/** A batch or lot number as printed on the bag or bottle. */
export const batchNumber = z.string().trim().min(1, 'Enter the batch number').max(20, 'Batch number is too long')
  .regex(/^[A-Za-z0-9/.-]+$/, 'Use letters, digits, / . or - in the batch number');
/** Khata interest, % a month (simple): 0.01 to 5, at most two decimals. */
export const interestRate = z.number({ invalid_type_error: 'Interest must be a number' })
  .positive('Interest must be more than zero').max(5, 'Interest is at most 5% a month')
  .refine((r) => Math.abs(r * 100 - Math.round(r * 100)) < 1e-6, 'Use at most 2 decimals');

/**
 * A vehicle's registration number as the garage types it ("AP 39 AB 1234", "ap39-ab-1234"), kept as capitals and
 * digits only ("AP39AB1234") so the same vehicle is found however it was typed. 4 to 12 characters.
 */
export const vehicleNumber = z.string().trim()
  .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ''))
  .refine((v) => /^[A-Z0-9]{4,12}$/.test(v), 'Enter the vehicle number, like AP 39 AB 1234');

/** The vehicle a garage bill or estimate is for: its number, and optionally the model and the odometer reading. */
export const bookVehicleSchema = z
  .object({
    number: vehicleNumber,
    model: shortText(1, 40, 'Model').optional(),
    km: z.number({ invalid_type_error: 'Km reading must be a number' }).int('Km reading is a whole number')
      .min(0, 'Km reading cannot be negative').max(9_999_999, 'Km reading is too large').optional(),
  })
  .strict();

/** Quantities keep at most three decimals (2.5 m, 0.250 kg) and are compared as thousandths. */
export const qtyMilli = (qty) => Math.round(Number(qty) * 1000);

/** Quantity × price per unit, rounded to the nearest paisa. */
const qtyTimesPrice = (item) => Math.round((qtyMilli(item.qty) * item.price) / 1000);

/**
 * A line's total in paise: quantity × price per unit, or the amount the customer asked for when the line was billed
 * by amount ("₹100 of oil" at ₹300 a litre is 0.333 litre, billed ₹100, not ₹99.90).
 */
export const itemTotal = (item) => item.total ?? qtyTimesPrice(item);
export const itemsTotal = (items = []) => items.reduce((acc, item) => acc + itemTotal(item), 0);

/**
 * One line of a bill: what was sold, how much and at what price per unit. `productId` is
 * set when the line was picked from the store's catalogue; the name and price are copied
 * onto the bill, so a later change to the product does not rewrite an old bill.
 */
export const bookItemSchema = z
  .object({
    name: shortText(1, 80, 'Item name'),
    qty: z
      .number({ invalid_type_error: 'Quantity must be a number' })
      .positive('Quantity must be more than zero')
      .max(BOOK_QTY_MAX, 'Quantity is too large')
      .refine((q) => Math.abs(q * 1000 - qtyMilli(q)) < 1e-6, 'Use at most 3 decimals in quantity'),
    unit: z.enum(BOOK_UNITS),
    price: money,
    productId: objectId.optional(),
    // The size/colour picked, for a product sold in variants: its stock is the variant's.
    variantId: objectId.optional(),
    // A fertilizer shop's line (usage 'agri'): HSN and GST slab per item, since one bill mixes fertilizer (5%),
    // pesticide (18%) and seed (0%); and the batch it came from, with its months of manufacture and expiry.
    hsn: hsnCode.optional(),
    gstRate: z.number().refine((r) => BOOK_GST_RATES.includes(r), 'Choose a GST rate').optional(),
    batch: batchNumber.optional(),
    mfg: monthOnly.optional(),
    expiry: monthOnly.optional(),
    // A pharmacy's line (usage 'pharmacy'): tablets in a strip, so a strip bought and loose tablets sold share one
    // stock counted in tablets (unit 'strip' or 'tab'); and the medicine's schedule.
    pack: z.number().int('Tablets in a strip is a whole number').min(2, 'A strip has at least 2').max(1000, 'Too many in a strip').optional(),
    schedule: z.enum(DRUG_SCHEDULES).optional(),
    // Billed by amount: what the customer asked for. The quantity is that amount ÷ price, to three decimals.
    total: money.optional(),
    // A garage's labour or service line (washing, bore charges, fitting), apart from the parts on its bill.
    labour: z.literal(true).optional(),
  })
  .strict()
  .refine((i) => i.total === undefined || (i.total > 0 && Math.abs(i.total - qtyTimesPrice(i)) <= Math.ceil(i.price / 1000)), {
    path: ['total'], message: 'The amount does not match the quantity and price',
  })
  .refine((i) => !i.variantId || i.productId, { path: ['variantId'], message: 'A variant needs its product' })
  .refine((i) => i.batch || (!i.mfg && !i.expiry), { path: ['batch'], message: 'Dates belong to a batch: enter the batch number' })
  .refine((i) => !i.mfg || !i.expiry || i.mfg <= i.expiry, { path: ['expiry'], message: 'Expiry must be after manufacture' })
  .refine((i) => !i.pack || i.unit === 'strip' || i.unit === 'tab', { path: ['pack'], message: 'Tablets in a strip go with strip or tablet' });

export const bookEntrySchema = z
  .object({
    entryId: objectId,
    kind: z.enum(BOOK_ENTRY_KINDS),
    date: dateOnly,
    amount: money.min(1, 'Enter an amount'),
    mode: z.enum(BOOK_PAY_MODES).optional(),
    partyId: objectId.optional(),
    category: z.enum(BOOK_EXPENSE_CATEGORIES).optional(),
    items: z.array(bookItemSchema).min(1, 'Add at least one item').max(BOOK_ITEMS_MAX, `A bill can have at most ${BOOK_ITEMS_MAX} items`).optional(),
    // Bills only: a number for the printed bill, a discount off the items, the GST slab.
    billNo: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9/-]+$/, 'Invalid bill number').optional(),
    discount: money.optional(),
    gstRate: z.number().refine((r) => BOOK_GST_RATES.includes(r), 'Choose a GST rate').optional(),
    // Expenses only: the owner's own name for an "other" expense (Tea, Petrol).
    label: shortText(1, 30, 'Expense name').optional(),
    // A pharmacy's sale or return: who the medicine is for and who prescribed it (the Schedule H1 register needs both).
    patient: shortText(1, 60, 'Patient name').optional(),
    doctor: shortText(1, 60, 'Doctor name').optional(),
    // A garage's bill, estimate or return: the vehicle worked on. A bill can also set the next service date.
    vehicle: bookVehicleSchema.optional(),
    nextService: dateOnly.optional(),
    note,
    updatedAt: syncStamp,
    deleted: z.boolean().default(false),
  })
  .strict()
  .superRefine((entry, ctx) => {
    const goods = BOOK_GOODS_KINDS.includes(entry.kind);
    const listed = BOOK_ITEM_KINDS.includes(entry.kind);
    if (entry.items && !listed) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items'], message: 'Only a bill, purchase, return or opening stock has items' });
    if (entry.kind === 'openingStock' && !entry.items) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items'], message: 'Add the items in stock' });
    if (entry.items && listed && itemsTotal(entry.items) - (entry.discount ?? 0) !== entry.amount) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['amount'], message: 'The amount must match the items total' });
    }
    const estimate = entry.kind === 'estimate';
    if (estimate && !entry.items) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items'], message: 'Add the parts and labour' });
    if (entry.discount !== undefined && (!entry.items || !(goods || estimate))) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['discount'], message: 'Only a bill with items has a discount' });
    // A purchase's bill number is the supplier's own invoice number, kept for GST input credit.
    for (const field of ['billNo', 'gstRate']) {
      if (entry[field] !== undefined && !(goods || estimate)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: 'Only a bill, purchase or return has this' });
    }
    if (entry.vehicle !== undefined && !BOOK_VEHICLE_KINDS.includes(entry.kind)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['vehicle'], message: 'Only a bill, estimate or return has a vehicle' });
    if (entry.nextService !== undefined && entry.kind !== 'sale') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['nextService'], message: 'Only a bill has a next service date' });
    if (entry.nextService !== undefined && entry.nextService <= entry.date) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['nextService'], message: 'The next service is after the bill date' });
    if (entry.label !== undefined && entry.kind !== 'expense') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['label'], message: 'Only an expense has a name' });
    for (const field of ['patient', 'doctor']) {
      if (entry[field] !== undefined && entry.kind !== 'sale' && entry.kind !== 'salesReturn') {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: 'Only a bill or a return has a patient and doctor' });
      }
    }
  })
  .superRefine((entry, ctx) => {
    const issue = (path, message) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    const goods = BOOK_GOODS_KINDS.includes(entry.kind);
    const needsParty = entry.kind === 'collection' || entry.kind === 'due' || (goods && entry.mode === 'credit');
    if (needsParty && !entry.partyId) issue('partyId', 'Choose the customer');
    if (!needsParty && entry.partyId && !goods && entry.kind !== 'expense' && entry.kind !== 'estimate') issue('partyId', 'Only bills, estimates, purchases, returns, payments, dues and supplier payments have a party');
    if ((goods || entry.kind === 'collection' || entry.kind === 'expense') && !entry.mode) issue('mode', 'Choose cash, UPI or credit');
    if (!goods && entry.mode === 'credit') issue('mode', 'Only a bill, purchase or return can be on credit');
    if (['opening', 'due', 'openingStock', 'estimate'].includes(entry.kind) && entry.mode) issue('mode', 'This entry has no payment mode');
    if (entry.kind === 'expense' && !entry.category) issue('category', 'Choose what the expense was for');
    if (entry.kind !== 'expense' && entry.category) issue('category', 'Only an expense has a category');
  });

export const bookPartySchema = z
  .object({
    partyId: objectId,
    name: shortText(1, 80, 'Name'),
    mobile: mobile.optional(),
    // Absent on parties made before suppliers existed: those are customers. Not `type`: the change
    // feed tags every record with its own `type` (entry, party…), which a party field would overwrite.
    partyType: z.enum(BOOK_PARTY_TYPES).optional(),
    // When the dues should be paid; the phone that set it reminds the owner that morning.
    dueDate: dateOnly.optional(),
    // A farmer's village and a business customer's GSTIN, printed on their bills; interest on what they owe.
    village: shortText(1, 60, 'Village').optional(),
    gstin: gstinNumber.optional(),
    interestRate: interestRate.optional(),
    // A customer billed at dealer prices (a sub-dealer, a wholesale buyer); absent is retail.
    priceLevel: z.enum(PRICE_LEVELS).optional(),
    // Present while the customer's ledger link is on; removing it turns the link off.
    shareToken: bookShareToken.optional(),
    note,
    updatedAt: syncStamp,
    deleted: z.boolean().default(false),
  })
  .strict();

/**
 * Staff attendance: the shop's own register of the people who work there. Staff here are
 * names on a list, not app accounts; the owner marks each day. How a status counts:
 *   present  a full day worked
 *   half     half a day worked
 *   absent   not worked; a monthly salary is cut for it
 *   leave    approved leave; paid on a monthly salary, unpaid on a daily wage
 */
export const STAFF_WAGE_TYPES = ['monthly', 'daily'];
export const ATTENDANCE_STATUSES = ['present', 'half', 'absent', 'leave'];

export const bookStaffSchema = z
  .object({
    staffId: objectId,
    name: shortText(1, 80, 'Name'),
    mobile: mobile.optional(),
    wageType: z.enum(STAFF_WAGE_TYPES),
    wage: money,
    note,
    updatedAt: syncStamp,
    deleted: z.boolean().default(false),
  })
  .strict();

/**
 * One mark per person per day. The id is `<staffId>:<date>`, so two phones marking the same
 * day write the same record and the later mark wins, instead of leaving two marks.
 */
export const bookAttendanceSchema = z
  .object({
    attendanceId: z.string().max(40),
    staffId: objectId,
    date: dateOnly,
    status: z.enum(ATTENDANCE_STATUSES),
    updatedAt: syncStamp,
    deleted: z.boolean().default(false),
  })
  .strict()
  .refine((a) => a.attendanceId === `${a.staffId}:${a.date}`, { path: ['attendanceId'], message: 'Invalid attendance id' });

export const bookSyncSchema = z
  .object({
    entries: z.array(bookEntrySchema).max(BOOK_SYNC_MAX).default([]),
    parties: z.array(bookPartySchema).max(BOOK_SYNC_MAX).default([]),
    staff: z.array(bookStaffSchema).max(BOOK_SYNC_MAX).default([]),
    attendance: z.array(bookAttendanceSchema).max(BOOK_SYNC_MAX).default([]),
  })
  .strict()
  .refine(
    (body) => body.entries.length + body.parties.length + body.staff.length + body.attendance.length <= BOOK_SYNC_MAX,
    `Send at most ${BOOK_SYNC_MAX} records at a time`,
  );

/** `<server time>#<record id>`: the position in the change feed a phone has read up to. */
export const bookChangesQuerySchema = z
  .object({
    since: z
      .string()
      .max(64)
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z#(?:[0-9A-HJKMNP-TV-Z]{26})?$/, 'Invalid sync position')
      .optional(),
    limit: pageLimit(500, 200),
    // Staff and attendance records only go to app versions that ask for them: an older app
    // would try to store them as bills.
    include: z.enum(['staff']).optional(),
  })
  .strict();

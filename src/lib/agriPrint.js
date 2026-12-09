import { itemTotal } from '@storeflick/validation';
import { expiryStatus, isInterState, rupees, splitTax, taxLines, toCsv } from './agri.js';
import { DOC, billHeader, dueOnBill, page } from './bookPrint.js';
import { esc, money, rupeesInWords } from './invoiceHtml.js';

/**
 * A fertilizer shop's printed pages: its GST bill, and the GST, profit and loss, stock and outstanding reports, as
 * PDF (expo-print) and CSV for the accountant. In English, like every printed page in the app. Every value from the
 * book goes through esc(); CSV cells through toCsv (no formulas). Checked by scripts/verify-agri-print.mjs.
 */

const day = (date) => new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2028-09' → 'Sep 2028', the same on every phone (Intl's short months differ: Sept, Sep). */
const month = (m) => (m ? `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` : '');
const LICENCES = [
  ['fertilizer', 'Fertilizer licence'], ['pesticide', 'Pesticide licence'], ['seed', 'Seed licence'],
  // A pharmacy: its drug licences (Form 20 and 21) and its registered pharmacist.
  ['drug20', 'D.L. No. (20)'], ['drug21', 'D.L. No. (21)'], ['pharmacist', 'Pharmacist'],
];

/** The shop's dealer licence lines, as the Fertilizer Control Order and Insecticides Rules want them on a bill. */
export const licenceLines = (business = {}) => LICENCES
  .filter(([k]) => business.licences?.[k])
  .map(([k, label]) => `${label}: ${business.licences[k]}`);

const shopHead = (business, title, right = '') => {
  const store = billHeader(business);
  return `<div class="top">
    <div><h1>${esc(store.name)}</h1>
      ${store.address ? `<div>${esc(store.address)}</div>` : ''}
      ${store.phone ? `<div>Phone: +91 ${esc(store.phone)}</div>` : ''}
      ${store.gstin ? `<div><b>GSTIN: ${esc(store.gstin)}</b></div>` : ''}
      ${licenceLines(business).map((l) => `<div class="muted">${esc(l)}</div>`).join('')}</div>
    <div class="meta"><h2 style="margin:0">${esc(title)}</h2>${right}</div>
  </div>`;
};

/**
 * The bill a fertilizer shop gives a farmer: licences, the farmer's village and GSTIN, and per line the HSN code,
 * batch, months of manufacture and expiry, taxable value and GST slab; then the tax by slab (CGST + SGST, or IGST for
 * a business in another state) and the total. `party` is the khata party, when the bill names one.
 */
export const agriBillHtml = ({ store: business, entry, party, paid, qr }) => {
  const doc = DOC[entry.kind] ?? DOC.sale;
  const store = billHeader(business);
  const gst = Boolean(store.gstin);
  const inter = isInterState(store.gstin, party?.gstin);
  const lines = taxLines(entry);
  const items = entry.items ?? [];
  const subtotal = items.reduce((sum, i) => sum + itemTotal(i), 0);
  const slabs = new Map();
  for (const l of lines) {
    const s = slabs.get(l.rate) ?? { rate: l.rate, taxable: 0, tax: 0 };
    s.taxable += l.taxable;
    s.tax += l.tax;
    slabs.set(l.rate, s);
  }
  const rows = items.length
    ? items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.name)}${i.schedule ? ` <b>(Sch. ${esc(i.schedule)})</b>` : ''}</td>
        ${gst ? `<td>${esc(i.hsn ?? '')}</td>` : ''}
        <td>${esc(i.batch ?? '')}</td><td>${esc(month(i.mfg))}</td><td>${esc(month(i.expiry))}</td>
        <td class="r">${esc(String(i.qty))} ${esc(i.unit)}${i.pack ? `<div class="muted">of ${esc(String(i.pack))}</div>` : ''}</td><td class="r">${money(i.price)}</td>
        ${gst ? `<td class="r">${money(lines[n].taxable)}</td><td class="r">${lines[n].rate}%</td>` : ''}
        <td class="r">${money(itemTotal(i))}</td></tr>`).join('')
    : `<tr><td>1</td><td colspan="${gst ? 9 : 7}">${esc(entry.note || doc.line)}</td><td class="r">${money(entry.amount)}</td></tr>`;
  const taxRows = gst ? [...slabs.values()].filter((s) => s.tax).sort((a, b) => a.rate - b.rate).map((s) => {
    const t = splitTax(s.tax, inter);
    return inter
      ? `<tr><td>IGST ${s.rate}% on ₹${money(s.taxable)}</td><td class="r">₹${money(t.igst)}</td></tr>`
      : `<tr><td>CGST ${s.rate / 2}% on ₹${money(s.taxable)}</td><td class="r">₹${money(t.cgst)}</td></tr>
         <tr><td>SGST ${s.rate / 2}% on ₹${money(s.taxable)}</td><td class="r">₹${money(t.sgst)}</td></tr>`;
  }).join('') : '';
  const taxable = lines.reduce((a, l) => a + l.taxable, 0);
  const due = dueOnBill(entry, paid);
  return page(`
    ${shopHead(business, gst ? doc.gstTitle : doc.title, `
      ${entry.billNo ? `<div>${doc.noLabel}: <b>${esc(entry.billNo)}</b></div>` : ''}
      <div>Date: ${esc(day(entry.date))}</div>
      <div>Payment: ${entry.mode === 'credit' ? (paid ? 'Part paid, rest on credit' : 'Credit') : entry.mode === 'upi' ? 'UPI' : 'Cash'}</div>`)}
    ${entry.patient || entry.doctor ? `<div>${entry.patient ? `Patient: <b>${esc(entry.patient)}</b>` : ''}${entry.patient && entry.doctor ? ' · ' : ''}${entry.doctor ? `Prescribed by: <b>${esc(entry.doctor)}</b>` : ''}</div>` : ''}
    ${party ? `<div class="muted">${doc.party}</div><b>${esc(party.name)}</b>
      ${party.village ? `<div>Village: ${esc(party.village)}</div>` : ''}
      ${party.mobile ? `<div>+91 ${esc(party.mobile)}</div>` : ''}
      ${party.gstin ? `<div>GSTIN: ${esc(party.gstin)}</div>` : ''}` : ''}
    <table style="margin-top:12px"><thead><tr><th>#</th><th>Item</th>${gst ? '<th>HSN</th>' : ''}<th>Batch</th><th>Mfg</th><th>Expiry</th>
      <th class="r">Qty</th><th class="r">Rate ₹</th>${gst ? '<th class="r">Taxable ₹</th><th class="r">GST</th>' : ''}<th class="r">Amount ₹</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <table class="totals">
      ${entry.discount ? `<tr><td>Subtotal</td><td class="r">₹${money(subtotal)}</td></tr><tr><td>Discount</td><td class="r">− ₹${money(entry.discount)}</td></tr>` : ''}
      ${gst ? `<tr><td>Taxable value</td><td class="r">₹${money(taxable)}</td></tr>${taxRows}` : ''}
      <tr class="grand"><td>Total</td><td class="r">₹${money(entry.amount)}</td></tr>
      ${paid ? `<tr><td>Paid now (${paid.mode === 'upi' ? 'UPI' : 'Cash'})</td><td class="r">− ₹${money(paid.amount)}</td></tr>
        <tr><td><b>Balance on credit</b></td><td class="r"><b>₹${money(entry.amount - paid.amount)}</b></td></tr>` : ''}
    </table>
    <div class="muted" style="text-align:right">${esc(rupeesInWords(entry.amount))}</div>
    ${qr && store.upi && due ? `<div class="pay"><div class="qr">${qr}</div><div><b>Scan to pay ₹${money(due)}</b>
      <div class="muted">UPI ID: ${esc(store.upi.id)}</div></div></div>` : ''}
    <div class="muted" style="margin-top:24px">${gst ? 'Prices include GST. ' : ''}${items.some((i) => i.schedule)
      ? 'Schedule H/H1 medicines are sold on prescription only. '
      : ''}Read the label and use as directed. This is a computer-generated bill and needs no signature.</div>`);
};

/** Expense heads in English for the printed P&L; an owner's own name (Tea, Petrol) prints as typed. */
const HEADS = { rent: 'Rent', salary: 'Salary', bills: 'Bills (power, phone)', other: 'Other' };
const line = (label, value, cls = '') => `<tr class="${cls}"><td>${esc(label)}</td><td class="r">₹${money(value)}</td></tr>`;
const range = (from, to) => `${esc(day(from))} to ${esc(day(to))}`;

/** GSTR-1 and GSTR-3B figures for a period (gstReturn's result). */
export const gstReportHtml = ({ store, from, to, report }) => {
  const taxHead = '<th class="r">Taxable ₹</th><th class="r">CGST ₹</th><th class="r">SGST ₹</th><th class="r">IGST ₹</th>';
  const taxCells = (r) => `<td class="r">${money(r.taxable)}</td><td class="r">${money(r.cgst)}</td><td class="r">${money(r.sgst)}</td><td class="r">${money(r.igst)}</td>`;
  return page(`
    ${shopHead(store, 'GST REPORT', `<div>${range(from, to)}</div>`)}
    <h2>GSTR-3B summary</h2>
    <table class="totals" style="margin-left:0;width:100%">
      ${line('Output tax on sales (3.1)', report.outward.tax)}
      ${line('Input tax credit on purchases (4)', report.inward.tax)}
      ${report.payable ? line('GST to pay', report.payable, 'grand') : line('Credit to carry forward', report.carryForward, 'grand')}
    </table>
    <h2>Sales by GST rate (GSTR-1)</h2>
    <table><thead><tr><th>Rate</th>${taxHead}<th class="r">Total ₹</th></tr></thead>
      <tbody>${report.outward.byRate.map((r) => `<tr><td>${r.rate}%</td>${taxCells(r)}<td class="r">${money(r.total)}</td></tr>`).join('')}</tbody></table>
    ${report.b2b.length ? `<h2>B2B: bills to GST-registered customers (GSTR-1 table 4)</h2>
      <table><thead><tr><th>Date</th><th>Bill no</th><th>Customer</th><th>GSTIN</th>${taxHead}<th class="r">Total ₹</th></tr></thead>
      <tbody>${report.b2b.map((b) => `<tr><td>${esc(day(b.date))}</td><td>${esc(b.billNo ?? '')}${b.kind === 'salesReturn' ? ' (credit note)' : ''}</td>
        <td>${esc(b.name)}</td><td>${esc(b.gstin)}</td>${taxCells(b)}<td class="r">${money(b.total)}</td></tr>`).join('')}</tbody></table>` : ''}
    <h2>HSN summary (GSTR-1 table 12)</h2>
    <table><thead><tr><th>HSN</th><th>Rate</th><th class="r">Qty</th>${taxHead}</tr></thead>
      <tbody>${report.hsn.map((h) => `<tr><td>${esc(h.hsn || '—')}</td><td>${h.rate}%</td><td class="r">${esc(String(h.qty))} ${esc(h.unit ?? '')}</td>${taxCells(h)}</tr>`).join('')}</tbody></table>
    <h2>Purchases by GST rate (input credit)</h2>
    <table><thead><tr><th>Rate</th>${taxHead}<th class="r">Total ₹</th></tr></thead>
      <tbody>${report.inward.byRate.map((r) => `<tr><td>${r.rate}%</td>${taxCells(r)}<td class="r">${money(r.total)}</td></tr>`).join('')}</tbody></table>
    <div class="muted" style="margin-top:16px">Worked out from the bill book. Prices include GST. Check with your accountant before filing.</div>`);
};

/** One CSV with the GSTR-1 tables an accountant types into the GST portal: B2B, B2C by rate, HSN. */
export const gstReportCsv = ({ from, to, report }) => toCsv([
  ['GST report', from, to],
  [],
  ['B2B', 'Date', 'Bill no', 'Customer', 'GSTIN', 'Type', 'Taxable (Rs)', 'CGST (Rs)', 'SGST (Rs)', 'IGST (Rs)', 'Total (Rs)'],
  ...report.b2b.map((b) => ['', b.date, b.billNo ?? '', b.name, b.gstin, b.kind === 'salesReturn' ? 'Credit note' : 'Invoice',
    rupees(b.taxable), rupees(b.cgst), rupees(b.sgst), rupees(b.igst), rupees(b.total)]),
  [],
  ['Sales by rate', 'Rate %', 'Taxable (Rs)', 'CGST (Rs)', 'SGST (Rs)', 'IGST (Rs)', 'Total (Rs)'],
  ...report.outward.byRate.map((r) => ['', r.rate, rupees(r.taxable), rupees(r.cgst), rupees(r.sgst), rupees(r.igst), rupees(r.total)]),
  [],
  ['HSN', 'HSN code', 'Rate %', 'Unit', 'Qty', 'Taxable (Rs)', 'CGST (Rs)', 'SGST (Rs)', 'IGST (Rs)'],
  ...report.hsn.map((h) => ['', h.hsn, h.rate, h.unit ?? '', h.qty, rupees(h.taxable), rupees(h.cgst), rupees(h.sgst), rupees(h.igst)]),
  [],
  ['Purchases by rate', 'Rate %', 'Taxable (Rs)', 'Tax (Rs)', 'Total (Rs)'],
  ...report.inward.byRate.map((r) => ['', r.rate, rupees(r.taxable), rupees(r.tax), rupees(r.total)]),
  [],
  ['Output tax (Rs)', rupees(report.outward.tax)],
  ['Input credit (Rs)', rupees(report.inward.tax)],
  ['GST to pay (Rs)', rupees(report.payable)],
  ['Credit to carry forward (Rs)', rupees(report.carryForward)],
]);

/** Trading and profit & loss (profitAndLoss's result). */
export const profitHtml = ({ store, pl }) => page(`
  ${shopHead(store, 'PROFIT & LOSS', `<div>${range(pl.from, pl.to)}</div>`)}
  <table class="totals" style="margin-left:0;width:100%">
    ${line('Sales (less returns, without GST)', pl.sales)}
    ${line('Opening stock', pl.openingStock)}
    ${line('Purchases (less returns, without GST)', pl.purchases)}
    ${line('Closing stock', pl.closingStock)}
    ${line('Cost of goods sold', pl.costOfGoods)}
    ${line(pl.grossProfit < 0 ? 'Gross loss' : 'Gross profit', Math.abs(pl.grossProfit), 'grand')}
    ${pl.expenses.map((x) => line(`Expense: ${HEADS[x.name] ?? x.name}`, x.amount)).join('')}
    ${line(pl.netProfit < 0 ? 'Net loss' : 'Net profit', Math.abs(pl.netProfit), 'grand')}
  </table>
  <div class="muted" style="margin-top:16px">Stock is valued at its purchase price without GST. Dealer payments and chits are not counted as expenses.</div>`);

export const profitCsv = ({ pl }) => toCsv([
  ['Profit & loss', pl.from, pl.to],
  ['Sales (Rs)', rupees(pl.sales)], ['Opening stock (Rs)', rupees(pl.openingStock)], ['Purchases (Rs)', rupees(pl.purchases)],
  ['Closing stock (Rs)', rupees(pl.closingStock)], ['Cost of goods sold (Rs)', rupees(pl.costOfGoods)], ['Gross profit (Rs)', rupees(pl.grossProfit)],
  ...pl.expenses.map((x) => [`Expense: ${HEADS[x.name] ?? x.name} (Rs)`, rupees(x.amount)]),
  ['Net profit (Rs)', rupees(pl.netProfit)],
]);

const signed = (paise) => (paise < 0 ? `−${money(-paise)}` : money(paise));
const marginCell = (r) => (r.profit === null ? '—' : signed(r.profit));

/** Sales by item and by company, with the margin over purchase price (salesByItem's result). */
export const salesHtml = ({ store, sales }) => page(`
  ${shopHead(store, 'ITEM-WISE SALES', `<div>${range(sales.from, sales.to)}</div>`)}
  <table class="totals" style="margin-left:0;width:100%">
    ${line('Sales (less returns, without GST)', sales.sales)}
    ${line('Cost at purchase price', sales.cost)}
    ${line(sales.profit < 0 ? 'Margin (loss)' : 'Margin', Math.abs(sales.profit), 'grand')}
  </table>
  <h2>By company</h2>
  <table><thead><tr><th>Company</th><th class="r">Items</th><th class="r">Sales ₹</th><th class="r">Cost ₹</th><th class="r">Margin ₹</th></tr></thead>
    <tbody>${sales.byBrand.map((b) => `<tr><td>${esc(b.brand ?? 'No company')}</td><td class="r">${b.items}</td><td class="r">${money(b.sales)}</td>
      <td class="r">${money(b.cost)}</td><td class="r">${signed(b.profit)}</td></tr>`).join('')}</tbody></table>
  <h2>By item</h2>
  <table><thead><tr><th>Item</th><th>Company</th><th class="r">Qty</th><th class="r">Sales ₹</th><th class="r">Cost ₹</th><th class="r">Margin ₹</th></tr></thead>
    <tbody>${sales.items.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.brand ?? '')}</td><td class="r">${esc(String(r.qty))} ${esc(r.unit ?? '')}</td>
      <td class="r">${money(r.sales)}</td><td class="r">${r.cost === null ? '—' : money(r.cost)}</td><td class="r">${marginCell(r)}</td></tr>`).join('')}</tbody></table>
  <div class="muted" style="margin-top:16px">Cost is each item's latest purchase price without GST.${sales.noCost ? ` ${sales.noCost} items have no purchase price and are left out of the margin.` : ''}${sales.unlisted ? ` Bills without items (₹${money(sales.unlisted)}) are not in this list.` : ''}</div>`);

export const salesCsv = ({ sales }) => toCsv([
  ['Item-wise sales', sales.from, sales.to],
  ['Item', 'Company', 'Qty', 'Unit', 'Sales (Rs)', 'Cost (Rs)', 'Margin (Rs)'],
  ...sales.items.map((r) => [r.name, r.brand ?? '', r.qty, r.unit ?? '', rupees(r.sales), r.cost === null ? '' : rupees(r.cost), r.profit === null ? '' : rupees(r.profit)]),
  [],
  ['Company', 'Items', 'Sales (Rs)', 'Cost (Rs)', 'Margin (Rs)'],
  ...sales.byBrand.map((b) => [b.brand ?? 'No company', b.items, rupees(b.sales), rupees(b.cost), rupees(b.profit)]),
  [],
  ['Bills without items (Rs)', rupees(sales.unlisted)],
]);

/** A pharmacy's Schedule H1 register (scheduleRegister's rows), as the Drugs and Cosmetics Rules ask it kept. */
export const registerHtml = ({ store, rows, from, to }) => page(`
  ${shopHead(store, 'SCHEDULE H1 REGISTER', `<div>${range(from, to)}</div>`)}
  <table><thead><tr><th>Date</th><th>Bill no</th><th>Patient</th><th>Doctor</th><th>Medicine</th><th>Batch</th><th class="r">Qty</th></tr></thead>
    <tbody>${rows.length ? rows.map((r) => `<tr><td>${esc(day(r.date))}</td><td>${esc(r.billNo ?? '')}</td><td>${esc(r.patient ?? '')}</td>
      <td>${esc(r.doctor ?? '')}</td><td>${esc(r.name)}</td><td>${esc(r.batch ?? '')}</td><td class="r">${esc(String(r.qty))} ${esc(r.unit)}</td></tr>`).join('')
      : '<tr><td colspan="7" class="muted">No Schedule H1 medicines sold in this period.</td></tr>'}</tbody></table>`);

export const registerCsv = ({ rows, from, to }) => toCsv([
  ['Schedule H1 register', from, to],
  ['Date', 'Bill no', 'Patient', 'Doctor', 'Medicine', 'Schedule', 'Batch', 'Expiry', 'Qty', 'Unit'],
  ...rows.map((r) => [r.date, r.billNo ?? '', r.patient ?? '', r.doctor ?? '', r.name, r.schedule, r.batch ?? '', r.expiry ?? '', r.qty, r.unit]),
]);

const STATUS = { expired: 'EXPIRED', soon: 'Expires soon' };

/** Stock on hand by batch, with expiry, at cost (batchStock's result). */
export const stockHtml = ({ store, stock, today }) => {
  const held = stock.filter((b) => b.qty !== 0);
  return page(`
    ${shopHead(store, 'STOCK SUMMARY', `<div>${esc(day(today))}</div>`)}
    <table><thead><tr><th>Item</th><th>Batch</th><th>Expiry</th><th class="r">In</th><th class="r">Out</th><th class="r">In stock</th><th class="r">Cost ₹</th><th class="r">Value ₹</th></tr></thead>
      <tbody>${held.map((b) => `<tr><td>${esc(b.name)}</td><td>${esc(b.batch || '—')}</td>
        <td>${esc(month(b.expiry))}${expiryStatus(b.expiry, today) ? ` <b>${STATUS[expiryStatus(b.expiry, today)]}</b>` : ''}</td>
        <td class="r">${esc(String(b.qtyIn))}</td><td class="r">${esc(String(b.qtyOut))}</td><td class="r">${esc(String(b.qty))} ${esc(b.unit ?? '')}</td>
        <td class="r">${money(b.unitCost)}</td><td class="r">${money(b.value)}</td></tr>`).join('')}</tbody></table>
    <table class="totals">${line('Stock value at cost', held.reduce((a, b) => a + b.value, 0), 'grand')}</table>`);
};

export const stockCsv = ({ stock, today }) => toCsv([
  ['Stock summary', today],
  ['Item', 'Batch', 'Mfg', 'Expiry', 'Status', 'HSN', 'GST %', 'In', 'Out', 'In stock', 'Unit', 'Cost (Rs)', 'Value (Rs)'],
  ...stock.filter((b) => b.qty !== 0).map((b) => [b.name, b.batch, b.mfg ?? '', b.expiry ?? '', STATUS[expiryStatus(b.expiry, today)] ?? '',
    b.hsn ?? '', b.gstRate ?? '', b.qtyIn, b.qtyOut, b.qty, b.unit ?? '', rupees(b.unitCost), rupees(b.value)]),
]);

const BUCKET_HEADS = ['0–30 days', '31–60 days', '61–90 days', 'Over 90 days'];

/** Who owes what, and for how long (ageing rows: { name, village, mobile, total, buckets }). */
export const outstandingHtml = ({ store, rows, today, supplier }) => page(`
  ${shopHead(store, supplier ? 'PAYABLES' : 'RECEIVABLES', `<div>${esc(day(today))}</div>`)}
  <table><thead><tr><th>${supplier ? 'Supplier' : 'Customer'}</th>${BUCKET_HEADS.map((h) => `<th class="r">${h} ₹</th>`).join('')}<th class="r">Total ₹</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${esc(r.name)}${r.village ? `<div class="muted">${esc(r.village)}</div>` : ''}</td>
      ${r.buckets.map((v) => `<td class="r">${money(v)}</td>`).join('')}<td class="r"><b>${money(r.total)}</b></td></tr>`).join('')}</tbody></table>
  <table class="totals">${line(supplier ? 'Total to pay' : 'Total to collect', rows.reduce((a, r) => a + Math.max(r.total, 0), 0), 'grand')}</table>`);

export const outstandingCsv = ({ rows, today }) => toCsv([
  ['Outstanding', today],
  ['Name', 'Village', 'Mobile', ...BUCKET_HEADS.map((h) => `${h} (Rs)`), 'Total (Rs)'],
  ...rows.map((r) => [r.name, r.village ?? '', r.mobile ?? '', ...r.buckets.map(rupees), rupees(r.total)]),
]);

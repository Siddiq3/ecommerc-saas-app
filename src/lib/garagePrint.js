import { itemTotal } from '@storeflick/validation';
import { billHeader, dueOnBill, gstSplit, page } from './bookPrint.js';
import { esc, money, rupeesInWords } from './invoiceHtml.js';
import { plateText, splitLines } from './garage.js';

/**
 * A garage's job bill or estimate as a PDF (made on the phone with expo-print and shared), in English like every
 * printed bill: the garage, the customer and the vehicle, parts and labour in separate tables with their subtotals,
 * discount and GST, the total in words, paid and balance, the next service date and a UPI QR for what is left to pay.
 * Checked by scripts/verify-garage.mjs.
 */

const day = (date) => new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

const STYLE = `<style>
  .cards { display: flex; gap: 12px; margin-bottom: 14px; }
  .card { flex: 1; border: 1px solid #e6e6ea; border-radius: 8px; padding: 10px 12px; }
  .card .label { font-size: 10px; letter-spacing: 0.6px; color: #2563eb; font-weight: 700; margin-bottom: 6px; }
  .card .plate { font-size: 16px; font-weight: 700; letter-spacing: 1px; }
  .section { font-size: 11px; font-weight: 700; letter-spacing: 0.8px; margin: 14px 0 6px; }
  .lines th { background: #1f2937; color: #ffffff; }
  .sub td { background: #f4f4f6; font-weight: 700; }
  .boxes { display: flex; gap: 12px; margin-top: 14px; }
  .box { flex: 1; border-radius: 8px; padding: 10px 12px; }
  .box .label { font-size: 10px; font-weight: 700; letter-spacing: 0.6px; }
  .box .figure { font-size: 18px; font-weight: 700; margin-top: 2px; }
  .paid { background: #e8f7ee; color: #1b7a3d; } .due { background: #fff6dc; color: #8a5a00; }
  .next { margin-top: 14px; padding: 10px 12px; border: 1px dashed #2563eb; border-radius: 8px; color: #1e3a8a; }
</style>`;

const table = (title, lines, subtotalLabel, subtotal) => (lines.length ? `
  <div class="section">${title}</div>
  <table class="lines"><thead><tr><th>#</th><th>Description</th><th class="r">Qty</th><th class="r">Rate ₹</th><th class="r">Amount ₹</th></tr></thead>
  <tbody>${lines.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.name)}</td><td class="r">${Number(i.qty)}${i.unit === 'pcs' ? '' : ` ${esc(i.unit)}`}</td>
    <td class="r">${money(i.price)}</td><td class="r">${money(itemTotal(i))}</td></tr>`).join('')}
  <tr class="sub"><td colspan="4" class="r">${subtotalLabel}</td><td class="r">${money(subtotal)}</td></tr></tbody></table>` : '');

/**
 * `entry`: a bill ('sale'), estimate or sales return; `party`: { name, mobile } or null; `paid`: the part payment saved
 * with a credit bill (bookQueries readPaidWithBill); `qr`: an SVG of the UPI link for what is left to pay, or null.
 */
export const garageBillHtml = ({ store: business, entry, party, paid, qr }) => {
  const store = billHeader(business);
  const estimate = entry.kind === 'estimate';
  const returned = entry.kind === 'salesReturn';
  const items = entry.items ?? [];
  const { parts, labour, partsTotal, labourTotal } = splitLines(items);
  const subtotal = partsTotal + labourTotal;
  const gst = entry.gstRate && store.gstin ? gstSplit(entry.amount, entry.gstRate) : null;
  const title = estimate ? 'ESTIMATE' : returned ? 'CREDIT NOTE' : gst ? 'TAX INVOICE' : 'INVOICE';
  const v = entry.vehicle;
  const due = estimate ? 0 : dueOnBill(entry, paid);
  const paidAmount = entry.kind !== 'sale' ? null : entry.mode === 'credit' ? paid?.amount ?? 0 : entry.amount;
  const mode = entry.mode === 'credit' ? (paid ? `Part paid (${paid.mode === 'upi' ? 'UPI' : 'Cash'}), rest on credit` : 'Credit')
    : entry.mode === 'upi' ? 'UPI' : entry.mode === 'cash' ? 'Cash' : null;
  // No items (a bill typed as an amount): one line, as on a plain bill.
  const lines = items.length ? null : `<table class="lines"><thead><tr><th>#</th><th>Description</th><th class="r">Amount ₹</th></tr></thead>
    <tbody><tr><td>1</td><td>${esc(entry.note || 'Service')}</td><td class="r">${money(entry.amount)}</td></tr></tbody></table>`;

  return page(`${STYLE}
    <div class="top">
      <div><h1>${esc(store.name)}</h1>
        ${store.address ? `<div>${esc(store.address)}</div>` : ''}
        ${store.phone ? `<div>Phone: +91 ${esc(store.phone)}</div>` : ''}
        ${store.gstin ? `<div><b>GSTIN: ${esc(store.gstin)}</b></div>` : ''}</div>
      <div class="meta"><h2 style="margin:0">${title}</h2>
        ${entry.billNo ? `<div>${estimate ? 'Estimate no' : 'Bill no'}: <b>${esc(entry.billNo)}</b></div>` : ''}
        <div>Date: ${esc(day(entry.date))}</div>
        ${mode ? `<div>Payment: ${esc(mode)}</div>` : ''}</div>
    </div>
    ${party || v ? `<div class="cards">
      ${party ? `<div class="card"><div class="label">${estimate ? 'ESTIMATE FOR' : 'BILL TO'}</div><b>${esc(party.name)}</b>
        ${party.mobile ? `<div class="muted">+91 ${esc(party.mobile)}</div>` : ''}</div>` : ''}
      ${v ? `<div class="card"><div class="label">VEHICLE</div><div class="plate">${esc(plateText(v.number))}</div>
        ${v.model ? `<div>${esc(v.model)}</div>` : ''}${v.km != null ? `<div class="muted">Odometer: ${Number(v.km).toLocaleString('en-IN')} km</div>` : ''}</div>` : ''}
    </div>` : ''}
    ${lines ?? `${table('PARTS', parts, 'Parts subtotal', partsTotal)}${table('LABOUR', labour, 'Labour subtotal', labourTotal)}`}
    <table class="totals">
      ${items.length && (entry.discount || gst || (parts.length && labour.length)) ? `<tr><td>Subtotal</td><td class="r">₹${money(subtotal)}</td></tr>` : ''}
      ${entry.discount ? `<tr><td>Discount</td><td class="r">− ₹${money(entry.discount)}</td></tr>` : ''}
      ${gst ? `<tr><td>Taxable value</td><td class="r">₹${money(gst.taxable)}</td></tr>
        <tr><td>CGST ${entry.gstRate / 2}%</td><td class="r">₹${money(gst.cgst)}</td></tr>
        <tr><td>SGST ${entry.gstRate / 2}%</td><td class="r">₹${money(gst.sgst)}</td></tr>` : ''}
      <tr class="grand"><td>${estimate ? 'Estimated total' : 'Grand total'}</td><td class="r">₹${money(entry.amount)}</td></tr>
    </table>
    <div class="muted" style="text-align:right">${esc(rupeesInWords(entry.amount))}</div>
    ${paidAmount != null && entry.mode === 'credit' ? `<div class="boxes">
      <div class="box paid"><div class="label">AMOUNT PAID</div><div class="figure">₹${money(paidAmount)}</div></div>
      <div class="box due"><div class="label">BALANCE DUE</div><div class="figure">₹${money(entry.amount - paidAmount)}</div></div>
    </div>` : ''}
    ${entry.nextService ? `<div class="next"><b>Next service due: ${esc(day(entry.nextService))}</b>${v ? ` · ${esc(plateText(v.number))}` : ''}</div>` : ''}
    ${qr && store.upi && due ? `<div class="pay"><div class="qr">${qr}</div><div><b>Scan to pay ₹${money(due)}</b>
      <div class="muted">UPI ID: ${esc(store.upi.id)}</div><div class="muted">Any UPI app: GPay, PhonePe, Paytm, BHIM</div></div></div>` : ''}
    <div class="muted" style="margin-top:24px">${estimate
    ? 'This is an estimate, not a bill. The final amount may change once the work is done.'
    : `${gst ? 'Prices include GST. ' : ''}Thank you for your business.`}</div>`);
};

#!/usr/bin/env node
/**
 * An unpaid UPI order on the owner's order screen: its progress waits on "Awaiting payment" (not just "Order
 * placed"), and the WhatsApp nudge asks for the payment. Cash orders keep their old steps.
 */
import assert from 'node:assert/strict';
import { timelineRows } from '../src/lib/orderTimeline.js';
import { orderUpdateMessage, paymentReminderMessage, stampMessage } from '../src/lib/whatsapp.js';

const at = '2026-12-21T04:48:00.000Z';
const steps = (order) => timelineRows(order).map((r) => `${r.label}:${r.state}`);

const unpaid = {
  orderNumber: 'ORD-000002', status: 'PENDING_PAYMENT', paymentMethod: 'UPI_MANUAL', paymentStatus: 'PENDING_SUBMISSION',
  customer: { name: 'Asha' }, items: [{ name: 'Black Grapes', quantity: 2, unit: 'kg' }], totals: { total: 22_500 },
  history: [{ status: 'PENDING_PAYMENT', at }],
};
assert.deepEqual(steps(unpaid), [
  'Order placed:done', 'Awaiting payment:active', 'Confirmed:todo', 'Preparing:todo', 'On its way:todo', 'Delivered:todo',
]);
assert.equal(timelineRows(unpaid)[0].at, at, 'placed keeps its time');

const verified = { ...unpaid, status: 'PAYMENT_VERIFIED', paymentStatus: 'VERIFIED', history: [...unpaid.history, { status: 'PAYMENT_VERIFIED', at }] };
assert.deepEqual(steps(verified).slice(0, 3), ['Order placed:done', 'Payment received:done', 'Confirmed:active']);

const confirmed = { ...verified, status: 'CONFIRMED', history: [...verified.history, { status: 'CONFIRMED', at }] };
assert.deepEqual(steps(confirmed).slice(0, 3), ['Order placed:done', 'Payment received:done', 'Confirmed:active']);

const cod = { status: 'NEW', paymentMethod: 'COD', history: [{ status: 'NEW', at }] };
assert.deepEqual(steps(cod).slice(0, 2), ['Order placed:active', 'Confirmed:todo'], 'cash orders unchanged');

const rejected = { ...unpaid, status: 'REJECTED', history: [...unpaid.history, { status: 'REJECTED', at }] };
assert.equal(steps(rejected).at(-1), 'Payment rejected:cancelled');

const nudge = paymentReminderMessage(unpaid, 'A1 Fruits', 'https://fruits.storeflick.in/track');
assert.match(nudge, /Order ORD-000002: 2 kg × Black Grapes/);
assert.match(nudge, /Total: ₹225 \(UPI\)/);
assert.match(nudge, /not received your UPI payment yet/);
assert.match(nudge, /fruits\.storeflick\.in\/track/);
assert.equal(orderUpdateMessage(unpaid, 'A1 Fruits', null), paymentReminderMessage(unpaid, 'A1 Fruits', null), 'the WhatsApp button nudges too');
assert.doesNotMatch(orderUpdateMessage({ ...unpaid, paymentStatus: 'PENDING_VERIFICATION' }, 'A1 Fruits', null), /not received/);

console.log('✓ Unpaid UPI orders: "Awaiting payment" step, payment reminder on WhatsApp; cash orders unchanged.');

// A delivered order that earned a punch-card stamp: the WhatsApp update says so, and how close the reward is.
const stamped = { ...cod, orderNumber: 'ORD-000003', status: 'DELIVERED', customer: { name: 'Asha' }, loyaltyStamp: { count: 3, target: 10, rewardText: '1 kg apples free', completed: false } };
const stampText = orderUpdateMessage(stamped, 'Fresh Fruits', 'https://fruits.storeflick.in/track');
assert.equal(stampText, stampMessage(stamped, 'Fresh Fruits', 'https://fruits.storeflick.in/track'));
assert.match(stampText, /You now have 3 of 10/);
assert.match(stampText, /Only 7 more stamps for 1 kg apples free/);
assert.match(stampText, /fruits\.storeflick\.in\/track/);
const full = stampMessage({ ...stamped, loyaltyStamp: { ...stamped.loyaltyStamp, count: 10, completed: true } }, 'Fresh Fruits');
assert.match(full, /Your card is full/);
assert.doesNotMatch(full, /track/);
assert.doesNotMatch(orderUpdateMessage({ ...stamped, loyaltyStamp: undefined }, 'Fresh Fruits'), /stamp/);
console.log('stamp message ok');

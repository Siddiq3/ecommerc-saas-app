import { msg } from './i18n.js';

/**
 * An order's progress, as the owner's order screen draws it. A UPI order has its own step for the money, current
 * while unpaid, so an order that is not paid never reads as just "Order placed".
 */

const ORDER_SPINE = [
  { key: 'placed', label: msg('Order placed'), matches: ['NEW', 'PENDING_PAYMENT'] },
  { key: 'confirmed', label: msg('Confirmed'), matches: ['PAYMENT_VERIFIED', 'CONFIRMED'] },
  { key: 'preparing', label: msg('Preparing'), matches: ['PREPARING', 'READY_TO_SHIP'] },
  { key: 'shipped', label: msg('On its way'), matches: ['SHIPPED'] },
  { key: 'delivered', label: msg('Delivered'), matches: ['DELIVERED'] },
];

const indexOf = (spine) => spine.reduce((acc, step, i) => {
  step.matches.forEach((s) => { acc[s] = i; }); return acc;
}, {});
const SPINE_INDEX = indexOf(ORDER_SPINE);

/** `matches` dates a step from the history; an unpaid order (PENDING_PAYMENT) is placed, and waiting on the payment step. */
const UPI_SPINE = [
  ORDER_SPINE[0],
  { key: 'paid', label: msg('Payment received'), matches: ['PAYMENT_VERIFIED'] },
  ...ORDER_SPINE.slice(1).map((step) => (step.key === 'confirmed' ? { ...step, matches: ['CONFIRMED'] } : step)),
];
// Verified money moves the order on to confirming it, as PAYMENT_VERIFIED does on the cash spine.
const UPI_INDEX = { ...indexOf(UPI_SPINE), PENDING_PAYMENT: 1, PAYMENT_VERIFIED: 2 };

/** The progress steps of an order, each { key, label, at, state: done | active | todo | cancelled }. */
export const timelineRows = (order) => {
  // The owner API sends the order as stored, so its status changes are `history`; `timeline` is the customer shape.
  const history = order.history ?? order.timeline ?? [];
  const timeFor = (matches) => {
    const entry = [...history].reverse().find((e) => matches.includes(e.status));
    return entry?.at ?? null;
  };

  const terminal = order.status === 'CANCELLED' || order.status === 'REJECTED';
  // A UPI order waits for its money before it is confirmed: that wait is a step of its own, the current one while
  // unpaid, so an unpaid order never reads as just "Order placed".
  const spine = order.paymentMethod === 'UPI_MANUAL' ? UPI_SPINE : ORDER_SPINE;
  const index = spine === UPI_SPINE ? UPI_INDEX : SPINE_INDEX;
  const currentIndex = index[order.status] ?? (terminal ? -1 : 0);

  const rows = spine.map((step, index) => {
    const at = timeFor(step.matches);
    // The current step is still happening, except the last one: a delivered order is finished, not in progress.
    const finished = index === currentIndex && index === spine.length - 1;
    let state = 'todo';
    if (at || index < currentIndex || finished) state = 'done';
    if (index === currentIndex && !terminal && !finished) state = 'active';
    const label = step.key === 'paid' && state !== 'done' ? msg('Awaiting payment') : step.label;
    return { ...step, label, at, state };
  });

  if (terminal) {
    const at = timeFor([order.status]);
    rows.push({
      key: 'terminal',
      label: order.status === 'CANCELLED' ? msg('Cancelled') : msg('Payment rejected'),
      at,
      state: 'cancelled',
    });
  }
  return rows;
};

/**
 * Restaurant settings helpers (src/lib/restaurant.js): the week's hours stay valid for the API's own schema through
 * every edit, and rupee amounts become paise exactly.
 */
import assert from 'node:assert/strict';
import { openingHoursSchema } from '@storeflick/validation';
import {
  addSlot, copyToAllDays, dateToTime, defaultHours, paiseToRupees, readHours, removeSlot, rupeesToPaise, setDayOpen,
  setSlotTime, timeLabel, timeToDate,
} from '../src/lib/restaurant.js';
import { isRestaurant, nextKitchenStep } from '@storeflick/shared';

const valid = (hours) => openingHoursSchema.safeParse(hours).success;

let hours = { ...defaultHours(), enabled: true };
assert.ok(valid(hours), 'the suggestion is valid as it is');
hours = setDayOpen(hours, 'sun', false);
assert.deepEqual(hours.days.sun, [], 'a closed day has no slots');
hours = setDayOpen(hours, 'sun', true);
assert.equal(hours.days.sun.length, 1);
hours = addSlot(addSlot(hours, 'sun'), 'sun');
assert.equal(hours.days.sun.length, 2, 'never more than two slots a day');
hours = setSlotTime(hours, 'mon', 1, 'close', '01:00');
assert.ok(valid(hours), 'a slot running past midnight is allowed');
hours = removeSlot(copyToAllDays(hours), 'tue', 0);
assert.equal(hours.days.wed.length, 2);
assert.equal(hours.days.tue.length, 1);
assert.ok(valid(hours));
assert.ok(!valid({ ...hours, days: Object.fromEntries(Object.keys(hours.days).map((d) => [d, []])) }), 'enabled with no hours is refused');
assert.deepEqual(readHours(undefined).enabled, false);
assert.deepEqual(readHours({ enabled: true, days: { mon: [{ open: '10:00', close: '22:00' }] } }).days.sun, []);

assert.equal(dateToTime(timeToDate('19:45')), '19:45');
assert.equal(timeLabel('19:45'), '7:45 PM');
assert.equal(timeLabel('00:30'), '12:30 AM');

assert.equal(rupeesToPaise('20'), 2000);
assert.equal(rupeesToPaise(''), 0);
assert.equal(rupeesToPaise('2.5'), null, 'whole rupees only');
assert.equal(paiseToRupees(15000), '150');
assert.equal(paiseToRupees(0), '');

assert.ok(isRestaurant({ category: 'restaurant' }) && !isRestaurant({ category: 'food' }));
assert.equal(nextKitchenStep('READY_TO_SHIP', true), 'DELIVERED');

console.log('✓ Restaurant: opening hours stay valid through every edit, charges convert to paise, kitchen steps follow the order type.');

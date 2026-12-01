import { MAX_SLOTS_PER_DAY, WEEK_DAYS } from '@storeflick/shared';
import { msg } from './i18n.js';

/**
 * Restaurant settings in the app, as pure data: the week's opening hours and the charges. Kept free of React Native so
 * `scripts/verify-restaurant.mjs` can check it in plain node. The API validates the same shapes again.
 */

/** Monday first, the way a shop's week reads; the API stores the same keys. */
export const WEEK_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const DAY_LABELS = { mon: msg('Monday'), tue: msg('Tuesday'), wed: msg('Wednesday'), thu: msg('Thursday'), fri: msg('Friday'), sat: msg('Saturday'), sun: msg('Sunday') };

/** A new restaurant's suggestion: lunch and dinner, every day. Switched off until the owner turns hours on. */
export const defaultHours = () => ({
  enabled: false,
  days: Object.fromEntries(WEEK_DAYS.map((d) => [d, [{ open: '12:00', close: '15:30' }, { open: '19:00', close: '23:00' }]])),
});

/** What the server sent, or the suggestion; always every day present. */
export const readHours = (saved) => {
  const base = defaultHours();
  if (!saved?.days) return base;
  return { enabled: Boolean(saved.enabled), days: Object.fromEntries(WEEK_DAYS.map((d) => [d, Array.isArray(saved.days[d]) ? saved.days[d] : []])) };
};

export const setDayOpen = (hours, day, open) => ({
  ...hours,
  days: { ...hours.days, [day]: open ? [{ open: '11:00', close: '23:00' }] : [] },
});

export const addSlot = (hours, day) => {
  const slots = hours.days[day];
  if (slots.length >= MAX_SLOTS_PER_DAY) return hours;
  return { ...hours, days: { ...hours.days, [day]: [...slots, { open: '19:00', close: '23:00' }] } };
};

export const removeSlot = (hours, day, index) => ({
  ...hours, days: { ...hours.days, [day]: hours.days[day].filter((_, i) => i !== index) },
});

export const setSlotTime = (hours, day, index, which, time) => ({
  ...hours,
  days: { ...hours.days, [day]: hours.days[day].map((s, i) => (i === index ? { ...s, [which]: time } : s)) },
});

/** Monday's hours on every other day. */
export const copyToAllDays = (hours, from = 'mon') => ({
  ...hours, days: Object.fromEntries(WEEK_DAYS.map((d) => [d, hours.days[from].map((s) => ({ ...s }))])),
});

/** "19:30" ↔ a Date for the time picker, and "7:30 PM" for a button. */
export const timeToDate = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  const d = new Date();
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
};
export const dateToTime = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
export const timeLabel = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

/** Whole rupees typed by the owner → paise for the API; '' is 0. null when it is not an amount. */
export const rupeesToPaise = (text) => {
  const value = String(text ?? '').trim();
  if (value === '') return 0;
  if (!/^\d{1,6}$/.test(value)) return null;
  return Number(value) * 100;
};
export const paiseToRupees = (paise) => (paise ? String(Math.round(paise / 100)) : '');

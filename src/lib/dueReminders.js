import * as Notifications from 'expo-notifications';
import { nextMondayMorning } from './book.js';
import { cancelKhataRemindersWith } from './signOutCleanup.js';

/**
 * A khata due date becomes a reminder for the owner at 9 in the morning that day, on this
 * phone. Tapping it opens the party's khata (the push bridge follows `data.link`). One
 * reminder per party: setting a new date replaces it, clearing the date removes it.
 * ponytail: the phone that set the date reminds; others sync the date but stay quiet.
 */
const idFor = (partyId) => `khata-due-${partyId}`;

export const scheduleDueReminder = async (party, { title, body }) => {
  await Notifications.cancelScheduledNotificationAsync(idFor(party.partyId)).catch(() => undefined);
  if (!party.dueDate || party.deleted) return false;
  const when = new Date(`${party.dueDate}T09:00:00`);
  if (when <= new Date()) return false;
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) return false;
  await Notifications.scheduleNotificationAsync({
    identifier: idFor(party.partyId),
    content: { title, body, data: { link: `/khata/${party.partyId}` } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when, channelId: 'store_updates' },
  });
  return true;
};

/**
 * The weekly nudge: "3 customers owe you ₹1,240", next Monday at 10, opening the khata ready to
 * send reminders. Rescheduled with fresh figures whenever the book is looked at; removed when
 * nobody owes anything. Never asks for permission itself: due dates do that when one is set.
 */
export const scheduleWeeklySummary = async ({ count, title, body }) => {
  await Notifications.cancelScheduledNotificationAsync('khata-weekly').catch(() => undefined);
  if (!count) return false;
  if (!(await Notifications.getPermissionsAsync()).granted) return false;
  await Notifications.scheduleNotificationAsync({
    identifier: 'khata-weekly',
    content: { title, body, data: { link: '/khata?remind=1' } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: nextMondayMorning(), channelId: 'store_updates' },
  });
  return true;
};

/** Signing out (or deleting the account) stops this phone reminding about that account's customers. */
export const cancelKhataReminders = () => cancelKhataRemindersWith(Notifications);

/** The next 9 in the morning: today's if it has not passed, otherwise tomorrow's. */
export const nextNineAm = (now = new Date()) => {
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0, 0, 0);
  if (at <= now) at.setDate(at.getDate() + 1);
  return at;
};

/**
 * A garage's morning nudge: "3 vehicles are due for service", at the next 9 am, opening the service list with a
 * WhatsApp button for each. `copyFor(day)` gives { count, title, body } for that day (YYYY-MM-DD); nothing is
 * scheduled when no vehicle is due by then. Rescheduled whenever the garage's home is open. Named 'khata-…' so
 * signing out removes it with the khata reminders. Never asks for permission itself.
 */
export const scheduleServiceNudge = async (copyFor) => {
  await Notifications.cancelScheduledNotificationAsync('khata-garage-service').catch(() => undefined);
  const when = nextNineAm();
  const day = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`;
  const { count, title, body } = copyFor(day);
  if (!count) return false;
  if (!(await Notifications.getPermissionsAsync()).granted) return false;
  await Notifications.scheduleNotificationAsync({
    identifier: 'khata-garage-service',
    content: { title, body, data: { link: '/garage' } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when, channelId: 'store_updates' },
  });
  return true;
};

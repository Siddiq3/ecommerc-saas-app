import assert from 'node:assert/strict';
import { cancelKhataRemindersWith, clearDevice, draftOnAuthChange, isKhataReminder } from '../src/lib/signOutCleanup.js';

// Reminders: every khata reminder goes, nothing else, and one failing cancel does not stop the rest.
const scheduled = [
  { identifier: 'khata-due-01PARTY' }, { identifier: 'khata-weekly' }, { identifier: 'khata-due-02PARTY' }, { identifier: 'app-update' },
];
const cancelled = [];
const notifications = {
  getAllScheduledNotificationsAsync: async () => scheduled,
  cancelScheduledNotificationAsync: async (id) => {
    cancelled.push(id);
    if (id === 'khata-due-02PARTY') throw new Error('already fired');
  },
};
await cancelKhataRemindersWith(notifications);
assert.deepEqual(cancelled.sort(), ['khata-due-01PARTY', 'khata-due-02PARTY', 'khata-weekly']);
assert.equal(isKhataReminder({ identifier: 'app-update' }), false);
assert.equal(isKhataReminder(undefined), false);

// Sign-out clears the device in order, even when the server logout and the reminders both fail.
const steps = [];
await clearDevice({
  logout: async () => { steps.push('logout'); throw new Error('offline'); },
  forgetTokens: async () => { steps.push('forgetTokens'); },
  saveBusinessId: async (id) => { steps.push(`saveBusinessId:${id}`); },
  cancelReminders: async () => { steps.push('cancelReminders'); throw new Error('no permission'); },
});
assert.deepEqual(steps, ['logout', 'forgetTokens', 'saveBusinessId:null', 'cancelReminders']);

// Account deletion: no logout call, the same local clean-up.
const deleted = [];
await clearDevice({
  forgetTokens: async () => { deleted.push('forgetTokens'); },
  saveBusinessId: async (id) => { deleted.push(`saveBusinessId:${id}`); },
  cancelReminders: async () => { deleted.push('cancelReminders'); },
});
assert.deepEqual(deleted, ['forgetTokens', 'saveBusinessId:null', 'cancelReminders']);

// The setup draft: kept through signing up (signed out the whole time), wiped on a real sign-out.
const run = (statuses) => {
  let was = false;
  return statuses.map((status) => { const next = draftOnAuthChange(was, status); was = next.wasSignedIn; return next.reset; });
};
assert.deepEqual(run(['loading', 'unauthenticated', 'unauthenticated']), [false, false, false], 'signing up keeps what was typed');
assert.deepEqual(run(['loading', 'authenticated', 'unauthenticated']), [false, false, true], 'signing out wipes it');
assert.deepEqual(run(['authenticated', 'unauthenticated', 'unauthenticated', 'authenticated', 'unauthenticated']),
  [false, true, false, false, true], 'once per sign-out, every time');

console.log('✓ Sign-out: khata reminders cancelled, device cleared even offline, setup draft wiped only on sign-out.');

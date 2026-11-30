/**
 * What signing out (or deleting the account) leaves on this phone for the next person: nothing of the account.
 * Plain functions with their platform pieces passed in, so scripts/verify-sign-out.mjs can check them without a phone.
 */

/** Local reminders that name the account's customers ('khata-due-<partyId>', 'khata-weekly'). */
export const isKhataReminder = (notification) => String(notification?.identifier ?? '').startsWith('khata-');

/** Cancels every khata reminder scheduled on this phone; other notifications are left alone. */
export const cancelKhataRemindersWith = async (notifications) => {
  const scheduled = await notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled.filter(isKhataReminder)
    .map((n) => notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => undefined)));
};

/**
 * Clears this device of the signed-in account, in an order that cannot strand it: the server logout is best
 * effort, and a reminder that fails to cancel never keeps the tokens on the phone.
 */
export const clearDevice = async ({ logout, forgetTokens, saveBusinessId, cancelReminders }) => {
  if (logout) await logout().catch(() => undefined);
  await forgetTokens();
  await saveBusinessId(null);
  await cancelReminders().catch(() => undefined);
};

/**
 * Whether the setup draft must be wiped on this auth change. Only a sign-out (authenticated → unauthenticated):
 * the first setup steps run signed out and must keep what was typed. Returns the new "was signed in" flag too.
 */
export const draftOnAuthChange = (wasSignedIn, status) => {
  if (status === 'authenticated') return { reset: false, wasSignedIn: true };
  if (status === 'unauthenticated' && wasSignedIn) return { reset: true, wasSignedIn: false };
  return { reset: false, wasSignedIn };
};

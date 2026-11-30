/**
 * Whether the signed-in member may see this store's book (bills, khata, expenses, staff wages).
 * The phone keeps the book after sign-out, so the next person to sign in on it must not get the
 * offline copy unless the server would also let them read it (book:read; the staff role has none).
 */
export const canUseBook = (membership) => {
  if (!membership) return false;
  if (Array.isArray(membership.permissions)) return membership.permissions.includes('book:read');
  // An older session shape without permissions: decide by role, as the server does.
  return membership.role === 'owner' || membership.role === 'manager';
};

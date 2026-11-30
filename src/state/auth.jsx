import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as client from '../api/client.js';
import { account as accountApi, auth as authApi, businesses as businessApi } from '../api/endpoints.js';
import { saveBusinessId, getDeviceId } from '../api/storage.js';
import { forgetLocalBooks } from '../lib/localBooks.js';
import { cancelKhataReminders } from '../lib/dueReminders.js';
import { clearDevice } from '../lib/signOutCleanup.js';

/**
 * Session state for the whole app.
 *
 * Holds the signed-in owner and the store they are operating, and nothing else — plan
 * and entitlement live in their own provider, because they refresh on a different
 * schedule and for different reasons.
 */

const AuthContext = createContext(null);

/**
 * Identifies this install to the backend's session list and new-device alerts.
 *
 * The id is generated once and kept locally rather than read from a hardware identifier:
 * a random value tells the backend exactly what it needs (“is this the same install as
 * last time”) while being useless to anyone correlating users across apps.
 */
const deviceInfo = async () => ({
  deviceId: await getDeviceId(),
  deviceName: `${Platform.OS === 'ios' ? 'iPhone' : 'Android'} · StoreFlick`,
});

export const AuthProvider = ({ children }) => {
  // `notice` is a one-off message for the signed-out screens, e.g. that the account was deleted.
  const [state, setState] = useState({ status: 'loading', user: null, businessId: null, notice: null });
  // The stores the signed-in account can see, for erasing their offline books when the account is deleted.
  const userRef = useRef(null);
  userRef.current = state.user;
  const mounted = useRef(true);

  useEffect(() => () => { mounted.current = false; }, []);

  const apply = useCallback((next) => {
    if (mounted.current) setState((prev) => ({ ...prev, ...next }));
  }, []);

  /** Pulls the owner and resolves which store the app is operating. */
  const loadUser = useCallback(async () => {
    const user = await authApi.me();
    // V1 is one store per owner. `/auth/me` already carries the memberships, so this
    // costs nothing; the businesses call is only a fallback for an older token shape.
    let list = user?.businesses ?? [];
    if (!list.length) {
      const page = await businessApi.list().catch(() => null);
      list = page?.items ?? [];
    }
    const businessId = list[0]?.businessId ?? null;
    await saveBusinessId(businessId);
    apply({ status: 'authenticated', user: { ...user, businesses: list }, businessId, notice: null });
    return { user, businessId };
  }, [apply]);

  /* Restore a stored session on cold start. */
  useEffect(() => {
    let cancelled = false;

    (async () => {
      let stored;
      try {
        // hydrate() owns the single SecureStore read for this launch and also returns the
        // saved business id. Reading the same keys twice creates an unnecessary second
        // chance for a transient Android keystore error to look like a signed-out user.
        stored = await client.hydrate();
      } catch (error) {
        if (cancelled) return;
        apply({
          status: 'unauthenticated',
          user: null,
          businessId: null,
          notice: error?.code === 'SESSION_STORAGE_ERROR' ? 'session_restore_failed' : null,
          error,
        });
        return;
      }

      if (!client.hasSession()) {
        if (!cancelled) apply({ status: 'unauthenticated', user: null, businessId: null, notice: null });
        return;
      }

      // Show the last known store immediately so the dashboard can render its skeleton
      // against the right tenant while /auth/me is still in flight.
      if (stored.businessId && !cancelled) apply({ businessId: stored.businessId });

      try {
        await loadUser();
      } catch (error) {
        // A network failure on launch must not log anyone out — only a rejected session
        // does that, and the client has already cleared the tokens in that case.
        if (cancelled) return;
        if (!client.hasSession()) apply({ status: 'unauthenticated', user: null, businessId: null, notice: null });
        else apply({ status: 'authenticated', user: null, error });
      }
    })();

    return () => { cancelled = true; };
  }, [apply, loadUser]);

  /* A refresh token that the backend refuses drops the app straight to the login screen. */
  useEffect(() => {
    client.setUnauthenticatedHandler(() => apply({ status: 'unauthenticated', user: null, businessId: null }));
    return () => client.setUnauthenticatedHandler(null);
  }, [apply]);

  const signIn = useCallback(
    async ({ identifier, password }) => {
      const result = await authApi.login({ identifier, password, ...(await deviceInfo()) });
      await client.setTokens(result.tokens);
      const businessId = result.user?.businesses?.[0]?.businessId ?? null;
      await saveBusinessId(businessId);
      apply({ status: 'authenticated', user: result.user, businessId, notice: null });
      return result;
    },
    [apply],
  );

  // Email codes are off until SES is approved: signing up returns a session, exactly as signing in does.
  // (The feature/email-otp branch goes back to sending a code and verifying it.)
  const signUp = useCallback(
    async (input) => {
      const result = await authApi.signup(input);
      if (result?.tokens) {
        await client.setTokens(result.tokens);
        const businessId = result.user?.businesses?.[0]?.businessId ?? null;
        await saveBusinessId(businessId);
        apply({ status: 'authenticated', user: result.user, businessId, notice: null });
      }
      return result;
    },
    [apply],
  );

  /** Completes email verification; the backend returns a session, so this also signs in. */
  const verifyEmail = useCallback(
    async ({ email, code, purpose = 'email_verification' }) => {
      const result = await authApi.verifyOtp({ email, code, purpose, ...(await deviceInfo()) });
      if (!result?.tokens) return result;

      await client.setTokens(result.tokens);
      const businessId = result.user?.businesses?.[0]?.businessId ?? null;
      await saveBusinessId(businessId);
      apply({ status: 'authenticated', user: result.user, businessId });
      return result;
    },
    [apply],
  );

  const signOut = useCallback(async () => {
    // Best effort: the local session is gone either way, so a failed call must not strand
    // the user on a screen they can no longer use.
    // Reminders name this account's customers; the next person on this phone must not get them.
    await clearDevice({ logout: authApi.logout, forgetTokens: client.forgetTokens, saveBusinessId, cancelReminders: cancelKhataReminders });
    apply({ status: 'unauthenticated', user: null, businessId: null, notice: null });
  }, [apply]);

  /**
   * Deletes the signed-in account on the server, then forgets everything this device held
   * for it: tokens, the saved store id and the in-memory session. The server has already
   * ended every session, so there is nothing to log out of.
   *
   * A 401 means the server no longer accepts this session — the account is already gone,
   * or the session was ended elsewhere. The client has cleared the tokens by then, and the
   * signed-out screen says honestly that we could not confirm the deletion. Any other
   * failure (offline, server error) throws, and the account and session are untouched.
   */
  const deleteAccount = useCallback(async () => {
    let notice = 'account_deleted';
    try {
      await accountApi.remove();
    } catch (error) {
      if (error?.status !== 401) throw error;
      notice = 'account_delete_unconfirmed';
    }
    const stores = (userRef.current?.businesses ?? []).map((b) => b.businessId);
    // The server has already ended every session, so there is no logout call.
    await clearDevice({ forgetTokens: client.forgetTokens, saveBusinessId, cancelReminders: cancelKhataReminders });
    apply({ status: 'unauthenticated', user: null, businessId: null, notice });
    // The account's data is gone from the server; the offline copy of its books goes from this phone too.
    if (notice === 'account_deleted') forgetLocalBooks(stores).catch(() => undefined);
    return notice;
  }, [apply]);

  const clearNotice = useCallback(() => apply({ notice: null }), [apply]);

  /** Called after store creation, and whenever the profile changes. */
  const refreshUser = useCallback(async () => loadUser().catch(() => undefined), [loadUser]);

  const value = useMemo(
    () => ({
      ...state,
      isAuthenticated: state.status === 'authenticated',
      isLoading: state.status === 'loading',
      business: state.user?.businesses?.find((b) => b.businessId === state.businessId) ?? state.user?.businesses?.[0],
      signIn,
      signUp,
      signOut,
      deleteAccount,
      clearNotice,
      verifyEmail,
      refreshUser,
    }),
    [state, signIn, signUp, signOut, deleteAccount, clearNotice, verifyEmail, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
};

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './auth.jsx';
import { draftOnAuthChange } from '../lib/signOutCleanup.js';

/**
 * Everything the merchant has told us during setup, held above the navigator.
 *
 * Setup is a stack of separate screens, and going back pops one off — so answers cannot live
 * in a screen's own state or they would vanish the moment it unmounted. They live here
 * instead, which is what makes "back" show exactly what was typed. It sits in the root
 * layout rather than inside the onboarding group because the first two steps (account and
 * code) belong to the auth group.
 *
 * In memory only. The password is in here until the account is verified, and nothing in
 * this object is worth writing to disk: a killed app restarts setup at the first question
 * the server does not already know the answer to.
 */

const initial = {
  account: { name: '', email: '', phone: '', password: '', confirm: '', agreed: false },
  /**
   * A fingerprint of the account values already sent to the API. Going back from the code
   * screen and pressing Continue again must not sign up the same person twice — the server
   * would answer "email already registered" to a request that only needed to move forward.
   */
  submittedAccount: null,
  /** 'store' (website + khata, trial then a plan), 'books' (bills, khata and expenses only, free) or 'agri'
   *  (a fertilizer shop's GST billing: no website, trial then a plan). */
  usage: null,
  categoryId: null,
  /** Which of STORE_STYLES the storefront is built in. Pre-picked so step 4 opens on a
   *  living preview rather than an empty screen; Continue is still the merchant's. */
  styleId: 'modern',
  business: { name: '', slug: '', slugEdited: false, phone: '', address: '', city: '', state: '', pincode: '' },
  /** Local stores (Food & Grocery) only: setup's delivery answers, seeded from the pincode on first visit. */
  delivery: null,
  /** Local stores only. Off by default: fresh produce is rarely returnable; the owner turns it on. */
  returns: { returnsAllowed: false, returnWindowDays: '1' },
  /**
   * Progress of the create call, kept here so the creation screen can be retried without
   * repeating what already succeeded. `POST /businesses` is not repeatable — a second call
   * is refused because the owner already has a store.
   */
  /** The optional punch card: `on` once the owner turns it on; skipping leaves it off. `tried` shows the errors. */
  loyalty: { on: false, tried: false, target: '10', rewardText: '' },
  created: { business: null, contactSaved: false, deliverySaved: false, loyaltySaved: false, themeSaved: false },
};

const OnboardingContext = createContext(null);

export const OnboardingProvider = ({ children }) => {
  const [draft, setDraft] = useState(initial);

  /** Merges `patch` into one section of the draft (or replaces a scalar key). */
  const update = useCallback((key, patch) => {
    setDraft((prev) => ({
      ...prev,
      [key]: patch !== null && typeof patch === 'object' && !Array.isArray(patch) && typeof prev[key] === 'object' && prev[key] !== null
        ? { ...prev[key], ...patch }
        : patch,
    }));
  }, []);

  const reset = useCallback(() => setDraft(initial), []);

  // Signing out ends this person's setup: the next one on this phone must not see their name, email,
  // phone or store details prefilled. Only a sign-out (authenticated → not): setup's first steps run signed out.
  const { status } = useAuth();
  const wasSignedIn = useRef(false);
  useEffect(() => {
    const next = draftOnAuthChange(wasSignedIn.current, status);
    wasSignedIn.current = next.wasSignedIn;
    if (next.reset) reset();
  }, [status, reset]);

  const value = useMemo(() => ({ draft, update, reset }), [draft, update, reset]);
  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
};

export const useOnboarding = () => {
  const ctx = useContext(OnboardingContext);
  if (!ctx) throw new Error('useOnboarding must be used inside <OnboardingProvider>');
  return ctx;
};

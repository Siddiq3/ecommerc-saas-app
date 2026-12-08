import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { isEntitled } from '@storeflick/shared';
import { businesses, subscription } from '../api/endpoints.js';
import { readShopPlan, saveShopPlan } from '../api/storage.js';
import { setAdsOff } from '../lib/ads.js';
import { useAuth } from './auth.jsx';

/**
 * Subscription state: what the merchant's account is entitled to, as the server says.
 *
 * ────────────────────────────────────────────────────────────────────────────
 *  GOOGLE PLAY POLICY BOUNDARY — read before adding anything to this file.
 *
 *  This app is consumption-only. It reads the plan status from our API and shows it; it
 *  never sells, prices, starts or manages a subscription, and never sends the merchant
 *  anywhere to do so — no plan picker, no checkout link, no billing handoff, no return
 *  deep link from a checkout. Signing up for a plan happens on the website, on its own;
 *  the app notices the new status on its next check.
 *
 *  Never add to this app: a payment SDK, `react-native-webview`, `WebView`, a purchase
 *  button or link, a price, or any call to an endpoint that creates an order or a
 *  subscription. `npm run verify:compliance` checks for these.
 * ────────────────────────────────────────────────────────────────────────────
 */

const PlanContext = createContext(null);

/** Background poll, so a status that changes mid-session is noticed without a restart. */
const POLL_INTERVAL_MS = 5 * 60 * 1000;

export const PlanProvider = ({ children }) => {
  const { isAuthenticated, businessId } = useAuth();
  const [serverStatus, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [cached, setCached] = useState(null);
  const [cacheReadyFor, setCacheReadyFor] = useState(undefined);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let live = true;
    readShopPlan(businessId).then((value) => {
      if (live) { setCached(value); setCacheReadyFor(businessId); }
    });
    return () => { live = false; };
  }, [businessId]);

  const current = serverStatus && serverStatus.businessId === businessId ? serverStatus : null;
  const saved = cached && cached.businessId === businessId ? cached : null;
  const status = current ?? (saved?.plan_status ? saved : null);
  const usage = current?.usage ?? saved?.usage;
  // A fertilizer shop or a garage bills offline: the phone itself stops new bills when the paid time runs out.
  const deadline = usage === 'agri' || usage === 'garage'
    ? Date.parse(status?.offlineAccessEndsAt ?? (status?.plan_status === 'trial_active' ? status.trialEndsAt : ''))
    : NaN;
  useEffect(() => {
    if (!Number.isFinite(deadline) || deadline <= now) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(Math.max(1, deadline - Date.now()), 2_147_000_000));
    return () => clearTimeout(timer);
  }, [deadline, now]);

  useEffect(() => {
    if (current?.usage) saveShopPlan(current);
  }, [current]);

  // A garage pays for an ad-free app: no banner or full-screen ad anywhere while it is the open shop.
  useEffect(() => { setAdsOff(usage === 'garage'); }, [usage]);

  const mounted = useRef(true);
  const lastFetch = useRef(0);
  const requestVersion = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(
    async ({ silent = true } = {}) => {
      if (!isAuthenticated) return null;
      const version = ++requestVersion.current;
      if (!silent) setLoading(true);

      try {
        const next = await subscription.status();
        lastFetch.current = Date.now();
        if (mounted.current && version === requestVersion.current) {
          setStatus(next);
          setError(null);
        }
        return next;
      } catch (err) {
        // A failed status check must never lock a paying merchant out of their store, so
        // the last known status stands and the error is only surfaced if we have nothing.
        if (mounted.current && version === requestVersion.current) setError(err);
        return null;
      } finally {
        if (mounted.current && version === requestVersion.current) setLoading(false);
      }
    },
    [isAuthenticated],
  );

  /* Initial load and reset on sign-out. */
  useEffect(() => {
    if (!isAuthenticated) {
      requestVersion.current++;
      setStatus(null);
      setLoading(false);
      return;
    }
    refresh({ silent: false });
  }, [businessId, isAuthenticated, refresh]);

  /* Re-check when the app comes back to the foreground. */
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active' || !isAuthenticated) return;
      setNow(Date.now());
      // Cheap guard against the rapid background/foreground churn of a permission dialog.
      if (Date.now() - lastFetch.current > 10_000) refresh();
    });
    return () => sub.remove();
  }, [isAuthenticated, refresh]);

  /* Slow background poll, so a plan that lapses mid-session is noticed without a restart. */
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const timer = setInterval(() => refresh(), POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isAuthenticated, refresh]);

  /** Turns the online store off ('books') or on ('store'); the answer is the new status, shown at once. */
  const setUsage = useCallback(async (usage) => {
    const next = await businesses.setUsage(businessId, usage);
    ++requestVersion.current;
    if (mounted.current) setStatus(next);
    refresh();
    return next;
  }, [businessId, refresh]);

  const value = useMemo(() => {
    const expired = Number.isFinite(deadline) && deadline <= Math.max(now, Date.now());
    const planStatus = expired ? 'trial_expired' : status?.plan_status ?? null;
    return {
      status,
      planStatus,
      modePending: !usage && (loading || cacheReadyFor !== businessId),
      loading,
      error: status ? null : error,
      /** Null until the first successful load, so screens can hold rather than flash the lock. */
      entitled: planStatus === null ? null : isEntitled(planStatus),
      needsOnboarding: Boolean(status?.needsOnboarding),
      /** No online store: khata only ('books'), a fertilizer shop ('agri') or a garage. Hides orders, the storefront and Instagram. */
      books: ['books', 'agri', 'garage'].includes(usage),
      /** Khata only: bills, khata and expenses, free and never locked. */
      free: usage === 'books',
      /** A fertilizer, seed and pesticide shop: GST billing with batches, licences and reports; a trial, then a plan. */
      agri: usage === 'agri',
      /** A bike or car garage: job bills with parts and labour, the vehicle, estimates and service reminders; paid, no ads. */
      garage: usage === 'garage',
      /** No online store but paid for (a trial, then a plan): a fertilizer shop or a garage. */
      paidBooks: usage === 'agri' || usage === 'garage',
      /** No ads anywhere: what a garage's plan pays for. */
      adFree: usage === 'garage',
      refresh,
      setUsage,
    };
  }, [status, deadline, now, loading, error, refresh, setUsage, usage, cacheReadyFor, businessId]);

  return <PlanContext.Provider value={value}>{children}</PlanContext.Provider>;
};

export const usePlan = () => {
  const ctx = useContext(PlanContext);
  if (!ctx) throw new Error('usePlan must be used inside <PlanProvider>');
  return ctx;
};

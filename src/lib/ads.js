import { Platform } from 'react-native';
import mobileAds, { AdEventType, AdsConsent, InterstitialAd, TestIds } from 'react-native-google-mobile-ads';

/**
 * AdMob for the bill book: one banner unit (every size) and one interstitial unit.
 *
 * Development builds always get Google's test ads: loading or tapping our own live ads can get the AdMob account
 * suspended. iOS has no AdMob app yet, so release builds there show nothing.
 */
const live = (android) => (__DEV__ ? null : Platform.select({ android, ios: null }));
export const BANNER_UNIT = __DEV__ ? TestIds.BANNER : live('ca-app-pub-2818388282601075/1515891407');
const INTERSTITIAL_UNIT = __DEV__ ? TestIds.INTERSTITIAL : live('ca-app-pub-2818388282601075/7156899197');

// Once per app run: the consent form only appears where the law needs it (EEA/UK), then the SDK starts.
let ready;
export const adsReady = () => (ready ??= AdsConsent.gatherConsent()
  .catch(() => null)
  .then(() => AdsConsent.getConsentInfo())
  .then((info) => (info.canRequestAds ? mobileAds().initialize().then(() => true) : false))
  .catch(() => false));

// A garage's plan is ad-free (set by src/state/plan.jsx from the open shop's usage).
let off = false;
export const setAdsOff = (value) => { off = Boolean(value); if (off) interstitial = null; };
export const adsOff = () => off;

/** Full-screen ads at most this often, so a busy counter is not interrupted. */
const INTERSTITIAL_GAP_MS = 10 * 60 * 1000;
// ponytail: the gap is kept in memory, so a restarted app may show one sooner; persist it if that matters.
let lastShown = 0;
let interstitial = null;

/** Loads a full-screen ad in the background, so it is ready by the time the screen is left. Safe to call often. */
export const prepareInterstitial = () => {
  if (!INTERSTITIAL_UNIT || interstitial || off) return;
  adsReady().then((ok) => {
    if (!ok || interstitial) return;
    const ad = InterstitialAd.createForAdRequest(INTERSTITIAL_UNIT);
    ad.addAdEventListener(AdEventType.CLOSED, () => { interstitial = null; });
    ad.addAdEventListener(AdEventType.ERROR, () => { interstitial = null; });
    interstitial = ad;
    ad.load();
  });
};

/**
 * Shows the full-screen ad at a natural break (closing a saved bill, leaving reports), only if one is already
 * loaded and none showed in the last 10 minutes. Never waits for an ad: no ad ready means no interruption.
 */
export const showInterstitial = (now = Date.now()) => {
  if (off || !interstitial?.loaded || now - lastShown < INTERSTITIAL_GAP_MS) return false;
  lastShown = now;
  interstitial.show().catch(() => { interstitial = null; });
  return true;
};

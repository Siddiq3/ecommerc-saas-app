import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import mobileAds, { AdsConsent, BannerAd, BannerAdSize, TestIds } from 'react-native-google-mobile-ads';
import { space } from '../theme.js';

/**
 * One AdMob ad at the end of a list screen (day book, khata), sized to the empty space below the content:
 * a 300×250 medium rectangle when it fits above the bottom buttons, otherwise a small adaptive banner.
 *
 * Placed in the scrolling content, never in a footer or beside Save/Bill buttons: AdMob treats ads next to
 * controls as encouraging accidental taps.
 */
// Development builds always get Google's test ad: loading or tapping our own live ads can get the AdMob account
// suspended. One banner unit serves every size. iOS has no AdMob app yet, so release builds there show nothing.
const UNIT_ID = __DEV__ ? TestIds.BANNER : Platform.select({ android: 'ca-app-pub-2818388282601075/1515891407', ios: null });

const MREC_HEIGHT = 250;
/** Room the screen's bottom buttons (day book footer, khata's floating Add button) take, above the gesture bar. */
const BOTTOM_CONTROLS = 88;

// Once per app run: the consent form only appears where the law needs it (EEA/UK), then the SDK starts.
let ready;
const adsReady = () => (ready ??= AdsConsent.gatherConsent()
  .catch(() => null)
  .then(() => AdsConsent.getConsentInfo())
  .then((info) => (info.canRequestAds ? mobileAds().initialize().then(() => true) : false))
  .catch(() => false));

export const AdBanner = () => {
  const [canShow, setCanShow] = useState(false);
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState(null);
  const slot = useRef(null);
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    let live = true;
    adsReady().then((ok) => live && setCanShow(ok));
    return () => { live = false; };
  }, []);

  // Decided once, so the ad is not reloaded every time the list above it changes.
  const measure = useCallback(() => {
    if (!canShow || size || !slot.current) return;
    slot.current.measureInWindow((_x, top) => {
      const free = windowHeight - top - insets.bottom - BOTTOM_CONTROLS - space.xl;
      setSize(free >= MREC_HEIGHT ? BannerAdSize.MEDIUM_RECTANGLE : BannerAdSize.ANCHORED_ADAPTIVE_BANNER);
    });
  }, [canShow, size, windowHeight, insets.bottom]);
  useEffect(measure, [measure]);

  // No space is kept for an ad that is not there: offline, no fill, or no consent.
  if (!UNIT_ID || !canShow || failed) return null;
  return (
    <View ref={slot} onLayout={measure} style={styles.slot}>
      {size ? <BannerAd unitId={UNIT_ID} size={size} onAdFailedToLoad={() => setFailed(true)} /> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  slot: { alignItems: 'center', marginTop: space.xl },
});

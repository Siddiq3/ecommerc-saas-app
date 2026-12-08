import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BannerAd, BannerAdSize } from 'react-native-google-mobile-ads';
import { BANNER_UNIT as UNIT_ID, adsReady } from '../lib/ads.js';
import { usePlan } from '../state/plan.jsx';
import { space } from '../theme.js';

/**
 * One AdMob ad at the end of a screen (home, day book, khata), sized to the empty space below the content:
 * a 300×250 medium rectangle when it fits above the bottom buttons, otherwise a small adaptive banner.
 *
 * Placed in the scrolling content, never in a footer or beside Save/Bill buttons: AdMob treats ads next to
 * controls as encouraging accidental taps.
 */
const MREC_HEIGHT = 250;
/** Room the screen's bottom buttons (day book footer, khata's floating Add button) take, above the gesture bar. */
const BOTTOM_CONTROLS = 88;

/** `bottomControls`: what covers the bottom of this screen instead, such as the tab bar on home. */
export const AdBanner = ({ bottomControls = BOTTOM_CONTROLS }) => {
  const [canShow, setCanShow] = useState(false);
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState(null);
  const slot = useRef(null);
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { adFree } = usePlan();

  useEffect(() => {
    if (adFree) return undefined;
    let live = true;
    adsReady().then((ok) => live && setCanShow(ok));
    return () => { live = false; };
  }, [adFree]);

  // Decided once, so the ad is not reloaded every time the list above it changes.
  const measure = useCallback(() => {
    if (!canShow || size || !slot.current) return;
    slot.current.measureInWindow((_x, top) => {
      const free = windowHeight - top - insets.bottom - bottomControls - space.xl;
      setSize(free >= MREC_HEIGHT ? BannerAdSize.MEDIUM_RECTANGLE : BannerAdSize.ANCHORED_ADAPTIVE_BANNER);
    });
  }, [canShow, size, windowHeight, insets.bottom, bottomControls]);
  useEffect(measure, [measure]);

  // No space is kept for an ad that is not there: offline, no fill, or no consent.
  if (adFree || !UNIT_ID || !canShow || failed) return null;
  return (
    <View ref={slot} onLayout={measure} style={styles.slot}>
      {size ? <BannerAd unitId={UNIT_ID} size={size} onAdFailedToLoad={() => setFailed(true)} /> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  slot: { alignItems: 'center', marginTop: space.xl },
});

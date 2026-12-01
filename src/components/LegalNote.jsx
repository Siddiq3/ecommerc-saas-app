import { StyleSheet, Text } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { WEB_URL } from '../lib/help.js';
import { Checkbox } from './ui.jsx';
import { colors, fonts, space, type } from '../theme.js';

/**
 * "By continuing, you agree to…" — consent by continuing, with the two documents one tap
 * away. Shown under the button that actually creates the account, so the agreement sits at
 * the moment it is given rather than behind a checkbox.
 */

const open = (page) => WebBrowser.openBrowserAsync(`${WEB_URL}/legal/${page}`).catch(() => undefined);

export const LegalNote = () => (
  <Text style={styles.note}>
    By continuing, you agree to StoreFlick&apos;s{'\n'}
    <Text style={styles.link} onPress={() => open('terms')}>Terms</Text>
    {' '}&amp;{' '}
    <Text style={styles.link} onPress={() => open('privacy')}>Privacy Policy</Text>
  </Text>
);

const styles = StyleSheet.create({
  note: { ...type.caption, textAlign: 'center', color: colors.ink500, lineHeight: 19, paddingHorizontal: space.lg },
  link: { fontFamily: fonts.semibold, color: colors.ink700, textDecorationLine: 'underline' },
});

/**
 * The explicit agreement on the screen that creates the account: an unticked box the owner must tick, with both
 * documents a tap away. Tapping a link opens it without ticking the box.
 */
export const LegalConsent = ({ checked, onChange }) => (
  <Checkbox checked={checked} onChange={onChange}>
    I have read and agree to StoreFlick&apos;s{' '}
    <Text style={styles.link} onPress={() => open('terms')} accessibilityRole="link">Terms of Service</Text>
    {' '}and{' '}
    <Text style={styles.link} onPress={() => open('privacy')} accessibilityRole="link">Privacy Policy</Text>
  </Checkbox>
);

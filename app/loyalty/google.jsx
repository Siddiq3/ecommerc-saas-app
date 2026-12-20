import { Linking, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '../../src/components/Screen.jsx';
import { Body, Button, Caption, Heading, Touchable } from '../../src/components/ui.jsx';
import { useToast } from '../../src/components/Toast.jsx';
import { useAuth } from '../../src/state/auth.jsx';
import { useT } from '../../src/state/locale.jsx';
import { colors, space } from '../../src/theme.js';

/**
 * For a shop not on Google yet: the owner makes their own Google Business Profile (only they can, from their own
 * Google account), with the shop's details ready to copy, then pastes its review link into the punch card.
 */

const CREATE_URL = 'https://business.google.com/create';

// Google's own category names, in English: the owner pastes one into Google's category box.
const GOOGLE_CATEGORY = {
  fashion: 'Clothing store',
  grocery: 'Grocery store',
  electronics: 'Electronics store',
  beauty: 'Cosmetics store',
  home: 'Home goods store',
  food: 'Food products supplier',
  jewellery: 'Jewelry store',
  sports: 'Sporting goods store',
  books: 'Book store',
  handmade: 'Gift shop',
  restaurant: 'Restaurant',
  agri: 'Fertilizer supplier',
  pharmacy: 'Pharmacy',
};

const CopyLine = ({ label, value, onCopy }) => (
  <Touchable onPress={() => onCopy(value)} accessibilityLabel={`${label}: ${value}`} style={styles.copyLine}>
    <View style={styles.grow}>
      <Caption>{label}</Caption>
      <Body selectable>{value}</Body>
    </View>
    <Ionicons name="copy-outline" size={18} color={colors.accent700} />
  </Touchable>
);

const Step = ({ n, title, children }) => (
  <View style={styles.step}>
    <Heading>{`${n}. ${title}`}</Heading>
    <View style={styles.stepBody}>{children}</View>
  </View>
);

export default function GoogleSetup() {
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const { business } = useAuth();
  const contact = business?.contact ?? {};

  const address = [contact.addressLine, contact.city, contact.state, contact.pincode].filter(Boolean).join(', ');
  const details = [
    [t('Shop name'), business?.name],
    [t('Category'), GOOGLE_CATEGORY[business?.category]],
    [t('Address'), address],
    [t('Phone'), contact.phone],
  ].filter(([, value]) => value);

  const copy = async (value) => {
    await Clipboard.setStringAsync(value);
    toast.success(t('Copied'));
  };

  return (
    <Screen>
      <Body>{t('Free. Customers find your shop on Google Maps, and you get a link for Google reviews.')}</Body>

      <Step n={1} title={t('Create your Google profile')}>
        <Caption>{t('Tap a detail to copy it, then paste it into Google.')}</Caption>
        {details.map(([label, value]) => <CopyLine key={label} label={label} value={value} onCopy={copy} />)}
        {!address ? (
          <Touchable onPress={() => router.push('/settings/store')} style={styles.link}>
            <Caption style={styles.linkText}>{t('Add your shop address in Store details first.')}</Caption>
          </Touchable>
        ) : null}
        <Button title={t('Open Google Business Profile')} onPress={() => Linking.openURL(CREATE_URL)} />
      </Step>

      <Step n={2} title={t('Google checks your shop')}>
        <Caption>{t('Google asks you to prove the shop is real, usually with a short video of your shop board and counter. It can take a few days.')}</Caption>
      </Step>

      <Step n={3} title={t('Get your review link')}>
        <Caption>{t('When Google approves it, open your profile, tap “Ask for reviews”, copy the link and paste it in your punch card settings.')}</Caption>
        <Button title={t('Back to punch card')} variant="secondary" onPress={() => router.back()} />
      </Step>
    </Screen>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  step: { marginTop: space.lg },
  stepBody: { marginTop: space.sm, gap: space.sm },
  copyLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.canvas,
    borderRadius: 10,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  link: { paddingVertical: space.xs },
  linkText: { color: colors.accent700 },
});

import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '../../src/components/Screen.jsx';
import { Alert, Body, Button, Caption, Field, Row, Touchable } from '../../src/components/ui.jsx';
import { SkeletonScreen } from '../../src/components/Skeleton.jsx';
import { PunchCardFace } from '../../src/components/loyalty.jsx';
import { useToast } from '../../src/components/Toast.jsx';
import { useAuth } from '../../src/state/auth.jsx';
import { useT } from '../../src/state/locale.jsx';
import { useAction, useAsync } from '../../src/lib/useAsync.js';
import { loyalty } from '../../src/api/endpoints.js';
import { colors, radius, space } from '../../src/theme.js';

/**
 * Set up or edit the shop's punch card. The server checks every value again (and says which field is wrong);
 * the ranges here only stop an obvious typo before it travels.
 */

const COLOURS = ['#e2511e', '#7c3f1d', '#15803d', '#1d4ed8', '#7e22ce', '#be123c', '#101014'];

const NUMBERS = {
  target: [3, 20, 'Punches needed'],
  cooldownHours: [1, 168, 'Hours between punches'],
  cardValidityDays: [7, 730, 'Card valid for (days)'],
  rewardValidityDays: [1, 365, 'Reward valid for (days)'],
};

export default function LoyaltySetup() {
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const { businessId, business } = useAuth();
  const { data, loading } = useAsync(() => loyalty.overview(businessId), [businessId]);
  const existing = data?.program;
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (loading || form) return;
    setForm({
      name: existing?.name ?? t('Loyalty card'),
      rewardText: existing?.rewardText ?? '',
      ruleText: existing?.ruleText ?? '',
      target: String(existing?.target ?? 10),
      cooldownHours: String(existing?.cooldownHours ?? 12),
      cardValidityDays: String(existing?.cardValidityDays ?? 180),
      rewardValidityDays: String(existing?.rewardValidityDays ?? 30),
      colour: existing?.colour ?? COLOURS[0],
      googleReviewUrl: existing?.googleReviewUrl ?? '',
    });
  }, [loading, existing, form, t]);

  const save = useAction(async (input) => (existing
    ? loyalty.update(businessId, existing.programId, input)
    : loyalty.create(businessId, input)));

  if (!form) return <SkeletonScreen />;
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async () => {
    const found = {};
    const numbers = {};
    for (const [key, [min, max, label]] of Object.entries(NUMBERS)) {
      const n = Number(form[key]);
      if (!Number.isInteger(n) || n < min || n > max) found[key] = t('{label}: {min} to {max}', { label: t(label), min, max });
      numbers[key] = n;
    }
    if (form.rewardText.trim().length < 2) found.rewardText = t('Write the reward, e.g. 1 free coffee');
    if (form.name.trim().length < 2) found.name = t('Give the card a name');
    setErrors(found);
    if (Object.keys(found).length) return;

    try {
      await save.run({
        name: form.name.trim(),
        rewardText: form.rewardText.trim(),
        ruleText: form.ruleText.trim(),
        colour: form.colour,
        googleReviewUrl: form.googleReviewUrl.trim(),
        ...numbers,
      });
      toast.success(existing ? t('Punch card updated') : t('Punch card is live'));
      router.back();
    } catch (e) {
      setErrors(e.fieldErrors ?? {});
    }
  };

  // The preview keeps a sensible card while a number is half typed.
  const shownTarget = Math.min(20, Math.max(3, Number.parseInt(form.target, 10) || 10));
  return (
    <Screen>
      <PunchCardFace
        shopName={business?.name ?? ''}
        name={form.name.trim() || t('Loyalty card')}
        target={shownTarget}
        rewardText={form.rewardText.trim() || t('1 free coffee, or ₹100 off')}
        colour={form.colour}
      />
      <View style={styles.previewGap} />
      <Field label={t('Reward')} value={form.rewardText} onChangeText={set('rewardText')} placeholder={t('1 free coffee, or ₹100 off')} error={errors.rewardText} />
      <Field label={t(NUMBERS.target[2])} value={form.target} onChangeText={set('target')} keyboardType="number-pad" voice={false} latin error={errors.target} hint={t('Customers get one punch per visit.')} />
      <Field label={t('Card name')} value={form.name} onChangeText={set('name')} error={errors.name} />
      <Field label={t('Rule (optional)')} value={form.ruleText} onChangeText={set('ruleText')} placeholder={t('One punch per bill above ₹100')} error={errors.ruleText} />
      <Field
        label={t('Google review link (optional)')} value={form.googleReviewUrl} onChangeText={set('googleReviewUrl')}
        placeholder="https://g.page/r/…/review" keyboardType="url" autoCapitalize="none" voice={false} latin
        hint={t('In Google Business Profile, tap “Ask for reviews” and copy the link. Customers see a “Review us on Google” button on their card.')}
        error={errors.googleReviewUrl}
      />
      {!form.googleReviewUrl.trim() ? (
        <Touchable onPress={() => router.push('/loyalty/google')} style={styles.googleLink}>
          <Caption style={styles.googleLinkText}>{t('Not on Google yet? Set it up')}</Caption>
        </Touchable>
      ) : null}
      <Row gap={space.md}>
        <View style={styles.half}>
          <Field label={t(NUMBERS.cooldownHours[2])} value={form.cooldownHours} onChangeText={set('cooldownHours')} keyboardType="number-pad" voice={false} latin error={errors.cooldownHours} />
        </View>
        <View style={styles.half}>
          <Field label={t(NUMBERS.rewardValidityDays[2])} value={form.rewardValidityDays} onChangeText={set('rewardValidityDays')} keyboardType="number-pad" voice={false} latin error={errors.rewardValidityDays} />
        </View>
      </Row>
      <Field label={t(NUMBERS.cardValidityDays[2])} value={form.cardValidityDays} onChangeText={set('cardValidityDays')} keyboardType="number-pad" voice={false} latin error={errors.cardValidityDays} />

      <Body strong style={styles.label}>{t('Card colour')}</Body>
      <Row gap={space.sm} style={styles.swatches}>
        {COLOURS.map((c) => (
          <Touchable
            key={c}
            onPress={() => set('colour')(c)}
            accessibilityLabel={c}
            accessibilityState={{ selected: form.colour === c }}
            style={[styles.swatch, { backgroundColor: c }, form.colour === c && { borderWidth: 3, borderColor: colors.surface, boxShadow: `0 0 0 2px ${c}` }]}
          >
            {form.colour === c ? <Ionicons name="checkmark" size={18} color="#ffffff" /> : null}
          </Touchable>
        ))}
      </Row>

      {existing ? <Caption style={styles.note}>{t('Changes to punches or reward apply to new cards. Cards customers already hold keep their terms.')}</Caption> : null}
      {save.error && !Object.keys(save.error.fieldErrors ?? {}).length ? <Alert message={save.error.message} /> : null}
      <Button title={existing ? t('Save') : t('Start punch card')} onPress={submit} loading={save.pending} style={styles.save} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  googleLink: { marginTop: -space.sm, marginBottom: space.md, alignSelf: 'flex-start', paddingVertical: space.xs },
  googleLinkText: { color: colors.accent700, fontWeight: '600' },
  half: { flex: 1 },
  previewGap: { height: space.xl },
  label: { marginTop: space.md },
  swatches: { flexWrap: 'wrap', marginTop: space.sm },
  swatch: { width: 40, height: 40, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  note: { marginTop: space.lg },
  save: { marginTop: space.xl },
});

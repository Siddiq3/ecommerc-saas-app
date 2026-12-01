import { useEffect, useState } from 'react';
import { Alert as RNAlert, Platform, StyleSheet, View } from 'react-native';
import { useNavigation } from 'expo-router';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { fssaiNumber, openingHoursSchema } from '@storeflick/validation';
import { Screen } from '../../src/components/Screen.jsx';
import { Sheet } from '../../src/components/Sheet.jsx';
import { Alert, Body, Button, Caption, Card, Divider, ErrorState, Field, Heading, Row, Toggle, Touchable } from '../../src/components/ui.jsx';
import { SkeletonCard } from '../../src/components/Skeleton.jsx';
import { useToast } from '../../src/components/Toast.jsx';
import { useAuth } from '../../src/state/auth.jsx';
import { useT } from '../../src/state/locale.jsx';
import { useAction, useAsync } from '../../src/lib/useAsync.js';
import { businesses as businessesApi, storeSettings } from '../../src/api/endpoints.js';
import {
  DAY_LABELS, WEEK_ORDER, addSlot, defaultHours, copyToAllDays, dateToTime, paiseToRupees, readHours, removeSlot, rupeesToPaise,
  setDayOpen, setSlotTime, timeLabel, timeToDate,
} from '../../src/lib/restaurant.js';
import { colors, radius, space } from '../../src/theme.js';

/**
 * Restaurant: the FSSAI number (orders open only once it is saved), the week's opening hours, and the packaging
 * charge and minimum order the website adds. Saved together, so what is on screen is what customers get.
 */
export default function RestaurantSettings() {
  const t = useT();
  const toast = useToast();
  const navigation = useNavigation();
  const { businessId, refreshUser } = useAuth();

  const { data, error, loading, reload } = useAsync(async () => {
    if (!businessId) return null;
    const [business, settings] = await Promise.all([businessesApi.get(businessId), storeSettings.get(businessId)]);
    return { business: business.business ?? business, settings: settings.settings ?? settings };
  }, [businessId]);

  const [form, setForm] = useState(null);
  const [baseline, setBaseline] = useState(null);
  const [errors, setErrors] = useState({});
  const [picking, setPicking] = useState(null); // { day, index, which }

  useEffect(() => {
    if (!data || form) return;
    const next = {
      fssai: data.business?.fssai ?? '',
      hours: readHours(data.settings?.openingHours),
      packaging: paiseToRupees(data.settings?.packagingFee),
      minimum: paiseToRupees(data.settings?.minOrderValue),
    };
    setForm(next);
    setBaseline(JSON.stringify(next));
  }, [data, form]);

  const dirty = Boolean(form) && JSON.stringify(form) !== baseline;
  useEffect(() => {
    navigation.setOptions?.({ gestureEnabled: !dirty });
    if (!dirty) return undefined;
    return navigation.addListener('beforeRemove', (event) => {
      event.preventDefault();
      RNAlert.alert(t('Discard your changes?'), t('Your restaurant settings have not been saved.'), [
        { text: t('Keep editing'), style: 'cancel' },
        { text: t('Discard'), style: 'destructive', onPress: () => navigation.dispatch(event.data.action) },
      ]);
    });
  }, [dirty, navigation, t]);

  const { run: save, pending: saving, error: saveError } = useAction(async () => {
    const problems = {};
    const fssai = form.fssai.replace(/\s/g, '');
    if (fssai && !fssaiNumber.safeParse(fssai).success) problems.fssai = t('FSSAI number is 14 digits');
    const packagingFee = rupeesToPaise(form.packaging);
    const minOrderValue = rupeesToPaise(form.minimum);
    if (packagingFee === null) problems.packaging = t('Enter an amount in rupees');
    if (minOrderValue === null) problems.minimum = t('Enter an amount in rupees');
    const hours = openingHoursSchema.safeParse(form.hours);
    if (!hours.success) problems.hours = t(hours.error.issues[0]?.message ?? 'Check the opening hours');
    setErrors(problems);
    if (Object.keys(problems).length) return;

    await businessesApi.update(businessId, { fssai });
    await storeSettings.update(businessId, { openingHours: hours.data, packagingFee, minOrderValue });
    setBaseline(JSON.stringify({ ...form, fssai }));
    setForm((f) => ({ ...f, fssai }));
    refreshUser();
    toast.success(t('Restaurant settings saved'));
  });

  if (loading && !form) return <Screen><SkeletonCard lines={3} /></Screen>;
  if (error && !form) return <ErrorState error={error} onRetry={reload} />;
  if (!form) return null;

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const hours = form.hours;
  const setHours = (next) => { setForm((f) => ({ ...f, hours: next })); if (errors.hours) setErrors((e) => ({ ...e, hours: undefined })); };
  const pickedSlot = picking ? hours.days[picking.day][picking.index] : null;
  const applyTime = (date) => { if (picking && date) setHours(setSlotTime(hours, picking.day, picking.index, picking.which, dateToTime(date))); };

  return (
    <Screen footer={<Button title={t('Save restaurant settings')} size="lg" loading={saving} disabled={!dirty} onPress={save} />}>
      {saveError ? <Alert message={saveError.message} /> : null}

      <Heading>{t('FSSAI licence')}</Heading>
      <Caption style={styles.lead}>{t('Required by law to sell food. Your website takes orders only after this is saved, and shows it at the bottom.')}</Caption>
      <Field label={t('FSSAI number')} value={form.fssai} onChangeText={(v) => set('fssai')(v.replace(/[^\d\s]/g, ''))}
        keyboardType="number-pad" maxLength={17} voice={false} latin error={errors.fssai} placeholder="12345678901234" />
      {!form.fssai ? (
        <Row gap={space.xs} style={styles.warn}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.warning} />
          <Caption style={{ color: colors.warning, flex: 1 }}>{t('Customers can see your menu, but cannot order yet.')}</Caption>
        </Row>
      ) : null}

      <Heading style={styles.section}>{t('Opening hours')}</Heading>
      <Toggle label={t('Take orders only during these hours')} hint={t('Outside them the website says "Closed now" and when you open.')}
        value={hours.enabled} onChange={(on) => setHours(on && Object.values(hours.days).every((slots) => !slots.length)
          ? { ...defaultHours(), enabled: true } // nothing saved yet: start from lunch and dinner, every day
          : { ...hours, enabled: on })} />
      {errors.hours ? <Caption style={{ color: colors.danger }}>{errors.hours}</Caption> : null}

      {hours.enabled ? (
        <Card padded={false} style={{ marginTop: space.md }}>
          {WEEK_ORDER.map((day, i) => {
            const slots = hours.days[day];
            return (
              <View key={day}>
                {i ? <Divider /> : null}
                <View style={styles.day}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Body strong>{t(DAY_LABELS[day])}</Body>
                    <Touchable onPress={() => setHours(setDayOpen(hours, day, slots.length === 0))} style={styles.dayToggle} accessibilityRole="switch" accessibilityState={{ checked: slots.length > 0 }}>
                      <Caption style={{ color: slots.length ? colors.success : colors.ink500 }}>{slots.length ? t('Open') : t('Closed')}</Caption>
                    </Touchable>
                  </Row>
                  {slots.map((slot, index) => (
                    <Row key={index} gap={space.sm} style={styles.slot}>
                      <TimeButton label={timeLabel(slot.open)} onPress={() => setPicking({ day, index, which: 'open' })} />
                      <Caption accessibilityLabel={t('to')}>–</Caption>
                      <TimeButton label={timeLabel(slot.close)} onPress={() => setPicking({ day, index, which: 'close' })} />
                      <Touchable onPress={() => setHours(removeSlot(hours, day, index))} style={styles.remove} accessibilityLabel={t('Remove these hours')}>
                        <Ionicons name="close" size={18} color={colors.ink500} />
                      </Touchable>
                    </Row>
                  ))}
                  {slots.length === 1 ? (
                    <Touchable onPress={() => setHours(addSlot(hours, day))} style={styles.add}>
                      <Caption style={{ color: colors.accent700 }}>{t('+ Add a second time (lunch and dinner)')}</Caption>
                    </Touchable>
                  ) : null}
                  {day === 'mon' && slots.length ? (
                    <Touchable onPress={() => setHours(copyToAllDays(hours))} style={styles.add}>
                      <Caption style={{ color: colors.accent700 }}>{t('Use Monday\'s hours for every day')}</Caption>
                    </Touchable>
                  ) : null}
                </View>
              </View>
            );
          })}
        </Card>
      ) : null}

      <Heading style={styles.section}>{t('Charges')}</Heading>
      <Field label={t('Packaging charge per order (₹)')} value={form.packaging} onChangeText={(v) => set('packaging')(v.replace(/\D/g, ''))}
        keyboardType="number-pad" maxLength={6} prefix="₹" voice={false} error={errors.packaging} hint={t('Leave empty for no packaging charge.')} />
      <Field label={t('Minimum order for delivery (₹)')} value={form.minimum} onChangeText={(v) => set('minimum')(v.replace(/\D/g, ''))}
        keyboardType="number-pad" maxLength={6} prefix="₹" voice={false} error={errors.minimum} hint={t('Takeaway orders have no minimum. Delivery and takeaway are set in Delivery.')} />

      <Sheet visible={Boolean(picking) && Platform.OS === 'ios'} onClose={() => setPicking(null)} title={picking?.which === 'close' ? t('Closes at') : t('Opens at')}>
        {pickedSlot ? (
          <DateTimePicker value={timeToDate(pickedSlot[picking.which])} mode="time" display="spinner" themeVariant="light" minuteInterval={15}
            onChange={(event, date) => applyTime(date)} />
        ) : null}
        <Button title={t('Done')} onPress={() => setPicking(null)} />
      </Sheet>
      {picking && Platform.OS === 'android' && pickedSlot ? (
        <DateTimePicker value={timeToDate(pickedSlot[picking.which])} mode="time" display="default"
          onChange={(event, date) => { setPicking(null); if (event.type === 'set') applyTime(date); }} />
      ) : null}
    </Screen>
  );
}

const TimeButton = ({ label, onPress }) => (
  <Touchable onPress={onPress} style={styles.time} accessibilityRole="button">
    <Ionicons name="time-outline" size={16} color={colors.ink700} />
    <Body>{label}</Body>
  </Touchable>
);

const styles = StyleSheet.create({
  lead: { marginTop: space.xs, marginBottom: space.md },
  section: { marginTop: space.xxl, marginBottom: space.sm },
  warn: { marginTop: space.sm, alignItems: 'flex-start' },
  day: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
  dayToggle: { minHeight: 44, minWidth: 64, alignItems: 'flex-end', justifyContent: 'center' },
  slot: { flexWrap: 'wrap' },
  time: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: space.md, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: 'auto' },
  add: { minHeight: 36, justifyContent: 'center' },
});

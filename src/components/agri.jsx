import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Redirect } from 'expo-router';
import { usePlan } from '../state/plan.jsx';
import { Ionicons } from '@expo/vector-icons';
import { BOOK_GST_RATES } from '@storeflick/validation';
import { Body, Caption, Card, Divider, Field, Label, Loading, Row, Touchable } from './ui.jsx';
import { FilterChips } from './Filters.jsx';
import { INWARD_KINDS, batchStock, batchesFor, expiryAlerts, lastDetailsFor, lowStockAlerts, monthText } from '../lib/agri.js';
import { dayKey } from '../lib/book.js';
import { readWholeBook } from '../lib/bookQueries.js';
import { useBookQuery } from '../state/book.jsx';
import { useT } from '../state/locale.jsx';
import { colors, radius, space } from '../theme.js';

export const AgriRoute = ({ children }) => {
  const { agri, entitled, modePending } = usePlan();
  if (modePending) return <Loading />;
  if (!agri || entitled === false) return <Redirect href="/(tabs)" />;
  return children;
};

/** 2.500 → "2.5", as BillItems shows quantities (not imported from there: it imports this file). */
const formatQty = (qty) => String(Number(Number(qty).toFixed(3)));
/**
 * A fertilizer shop's whole book, worked out: stock by batch (leaving out the entry being edited, so its own lines
 * do not count against it), today, and each product's last HSN and slab. Null while it loads, or when `on` is false.
 */
export const useAgriBook = (on, { exceptEntryId } = {}) => {
  const whole = useBookQuery((db) => (on ? readWholeBook(db) : Promise.resolve(null)), [on]);
  return useMemo(() => {
    if (!whole) return null;
    const entries = exceptEntryId ? whole.entries.filter((e) => e.entryId !== exceptEntryId) : whole.entries;
    const stock = batchStock(entries);
    return {
      ...whole, catalog: whole.catalog ?? [], stock, lowStock: lowStockAlerts(stock, whole.catalog), today: dayKey(),
      last: (item) => lastDetailsFor(whole.entries, item),
    };
  }, [whole, exceptEntryId]);
};

const GST_OPTIONS = BOOK_GST_RATES.map((r) => ({ value: r, label: `${r}%` }));

/**
 * A fertilizer shop's extra fields on a bill line: HSN code and GST slab, and the batch. Coming in (a purchase,
 * opening stock, a customer's return) the batch number and its months are typed from the bag; going out (a bill, a
 * return to the supplier) the batch is picked from what is in stock, soonest expiry first, and expired ones are
 * never offered.
 *
 * `value` holds the text being typed: { hsn, gstRate, batch, mfg, expiry } with months as MM/YYYY.
 */
export const AgriItemFields = ({ kind, value, onChange, errors = {}, stock = [], item, qty, today, pharmacy, stripLine }) => {
  const t = useT();
  const set = (patch) => onChange({ ...value, ...patch });
  const inward = INWARD_KINDS.includes(kind);
  const choices = inward ? [] : batchesFor(stock, item, today);
  const chosen = choices.find((b) => b.batch === value.batch);
  const short = chosen && qty && qty > chosen.qty;

  return (
    <View>
      <Row gap={space.sm} align="flex-start">
        <Field label={t('HSN code (optional)')} value={value.hsn} onChangeText={(v) => set({ hsn: v.replace(/\D/g, '') })} keyboardType="number-pad"
          maxLength={8} placeholder={pharmacy ? '3004' : '3105'} containerStyle={{ flex: 1 }} error={errors.hsn} latin voice={false} />
        <Field label={value.mfg.trim() || value.expiry.trim() ? t('Batch no') : t('Batch no (optional)')} value={value.batch} onChangeText={(v) => set({ batch: v.toUpperCase() })} maxLength={20}
          autoCapitalize="characters" autoCorrect={false} placeholder="B-2611" containerStyle={{ flex: 1.2 }} error={errors.batch} latin voice={false} />
      </Row>
      <Label style={styles.label}>{t('GST in the price')}</Label>
      <FilterChips options={GST_OPTIONS} value={value.gstRate} onChange={(r) => set({ gstRate: r })} style={styles.chips} />
      {pharmacy ? (
        <>
          {stripLine ? (
            <Field label={t('Tablets in a strip (optional)')} value={value.pack} onChangeText={(v) => set({ pack: v.replace(/\D/g, '') })}
              keyboardType="number-pad" maxLength={4} placeholder="10" error={errors.pack} latin voice={false}
              hint={t('Buy by the strip, sell loose tablets: stock is counted in tablets.')} />
          ) : null}
          <Label style={styles.label}>{t('Schedule')}</Label>
          <FilterChips
            options={[{ value: 'none', label: t('None') }, { value: 'H', label: 'H' }, { value: 'H1', label: 'H1' }]}
            value={value.schedule ?? 'none'} onChange={(v) => set({ schedule: v === 'none' ? null : v })} style={styles.chips} />
          {value.schedule ? <Caption style={styles.warn}>{t('Prescription needed. Add the patient and doctor on the bill.')}</Caption> : null}
        </>
      ) : null}

      {choices.length ? (
        <>
          <Label style={styles.label}>{t('Batch in stock (expires first on top)')}</Label>
          <Card padded={false} style={styles.batches}>
            {choices.map((b, i) => {
              const selected = b.batch === value.batch;
              return (
                <View key={b.key}>
                  {i ? <Divider /> : null}
                  <Touchable
                    onPress={() => set({ batch: b.batch, mfg: monthText(b.mfg), expiry: monthText(b.expiry) })}
                    style={styles.batch}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={t('Batch {batch}, {qty} left', { batch: b.batch, qty: formatQty(b.qty) })}
                  >
                    <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={20} color={selected ? colors.accent600 : colors.ink400} />
                    <View style={{ flex: 1 }}>
                      <Body strong>{b.batch}</Body>
                      {b.expiry ? <Caption>{t('Expiry {month}', { month: monthText(b.expiry) })}</Caption> : null}
                    </View>
                    <Caption>{t('{qty} left', { qty: formatQty(b.qty) })}</Caption>
                  </Touchable>
                </View>
              );
            })}
          </Card>
          {short ? <Caption style={styles.warn}>{t('Only {qty} left in this batch.', { qty: formatQty(chosen.qty) })}</Caption> : null}
        </>
      ) : null}

      {inward || !choices.length ? (
        <Row gap={space.sm} align="flex-start">
          <Field label={t('Mfg month (optional)')} value={value.mfg} onChangeText={(v) => set({ mfg: v })} keyboardType="numbers-and-punctuation"
            maxLength={7} placeholder="MM/YYYY" containerStyle={{ flex: 1 }} error={errors.mfg} latin voice={false} />
          <Field label={t('Expiry month (optional)')} value={value.expiry} onChangeText={(v) => set({ expiry: v })} keyboardType="numbers-and-punctuation"
            maxLength={7} placeholder="MM/YYYY" containerStyle={{ flex: 1 }} error={errors.expiry} latin voice={false} />
        </Row>
      ) : null}
    </View>
  );
};

/** Batches on the shelf that have expired or expire within 30 days. Nothing when there are none. */
export const ExpiryAlertCard = ({ stock, today, onOpen }) => {
  const t = useT();
  const alerts = expiryAlerts(stock, today);
  if (!alerts.length) return null;
  const expired = alerts.filter((a) => a.status === 'expired').length;
  return (
    <Touchable onPress={onOpen} style={[styles.alert, expired ? styles.alertStop : null]} accessibilityRole="button">
      <Ionicons name="alert-circle" size={22} color={expired ? colors.danger : colors.warning} />
      <View style={{ flex: 1 }}>
        <Body strong>{expired
          ? t('{n} batches have expired', { n: expired })
          : t('{n} batches expire within 30 days', { n: alerts.length })}</Body>
        <Caption numberOfLines={2}>{alerts.slice(0, 3).map((a) => `${a.name} · ${a.batch} · ${monthText(a.expiry)}`).join('\n')}</Caption>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.ink400} />
    </Touchable>
  );
};

/** Products at or below their low-stock level, to order again. Nothing when there are none. */
export const LowStockCard = ({ alerts, onOpen }) => {
  const t = useT();
  if (!alerts?.length) return null;
  return (
    <Touchable onPress={onOpen} style={styles.alert} accessibilityRole="button">
      <Ionicons name="trending-down" size={22} color={colors.warning} />
      <View style={{ flex: 1 }}>
        <Body strong>{alerts.length === 1 ? t('1 item is running low') : t('{n} items are running low', { n: alerts.length })}</Body>
        <Caption numberOfLines={3}>{alerts.slice(0, 3).map((a) => `${a.name} · ${t('{qty} left', { qty: formatQty(a.qty) })}`).join('\n')}</Caption>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.ink400} />
    </Touchable>
  );
};

const styles = StyleSheet.create({
  label: { marginBottom: 10, color: colors.ink700 },
  chips: { marginBottom: space.md },
  batches: { marginBottom: space.sm },
  batch: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 52 },
  warn: { color: colors.warning, marginBottom: space.md },
  alert: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.lg,
    backgroundColor: colors.warningTint, marginBottom: space.md,
  },
  alertStop: { backgroundColor: colors.dangerTint },
});

import { useEffect, useMemo } from 'react';
import { Alert as RNAlert, Linking, StyleSheet, View } from 'react-native';
import { Redirect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Body, Caption, Loading, Pill, Touchable } from './ui.jsx';
import { dayKey } from '../lib/book.js';
import { readGarage } from '../lib/bookQueries.js';
import { formatDate } from '../lib/format.js';
import { dueCount, plateText, serviceDue, vehicles } from '../lib/garage.js';
import { scheduleServiceNudge } from '../lib/dueReminders.js';
import { usePlan } from '../state/plan.jsx';
import { useBookQuery } from '../state/book.jsx';
import { useT } from '../state/locale.jsx';
import { colors, radius, space } from '../theme.js';

/** Garage screens only for a garage; anyone else lands on Home. */
export const GarageRoute = ({ children }) => {
  const { garage, modePending } = usePlan();
  if (modePending) return <Loading />;
  if (!garage) return <Redirect href="/(tabs)" />;
  return children;
};

/**
 * A garage's jobs, worked out (src/lib/garage.js): every vehicle, those due for service, the estimates waiting, and
 * today. Null while it loads, or when `on` is false.
 */
export const useGarageBook = (on = true) => {
  const rows = useBookQuery((db) => (on ? readGarage(db) : Promise.resolve(null)), [on]);
  return useMemo(() => {
    if (!rows) return null;
    const today = dayKey();
    return {
      rows,
      today,
      vehicles: vehicles(rows, today),
      due: serviceDue(rows, today),
      dueSoon: dueCount(rows, today),
      estimates: rows.filter((e) => e.kind === 'estimate'),
    };
  }, [rows]);
};

/**
 * Keeps the 9 am "vehicles due for service" reminder current on this phone: counted again whenever the garage's home
 * is open, for the morning it will show (vehicles overdue or due that day).
 */
export const useServiceNudge = (book) => {
  const t = useT();
  const key = book ? book.due.map((v) => `${v.number}:${v.nextService}`).join(',') : null;
  useEffect(() => {
    if (!book) return;
    scheduleServiceNudge((day) => {
      const count = book.due.filter((v) => v.nextService <= day).length;
      return {
        count,
        title: t('Service due today'),
        body: t(count === 1 ? '{n} vehicle is due for service. Tap to remind the customer.' : '{n} vehicles are due for service. Tap to remind the customers.', { n: count }),
      };
    }).catch(() => undefined);
  }, [key, t]); // eslint-disable-line react-hooks/exhaustive-deps
};

export const shortDate = (date) => formatDate(`${date}T00:00:00`, undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** How a next service date reads on the list: overdue in red, today and this week in amber. */
export const DuePill = ({ vehicle }) => {
  const t = useT();
  if (!vehicle.nextService) return null;
  const tone = { overdue: 'red', today: 'amber', soon: 'amber' }[vehicle.status] ?? 'slate';
  const label = vehicle.status === 'overdue' ? t('Overdue since {date}', { date: shortDate(vehicle.nextService) })
    : vehicle.status === 'today' ? t('Due today') : t('Due {date}', { date: shortDate(vehicle.nextService) });
  return <Pill label={label} tone={tone} />;
};

/** The service reminder for the customer, with the vehicle and the date. Only offered for a customer with a mobile. */
export const serviceMessage = (t, vehicle, store) => {
  const vars = { name: vehicle.partyName ?? '', number: plateText(vehicle.number), date: shortDate(vehicle.nextService), store: store ?? '' };
  return vehicle.status === 'overdue'
    ? t('Namaste {name}, your vehicle {number} was due for service on {date}. Please bring it to {store} at your convenience. Thank you!', vars)
    : t('Namaste {name}, your vehicle {number} is due for service on {date}. Please bring it to {store}. Thank you!', vars);
};

/** Opens WhatsApp with the service reminder written. Nothing is sent until the owner taps Send. */
export const remindService = (t, vehicle, store) =>
  Linking.openURL(`https://wa.me/91${vehicle.partyMobile}?text=${encodeURIComponent(serviceMessage(t, vehicle, store))}`)
    .catch(() => RNAlert.alert(t('WhatsApp not available'), t('Could not open WhatsApp on this device.')));

/** Home: vehicles overdue or due within a week. Nothing when there are none. */
export const ServiceDueCard = ({ book, onOpen }) => {
  const t = useT();
  if (!book?.dueSoon) return null;
  const list = book.due.filter((v) => v.status !== 'later');
  const overdue = list.some((v) => v.status === 'overdue');
  return (
    <Touchable onPress={onOpen} style={[styles.alert, overdue ? styles.alertStop : null]} accessibilityRole="button">
      <Ionicons name="construct" size={22} color={overdue ? colors.danger : colors.warning} />
      <View style={{ flex: 1 }}>
        <Body strong>{list.length === 1 ? t('1 vehicle is due for service') : t('{n} vehicles are due for service', { n: list.length })}</Body>
        <Caption numberOfLines={3}>{list.slice(0, 3).map((v) => `${plateText(v.number)}${v.partyName ? ` · ${v.partyName}` : ''} · ${shortDate(v.nextService)}`).join('\n')}</Caption>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.ink400} />
    </Touchable>
  );
};

const styles = StyleSheet.create({
  alert: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.lg,
    backgroundColor: colors.warningTint, marginBottom: space.md,
  },
  alertStop: { backgroundColor: colors.dangerTint },
});

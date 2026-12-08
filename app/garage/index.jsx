import { useMemo, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '../../src/components/Screen.jsx';
import { Sheet } from '../../src/components/Sheet.jsx';
import { Body, Button, Caption, Card, Divider, EmptyState, Loading, Row, Touchable } from '../../src/components/ui.jsx';
import { FilterChips, SearchBar } from '../../src/components/Filters.jsx';
import { KIND_LABELS, useShop } from '../../src/components/book.jsx';
import { itemsSummary } from '../../src/components/BillItems.jsx';
import { DuePill, GarageRoute, remindService, shortDate, useGarageBook } from '../../src/components/garage.jsx';
import { msg } from '../../src/lib/i18n.js';
import { formatMoney } from '../../src/lib/format.js';
import { plateKey, plateText, vehicleHistory } from '../../src/lib/garage.js';
import { useT } from '../../src/state/locale.jsx';
import { colors, space, type } from '../../src/theme.js';

const TABS = [
  { value: 'due', label: msg('Service due') },
  { value: 'estimates', label: msg('Estimates') },
  { value: 'vehicles', label: msg('Vehicles') },
];

/**
 * A garage's own screen: vehicles due for service (with a WhatsApp reminder for each), the estimates waiting to be
 * approved, and every vehicle with its history. All from the phone's copy of the book, so it works offline.
 */
export default function GarageScreen() {
  return <GarageRoute><Garage /></GarageRoute>;
}

function Garage() {
  const t = useT();
  const router = useRouter();
  const params = useLocalSearchParams();
  const shop = useShop();
  const book = useGarageBook();
  const [tab, setTab] = useState(TABS.some((x) => x.value === params.tab) ? String(params.tab) : 'due');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(null); // a vehicle whose history is shown

  const found = useMemo(() => {
    if (!book) return [];
    const q = query.trim().toLowerCase();
    const plate = plateKey(query);
    if (!q) return book.vehicles;
    return book.vehicles.filter((v) => (plate && v.number.includes(plate)) || v.partyName?.toLowerCase().includes(q) || v.model?.toLowerCase().includes(q));
  }, [book, query]);

  if (!book) return <Screen><Loading /></Screen>;

  const history = open ? vehicleHistory(book.rows, open.number) : [];
  const openEntry = (e) => {
    setOpen(null);
    router.push({ pathname: e.kind === 'estimate' ? '/book/entry' : '/book/detail', params: { entryId: e.entryId } });
  };

  const vehicleRow = (v, i, withDue) => (
    <View key={v.number}>
      {i ? <Divider /> : null}
      <Touchable onPress={() => setOpen(v)} style={styles.row}
        accessibilityLabel={`${plateText(v.number)} ${v.partyName ?? ''}`}>
        <View style={styles.plateIcon}><Ionicons name="car-sport-outline" size={20} color={colors.accent700} /></View>
        <View style={{ flex: 1, gap: 2 }}>
          <Body strong style={styles.plate}>{plateText(v.number)}</Body>
          <Caption numberOfLines={1}>{[v.model, v.partyName].filter(Boolean).join(' · ') || t('No customer')}</Caption>
          {withDue ? <DuePill vehicle={v} /> : (
            <Caption>{t('Last visit {date} · {n} bills', { date: shortDate(v.lastDate), n: v.visits })}</Caption>
          )}
        </View>
        {withDue && v.partyMobile ? (
          <Touchable onPress={() => remindService(t, v, shop.name)} style={styles.action} accessibilityLabel={t('Remind on WhatsApp')} hitSlop={6}>
            <Ionicons name="logo-whatsapp" size={22} color={colors.success} />
          </Touchable>
        ) : null}
        {withDue && v.partyMobile ? (
          <Touchable onPress={() => Linking.openURL(`tel:+91${v.partyMobile}`).catch(() => undefined)} style={styles.action}
            accessibilityLabel={t('Call')} hitSlop={6}>
            <Ionicons name="call-outline" size={21} color={colors.accent700} />
          </Touchable>
        ) : null}
      </Touchable>
    </View>
  );

  return (
    <Screen footer={tab === 'estimates' ? (
      <Button title={t('New estimate')} size="lg" icon={<Ionicons name="document-text-outline" size={20} color="#ffffff" />}
        onPress={() => router.push({ pathname: '/book/entry', params: { kind: 'estimate' } })} />
    ) : null}>
      <FilterChips options={TABS.map((x) => ({ ...x, label: t(x.label) }))} value={tab} onChange={setTab} style={styles.tabs} />

      {tab === 'due' ? (
        book.due.length ? (
          <>
            <Caption style={styles.hint}>{t('Set the next service on a bill. Tap WhatsApp to remind the customer; nothing is sent until you press Send.')}</Caption>
            <Card padded={false}>{book.due.map((v, i) => vehicleRow(v, i, true))}</Card>
          </>
        ) : (
          <EmptyState icon="🔧" title={t('No service reminders yet')}
            message={t('On a bill, add the vehicle number and choose Next service. The vehicle shows here when it is due.')} />
        )
      ) : null}

      {tab === 'estimates' ? (
        book.estimates.length ? (
          <Card padded={false}>
            {book.estimates.map((e, i) => (
              <View key={e.entryId}>
                {i ? <Divider /> : null}
                <Touchable onPress={() => openEntry(e)} style={styles.row}
                  accessibilityLabel={`${e.partyName ?? t('Estimate')} ${formatMoney(e.amount)}`}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Body numberOfLines={1}>{[e.vehicle?.number ? plateText(e.vehicle.number) : null, e.partyName].filter(Boolean).join(' · ') || t('Estimate')}</Body>
                    <Caption numberOfLines={1}>{[shortDate(e.date), e.billNo].filter(Boolean).join(' · ')}</Caption>
                    {itemsSummary(t, e.items) ? <Caption numberOfLines={1} style={{ color: colors.ink700 }}>{itemsSummary(t, e.items)}</Caption> : null}
                  </View>
                  <Body style={type.money}>{formatMoney(e.amount)}</Body>
                </Touchable>
              </View>
            ))}
          </Card>
        ) : (
          <EmptyState icon="📝" title={t('No estimates waiting')}
            message={t('Price the job before the work. When the customer agrees, open the estimate and tap Make bill.')} />
        )
      ) : null}

      {tab === 'vehicles' ? (
        <>
          <SearchBar value={query} onChange={setQuery} placeholder={msg('Vehicle number, customer or model')} />
          {found.length ? (
            <Card padded={false} style={{ marginTop: space.md }}>{found.slice(0, 200).map((v, i) => vehicleRow(v, i, false))}</Card>
          ) : (
            <EmptyState icon="🏍️" title={query.trim() ? t('Nothing found for “{query}”', { query: query.trim() }) : t('No vehicles yet')}
              message={t('Vehicles appear here once a bill has a vehicle number.')} />
          )}
        </>
      ) : null}

      <Sheet visible={Boolean(open)} onClose={() => setOpen(null)} title={open ? plateText(open.number) : ''}>
        {open ? (
          <>
            <Caption style={styles.hint}>{[open.model, open.partyName, open.km != null ? t('Last: {km} km', { km: open.km }) : null].filter(Boolean).join(' · ')}</Caption>
            {open.nextService ? <Row style={{ marginBottom: space.md }}><DuePill vehicle={open} /></Row> : null}
            {history.map((e, i) => (
              <View key={e.entryId}>
                {i ? <Divider /> : null}
                <Touchable onPress={() => openEntry(e)} style={styles.historyRow} accessibilityLabel={`${t(KIND_LABELS[e.kind])} ${formatMoney(e.amount)}`}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Body>{`${t(KIND_LABELS[e.kind])} · ${shortDate(e.date)}`}</Body>
                    <Caption numberOfLines={2}>{[e.vehicle?.km != null ? `${e.vehicle.km} km` : null, itemsSummary(t, e.items)].filter(Boolean).join(' · ')}</Caption>
                  </View>
                  <Body style={type.money}>{formatMoney(e.amount)}</Body>
                </Touchable>
              </View>
            ))}
            <Button title={t('New bill for this vehicle')} style={{ marginTop: space.lg }}
              onPress={() => {
                const v = open;
                setOpen(null);
                router.push({ pathname: '/book/entry', params: { kind: 'sale', vehicle: v.number, ...(v.partyId ? { partyId: v.partyId, partyName: v.partyName ?? '' } : {}) } });
              }} />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: { marginBottom: space.md },
  hint: { color: colors.ink600, marginBottom: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 64 },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, minHeight: 56 },
  plateIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.accent50, alignItems: 'center', justifyContent: 'center' },
  plate: { letterSpacing: 0.5 },
  action: { padding: space.sm },
});

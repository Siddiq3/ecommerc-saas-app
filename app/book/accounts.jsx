import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { cacheDirectory, writeAsStringAsync } from 'expo-file-system/legacy';
import { Screen } from '../../src/components/Screen.jsx';
import { AdBanner } from '../../src/components/AdBanner.jsx';
import { prepareInterstitial, showInterstitial } from '../../src/lib/ads.js';
import { Alert, Body, Button, Caption, Card, Divider, Heading, Loading, Row, Touchable } from '../../src/components/ui.jsx';
import { FilterChips } from '../../src/components/Filters.jsx';
import { CATEGORY_LABELS, MoneyLine, SectionTitle, isSupplier, useShop } from '../../src/components/book.jsx';
import { AgriRoute, useAgriBook } from '../../src/components/agri.jsx';
import { ageing, expiryStatus, gstReturn, monthText, profitAndLoss, salesByItem, scheduleRegister } from '../../src/lib/agri.js';
import { usePlan } from '../../src/state/plan.jsx';
import {
  gstReportCsv, gstReportHtml, outstandingCsv, outstandingHtml, profitCsv, profitHtml, registerCsv, registerHtml, salesCsv, salesHtml, stockCsv, stockHtml,
} from '../../src/lib/agriPrint.js';
import { daysInMonth, monthOf, shiftMonth } from '../../src/lib/book.js';
import { msg } from '../../src/lib/i18n.js';
import { formatDate, formatMoney } from '../../src/lib/format.js';
import { useToast } from '../../src/components/Toast.jsx';
import { useT } from '../../src/state/locale.jsx';
import { colors, radius, space } from '../../src/theme.js';

const TABS = [
  { value: 'gst', label: msg('GST') }, { value: 'sales', label: msg('Sales') }, { value: 'pl', label: msg('Profit & loss') },
  { value: 'stock', label: msg('Stock') }, { value: 'due', label: msg('Outstanding') },
];
/** A pharmacy also keeps the Schedule H1 register. */
const PHARMACY_TABS = [...TABS, { value: 'h1', label: msg('H1 register') }];
const PERIODS = [{ value: 'month', label: msg('Month') }, { value: 'fy', label: msg('Financial year') }];
const AGE_LABELS = [msg('0–30 days'), msg('31–60 days'), msg('61–90 days'), msg('Over 90 days')];

/** The Indian financial year `day` falls in: 1 April to 31 March. */
const fyOf = (day) => {
  const y = Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 4 ? 1 : 0);
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
};
const monthRange = (day) => ({ from: `${monthOf(day)}-01`, to: `${monthOf(day)}-${String(daysInMonth(monthOf(day))).padStart(2, '0')}` });

/**
 * A fertilizer shop's accounts, worked out on the phone from the bill book: the month's GST (GSTR-1 tables and the
 * 3B summary), profit and loss with stock at cost, stock by batch with expiry, and who owes what by age. Each as a
 * PDF or a spreadsheet for the accountant.
 */
export default function AccountsRoute() {
  return <AgriRoute><Accounts /></AgriRoute>;
}

function Accounts() {
  const t = useT();
  const toast = useToast();
  const params = useLocalSearchParams();
  const shop = useShop();
  const book = useAgriBook(true);
  const { pharmacy } = usePlan();
  const tabs = pharmacy ? PHARMACY_TABS : TABS;
  useEffect(() => { prepareInterstitial(); return () => { showInterstitial(); }; }, []);
  const [tab, setTab] = useState(PHARMACY_TABS.some((x) => x.value === params.tab) ? String(params.tab) : 'gst');
  const [period, setPeriod] = useState('month');
  const [anchor, setAnchor] = useState(null);
  const [side, setSide] = useState('customer');
  const [busy, setBusy] = useState(null);
  const today = book?.today;
  const at = anchor ?? today;
  const { from, to } = at ? (period === 'fy' ? fyOf(at) : monthRange(at)) : {};

  const report = useMemo(() => {
    if (!book || !from) return null;
    const inRange = book.entries.filter((e) => e.date >= from && e.date <= to);
    if (tab === 'gst') return gstReturn(inRange, { parties: book.parties, shopGstin: shop.gstin || null });
    if (tab === 'pl') return profitAndLoss(book.entries, from, to, { parties: book.parties });
    if (tab === 'sales') return salesByItem(book.entries, from, to, { catalog: book.catalog });
    if (tab === 'h1') return scheduleRegister(book.entries, from, to);
    if (tab === 'due') {
      const byParty = new Map();
      for (const e of book.entries) if (e.partyId) byParty.set(e.partyId, [...(byParty.get(e.partyId) ?? []), e]);
      return [...book.parties.values()]
        .filter((p) => isSupplier(p) === (side === 'supplier'))
        .map((p) => ({ ...p, ...ageing(byParty.get(p.partyId) ?? [], book.today) }))
        .filter((p) => p.total)
        .sort((a, b) => b.total - a.total);
    }
    return book.stock.filter((b) => b.qty !== 0);
  }, [book, tab, from, to, side, shop.gstin]);

  const move = (by) => setAnchor(period === 'fy' ? `${Number(at.slice(0, 4)) + by}-${at.slice(5)}` : `${shiftMonth(monthOf(at), by)}-01`);
  const label = !from ? '' : period === 'fy'
    ? t('FY {from}–{to}', { from: from.slice(0, 4), to: to.slice(2, 4) })
    : formatDate(`${from}T00:00:00`, undefined, { month: 'long', year: 'numeric' });

  const exportFile = async (kind) => {
    if (!report) return;
    setBusy(kind);
    const files = {
      gst: () => ({ name: `gst-${from}-to-${to}`, html: gstReportHtml({ store: shop, from, to, report }), csv: gstReportCsv({ from, to, report }) }),
      pl: () => ({ name: `profit-loss-${from}-to-${to}`, html: profitHtml({ store: shop, pl: report }), csv: profitCsv({ pl: report }) }),
      sales: () => ({ name: `item-sales-${from}-to-${to}`, html: salesHtml({ store: shop, sales: report }), csv: salesCsv({ sales: report }) }),
      h1: () => ({ name: `h1-register-${from}-to-${to}`, html: registerHtml({ store: shop, rows: report, from, to }), csv: registerCsv({ rows: report, from, to }) }),
      stock: () => ({ name: `stock-${today}`, html: stockHtml({ store: shop, stock: report, today }), csv: stockCsv({ stock: report, today }) }),
      due: () => ({
        name: `${side === 'supplier' ? 'payables' : 'receivables'}-${today}`,
        html: outstandingHtml({ store: shop, rows: report, today, supplier: side === 'supplier' }),
        csv: outstandingCsv({ rows: report, today }),
      }),
    }[tab]();
    try {
      if (kind === 'pdf') {
        const { uri } = await Print.printToFileAsync({ html: files.html });
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: files.name, UTI: 'com.adobe.pdf' });
      } else {
        const uri = `${cacheDirectory}${files.name}.csv`;
        // A byte-order mark so Excel reads ₹ and Indian names correctly.
        await writeAsStringAsync(uri, `﻿${files.csv}`);
        await Sharing.shareAsync(uri, { mimeType: 'text/csv', dialogTitle: files.name, UTI: 'public.comma-separated-values-text' });
      }
    } catch {
      toast.error(t('Something went wrong. Try again.'));
    } finally {
      setBusy(null);
    }
  };

  const dated = tab === 'gst' || tab === 'pl' || tab === 'sales' || tab === 'h1';
  return (
    <Screen
      footer={(
        <Row gap={space.sm}>
          <Button title={t('PDF')} variant="secondary" full={false} style={{ flex: 1 }} loading={busy === 'pdf'} disabled={!report}
            icon={<Ionicons name="document-text-outline" size={18} color={colors.ink900} />} onPress={() => exportFile('pdf')} />
          <Button title={t('Excel')} accessibilityLabel={t('Excel (CSV)')} variant="secondary" full={false} style={{ flex: 1 }} loading={busy === 'csv'}
            disabled={!report} icon={<Ionicons name="grid-outline" size={18} color={colors.ink900} />} onPress={() => exportFile('csv')} />
        </Row>
      )}
    >
      <FilterChips options={tabs.map((o) => ({ ...o, label: t(o.label) }))} value={tab} onChange={setTab} />
      {dated ? (
        <>
          <FilterChips options={PERIODS.map((o) => ({ ...o, label: t(o.label) }))} value={period} onChange={(p) => { setPeriod(p); setAnchor(null); }}
            style={{ marginTop: space.sm }} />
          <Row style={styles.dateRow}>
            <Touchable onPress={() => move(-1)} accessibilityLabel={t('Previous')} style={styles.arrow}>
              <Ionicons name="chevron-back" size={22} color={colors.ink700} />
            </Touchable>
            <Heading style={styles.dateLabel}>{label}</Heading>
            <Touchable onPress={() => to < today && move(1)} disabled={!to || to >= today} accessibilityLabel={t('Next')}
              style={[styles.arrow, (!to || to >= today) && { opacity: 0.3 }]}>
              <Ionicons name="chevron-forward" size={22} color={colors.ink700} />
            </Touchable>
          </Row>
        </>
      ) : null}
      {tab === 'due' ? (
        <FilterChips options={[{ value: 'customer', label: t('Customers') }, { value: 'supplier', label: t('Suppliers') }]} value={side} onChange={setSide}
          style={{ marginTop: space.sm }} />
      ) : null}

      {!report ? <Loading /> : null}
      {report && tab === 'gst' ? <GstView report={report} registered={Boolean(shop.gstin)} /> : null}
      {report && tab === 'sales' ? <SalesView sales={report} /> : null}
      {report && tab === 'h1' ? <RegisterView rows={report} /> : null}
      {report && tab === 'pl' ? <ProfitView pl={report} /> : null}
      {report && tab === 'stock' ? <StockView stock={report} today={today} lowStock={book.lowStock} initial={params.only === 'low' ? 'low' : 'all'} /> : null}
      {report && tab === 'due' ? <DueView rows={report} supplier={side === 'supplier'} /> : null}

      {report ? <AdBanner /> : null}
    </Screen>
  );
}

function GstView({ report, registered }) {
  const t = useT();
  return (
    <>
      {registered ? null : <Alert tone="warning" message={t('Add your GSTIN in Shop licences & GST to make tax invoices.')} />}
      <Card style={styles.card}>
        <MoneyLine label={t('GST on sales')} amount={report.outward.tax}
          hint={t('On sales worth {amount} before tax', { amount: formatMoney(report.outward.taxable) })} />
        <MoneyLine label={t('Input credit on purchases')} sign="− " amount={report.inward.tax}
          hint={t('On purchases worth {amount} before tax', { amount: formatMoney(report.inward.taxable) })} />
        <Divider style={styles.divider} />
        <MoneyLine label={report.payable ? t('GST to pay') : t('GST credit to carry forward')} amount={report.payable || report.carryForward} strong
          hint={t('Worked out from your bills: check with your accountant before filing.')} />
      </Card>

      <SectionTitle title={t('Sales by GST rate')} />
      <Card padded={false}>
        {report.outward.byRate.length ? report.outward.byRate.map((r, i) => (
          <View key={r.rate}>
            {i ? <Divider /> : null}
            <View style={styles.row}>
              <Body style={{ flex: 1 }}>{`${r.rate}%`}</Body>
              <View style={styles.right}>
                <Body>{formatMoney(r.taxable)}</Body>
                <Caption>{t('Tax {amount}', { amount: formatMoney(r.tax) })}</Caption>
              </View>
            </View>
          </View>
        )) : <Caption style={styles.empty}>{t('No sales in this period.')}</Caption>}
      </Card>

      {report.hsn.length ? (
        <>
          <SectionTitle title={t('HSN summary')} />
          <Card padded={false}>
            {report.hsn.map((h, i) => (
              <View key={`${h.hsn}-${h.rate}-${h.unit}`}>
                {i ? <Divider /> : null}
                <View style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Body>{h.hsn || t('No HSN')}</Body>
                    <Caption>{`${h.rate}% · ${h.qty} ${h.unit ?? ''}`}</Caption>
                  </View>
                  <View style={styles.right}>
                    <Body>{formatMoney(h.taxable)}</Body>
                    <Caption>{t('Tax {amount}', { amount: formatMoney(h.tax) })}</Caption>
                  </View>
                </View>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      <Caption style={styles.note}>
        {t('{n} bills to GST-registered customers (B2B). The Excel file has every table for GSTR-1.', { n: report.b2b.length })}
      </Caption>
    </>
  );
}

function ProfitView({ pl }) {
  const t = useT();
  return (
    <>
      <Card style={styles.card}>
        <MoneyLine label={t('Sales')} amount={pl.sales} hint={t('Less returns, without GST')} />
        <MoneyLine label={t('Opening stock')} amount={pl.openingStock} />
        <MoneyLine label={t('Purchases')} amount={pl.purchases} hint={t('Less returns, without GST')} />
        <MoneyLine label={t('Closing stock')} sign="− " amount={pl.closingStock} hint={t('At purchase price')} />
        <Divider style={styles.divider} />
        <MoneyLine label={pl.grossProfit < 0 ? t('Gross loss') : t('Gross profit')} amount={Math.abs(pl.grossProfit)} strong />
      </Card>
      <Card style={styles.card}>
        {pl.expenses.map((x) => <MoneyLine key={x.name} label={CATEGORY_LABELS[x.name] ? t(CATEGORY_LABELS[x.name]) : x.name} sign="− " amount={x.amount} />)}
        <MoneyLine label={t('Expenses')} sign="− " amount={pl.expenseTotal} />
        <Divider style={styles.divider} />
        <MoneyLine label={pl.netProfit < 0 ? t('Net loss') : t('Net profit')} amount={Math.abs(pl.netProfit)} strong
          hint={t('Dealer payments and chits are not counted as expenses.')} />
      </Card>
    </>
  );
}

const STATUS_TONE = { expired: { bg: colors.dangerTint, fg: colors.danger }, soon: { bg: colors.warningTint, fg: colors.warning } };

function StockView({ stock, today, lowStock = [], initial = 'all' }) {
  const t = useT();
  const [only, setOnly] = useState(initial);
  const list = only === 'expiry' ? stock.filter((b) => b.qty > 0 && expiryStatus(b.expiry, today)) : stock;
  const value = stock.reduce((a, b) => a + b.value, 0);
  return (
    <>
      <Card style={styles.card}>
        <MoneyLine label={t('Stock value at cost')} amount={value} strong hint={t('{n} batches in stock', { n: stock.filter((b) => b.qty > 0).length })} />
      </Card>
      <FilterChips
        options={[{ value: 'all', label: t('All') }, { value: 'expiry', label: t('Expiring or expired') }, { value: 'low', label: t('Running low') }]}
        value={only} onChange={setOnly} style={{ marginTop: space.md }} />
      {only === 'low' ? <LowStockList alerts={lowStock} /> : (
      <Card padded={false} style={styles.card}>
        {list.length ? list.map((b, i) => {
          const status = b.qty > 0 ? expiryStatus(b.expiry, today) : null;
          return (
            <View key={b.key}>
              {i ? <Divider /> : null}
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Body numberOfLines={1}>{b.name}</Body>
                  <Caption>{[b.batch ? t('Batch {batch}', { batch: b.batch }) : t('No batch'), b.expiry ? t('Expiry {month}', { month: monthText(b.expiry) }) : null]
                    .filter(Boolean).join(' · ')}</Caption>
                  {status ? (
                    <View style={[styles.badge, { backgroundColor: STATUS_TONE[status].bg }]}>
                      <Caption style={{ color: STATUS_TONE[status].fg }}>{status === 'expired' ? t('Expired: do not sell') : t('Expires soon')}</Caption>
                    </View>
                  ) : null}
                </View>
                <View style={styles.right}>
                  <Body style={b.qty < 0 ? { color: colors.danger } : null}>{`${b.qty} ${b.unit ?? ''}`}</Body>
                  <Caption>{formatMoney(b.value)}</Caption>
                </View>
              </View>
            </View>
          );
        }) : <Caption style={styles.empty}>{t('No stock yet. Add opening stock or a purchase with batch numbers.')}</Caption>}
      </Card>
      )}
    </>
  );
}

/** The Schedule H1 register: each H1 medicine sold, with the patient and the doctor. */
function RegisterView({ rows }) {
  const t = useT();
  return (
    <>
      <Card padded={false} style={styles.card}>
        {rows.length ? rows.map((r, i) => (
          <View key={`${r.entryId}-${i}`}>
            {i ? <Divider /> : null}
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Body numberOfLines={1}>{r.name}</Body>
                <Caption numberOfLines={2}>{[
                  formatDate(`${r.date}T00:00:00`, undefined, { day: 'numeric', month: 'short' }),
                  r.patient, r.doctor, r.batch,
                ].filter(Boolean).join(' · ')}</Caption>
              </View>
              <Body>{`${r.qty} ${r.unit}`}</Body>
            </View>
          </View>
        )) : <Caption style={styles.empty}>{t('No Schedule H1 medicines sold in this period.')}</Caption>}
      </Card>
      <Caption style={styles.note}>{t('Keep this register for 3 years. Share it as PDF for inspection.')}</Caption>
    </>
  );
}

/** Products at or below the low-stock level set on each product, to order again. */
function LowStockList({ alerts }) {
  const t = useT();
  return (
    <>
      <Card padded={false} style={styles.card}>
        {alerts.length ? alerts.map((a, i) => (
          <View key={a.product}>
            {i ? <Divider /> : null}
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Body numberOfLines={1}>{a.name}</Body>
                <Caption>{t('Alert at {qty}', { qty: `${a.level} ${a.unit ?? ''}`.trim() })}</Caption>
              </View>
              <Body style={{ color: a.qty <= 0 ? colors.danger : colors.warning }}>{`${a.qty} ${a.unit ?? ''}`}</Body>
            </View>
          </View>
        )) : <Caption style={styles.empty}>{t('Nothing is running low.')}</Caption>}
      </Card>
      <Caption style={styles.note}>{t('Set the low-stock alert on each product in My products.')}</Caption>
    </>
  );
}

/** What sold, item by item or by company, with the margin over purchase price. */
function SalesView({ sales }) {
  const t = useT();
  const [by, setBy] = useState('item');
  const rows = by === 'item' ? sales.items : sales.byBrand;
  return (
    <>
      <Card style={styles.card}>
        <MoneyLine label={t('Sales')} amount={sales.sales} hint={t('Less returns, without GST')} />
        <MoneyLine label={t('Cost at purchase price')} sign="− " amount={sales.cost} />
        <Divider style={styles.divider} />
        <MoneyLine label={sales.profit < 0 ? t('Margin (loss)') : t('Margin')} amount={Math.abs(sales.profit)} strong
          hint={sales.noCost ? t('{n} items have no purchase price yet and are left out of the margin.', { n: sales.noCost }) : undefined} />
      </Card>
      {sales.unlisted ? (
        <Caption style={styles.note}>{t('{amount} of bills have no items and are not in this list.', { amount: formatMoney(sales.unlisted) })}</Caption>
      ) : null}
      <FilterChips options={[{ value: 'item', label: t('By item') }, { value: 'brand', label: t('By company') }]} value={by} onChange={setBy}
        style={{ marginTop: space.md }} />
      <Card padded={false} style={styles.card}>
        {rows.length ? rows.map((r, i) => (
          <View key={by === 'item' ? r.key : String(r.brand)}>
            {i ? <Divider /> : null}
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Body numberOfLines={1}>{by === 'item' ? r.name : (r.brand ?? t('No company'))}</Body>
                <Caption>{by === 'item'
                  ? [`${r.qty} ${r.unit ?? ''}`.trim(), r.brand].filter(Boolean).join(' · ')
                  : (r.items === 1 ? t('1 item') : t('{n} items', { n: r.items }))}</Caption>
              </View>
              <View style={styles.right}>
                <Body>{formatMoney(r.sales)}</Body>
                {r.profit === null || r.profit === undefined ? <Caption>{t('No purchase price')}</Caption> : (
                  <Caption style={r.profit < 0 ? { color: colors.danger } : null}>
                    {t('Margin {amount}', { amount: `${r.profit < 0 ? '−' : ''}${formatMoney(Math.abs(r.profit))}` })}
                  </Caption>
                )}
              </View>
            </View>
          </View>
        )) : <Caption style={styles.empty}>{t('No sales in this period.')}</Caption>}
      </Card>
    </>
  );
}

function DueView({ rows, supplier }) {
  const t = useT();
  const total = rows.reduce((a, r) => a + Math.max(r.total, 0), 0);
  const buckets = [0, 1, 2, 3].map((i) => rows.reduce((a, r) => a + r.buckets[i], 0));
  return (
    <>
      <Card style={styles.card}>
        <MoneyLine label={supplier ? t('Total to pay') : t('Total to collect')} amount={total} strong />
        {AGE_LABELS.map((l, i) => <MoneyLine key={l} label={t(l)} amount={buckets[i]} />)}
      </Card>
      <Card padded={false} style={styles.card}>
        {rows.length ? rows.map((r, i) => (
          <View key={r.partyId}>
            {i ? <Divider /> : null}
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Body numberOfLines={1}>{r.name}</Body>
                {r.village ? <Caption>{r.village}</Caption> : null}
                {r.buckets[3] ? <Caption style={{ color: colors.danger }}>{t('{amount} over 90 days', { amount: formatMoney(r.buckets[3]) })}</Caption> : null}
              </View>
              <Body style={r.total < 0 ? { color: colors.success } : null}>{r.total < 0 ? t('Advance {amount}', { amount: formatMoney(-r.total) }) : formatMoney(r.total)}</Body>
            </View>
          </View>
        )) : <Caption style={styles.empty}>{t('Nothing outstanding.')}</Caption>}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  dateRow: { justifyContent: 'space-between', marginTop: space.sm },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dateLabel: { flex: 1, textAlign: 'center' },
  card: { marginTop: space.md },
  divider: { marginVertical: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 52 },
  right: { alignItems: 'flex-end' },
  empty: { padding: space.lg, color: colors.ink600 },
  note: { color: colors.ink600, marginTop: space.md },
  badge: { alignSelf: 'flex-start', paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.sm, marginTop: 4 },
});

import { Image, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  ORDER_STATUS_LABELS, ORDER_STATUS_TONE, PAYMENT_STATUS_LABELS, PAYMENT_METHOD_LABELS,
} from '@storeflick/shared';
import { Body, Caption, Pill, Row, Touchable } from './ui.jsx';
import { colors, fonts, radius, space, type } from '../theme.js';
import { formatMoney, formatDate, initials, shortAgo } from '../lib/format.js';
import { msg } from '../lib/i18n.js';
import { useT } from '../state/locale.jsx';
import { DietMark } from './DietMark.jsx';
import { useAuth } from '../state/auth.jsx';
import { isRestaurant, restaurantStatusLabel } from '@storeflick/shared';

/** Shared pieces that know about the domain: orders, products, customers. */

/** An order's status; a restaurant's in kitchen words ("Preparing", "Ready for pickup"), from the same stored status. */
export const StatusPill = ({ status, pickup = false }) => {
  const t = useT();
  const { business } = useAuth();
  const label = isRestaurant(business) ? restaurantStatusLabel(status, pickup) : ORDER_STATUS_LABELS[status] ?? status;
  return <Pill label={t(label)} tone={ORDER_STATUS_TONE[status] ?? 'slate'} />;
};

export const PaymentPill = ({ paymentStatus, paymentMethod }) => {
  const t = useT();
  if (paymentStatus === 'NOT_REQUIRED') return <Pill label={t(PAYMENT_METHOD_LABELS[paymentMethod] ?? 'COD')} tone="slate" />;

  const tone = {
    PENDING_SUBMISSION: 'amber',
    PENDING_VERIFICATION: 'amber',
    VERIFIED: 'green',
    REJECTED: 'red',
    EXPIRED: 'slate',
  }[paymentStatus] ?? 'slate';

  return <Pill label={t(PAYMENT_STATUS_LABELS[paymentStatus] ?? paymentStatus)} tone={tone} />;
};

/**
 * A square image with a lettered fallback. Products without a photo are the norm on day
 * one, so the fallback is a designed state rather than a broken-image icon.
 */
export const Thumb = ({ uri, label, size = 52, icon = 'cube-outline' }) => {
  if (uri) {
    return <Image source={{ uri }} style={[styles.thumb, { width: size, height: size }]} resizeMode="cover" />;
  }
  return (
    <View style={[styles.thumb, styles.thumbFallback, { width: size, height: size }]}>
      {label ? (
        <Body style={styles.thumbInitials}>{initials(label)}</Body>
      ) : (
        <Ionicons name={icon} size={size * 0.42} color={colors.ink400} />
      )}
    </View>
  );
};

export const OrderRow = ({ order, onPress }) => {
  const t = useT();
  return (
  <Touchable onPress={onPress} style={styles.row} accessibilityLabel={t('Order {number}', { number: order.orderNumber })}>
    <Thumb uri={order.thumbUrl} icon="receipt-outline" />
    <View style={styles.rowBody}>
      {/* The name gets the row's full width (two lines): beside the total, a long name broke mid-word on a narrow
          phone with large text. The total leads the reference line instead; the item count follows it. */}
      <Body strong numberOfLines={2}>{order.customerName ?? order.customer?.name ?? t('Guest')}</Body>
      {/* The order number has its own line (sellers search by it, so it must never truncate); the total shares the
          short items-and-age line. */}
      <Caption numberOfLines={1}>{order.orderNumber}</Caption>
      <Row style={{ justifyContent: 'space-between' }} gap={space.sm}>
        <Caption numberOfLines={1} style={{ flex: 1 }}>
          {order.itemCount ? `${t(order.itemCount === 1 ? '{n} item' : '{n} items', { n: order.itemCount })} · ` : ''}{shortAgo(order.createdAt)}
        </Caption>
        <Body style={styles.money}>{formatMoney(order.total)}</Body>
      </Row>
      <Row gap={space.sm} style={styles.rowPills}>
        {/* "Verify payment" says everything "Awaiting payment" would, plus what to do about it. */}
        {order.paymentStatus === 'PENDING_VERIFICATION' && order.status === 'PENDING_PAYMENT'
          ? null
          : <StatusPill status={order.status} pickup={order.delivery?.kind === 'pickup'} />}
        {order.paymentStatus === 'PENDING_VERIFICATION' ? <Pill label={t('Verify payment')} tone="amber" /> : null}
        {order.duplicateUtr ? <Pill label={t('Duplicate reference')} tone="red" /> : null}
      </Row>
    </View>
    <Ionicons name="chevron-forward" size={18} color={colors.ink400} />
  </Touchable>
  );
};

/**
 * `kitchen`: a restaurant's dish. It shows its food mark, and instead of a stock count a switch for "sold out today",
 * which the cook flips from this list without opening the dish.
 */
export const ProductRow = ({ product, onPress, counterOnly = false, kitchen = null }) => {
  const t = useT();
  const stockDot = { in_stock: colors.success, low_stock: colors.warning, out_of_stock: colors.danger }[product.stockLabel] ?? colors.ink400;
  const stockText = {
    in_stock: t('{n} in stock', { n: product.stock }),
    low_stock: t('Only {n} left', { n: product.stock }),
    out_of_stock: t('Out of stock'),
  }[product.stockLabel] ?? t('{n} in stock', { n: product.stock });
  const off = product.mrp > product.price ? Math.round((1 - product.price / product.mrp) * 100) : 0;

  return (
    <Touchable onPress={onPress} style={styles.row} accessibilityLabel={product.name}>
      <View>
        <Thumb uri={product.thumbUrl} size={58} />
        {product.featured ? (
          <View style={styles.featuredBadge}>
            <Ionicons name="star" size={9} color="#ffffff" />
          </View>
        ) : null}
      </View>
      <View style={styles.rowBody}>
        <Row gap={space.xs} align="flex-start">
          {kitchen ? <View style={{ paddingTop: 3 }}><DietMark diet={product.diet} size={14} /></View> : null}
          <Body strong numberOfLines={2} style={{ flex: 1 }}>{product.name}</Body>
        </Row>
        {/* The item code, so a shopkeeper learns the codes they type at the counter. */}
        {product.sku && !kitchen ? (
          <Row gap={4}>
            <Ionicons name="barcode-outline" size={13} color={colors.ink500} />
            <Caption style={styles.code}>{product.sku}</Caption>
          </Row>
        ) : null}
        <Row gap={space.sm}>
          <Body style={styles.money}>{formatMoney(product.price)}</Body>
          {off > 0 ? <Caption style={styles.strike}>{formatMoney(product.mrp)}</Caption> : null}
          {off > 0 ? <Caption style={styles.off}>{t('{n}% off', { n: off })}</Caption> : null}
        </Row>
        <Row gap={6} style={styles.rowPills}>
          {kitchen ? (
            <Caption style={kitchen.soldOut ? { color: colors.danger } : { color: colors.success }}>{kitchen.soldOut ? t('Sold out today') : t('Available')}</Caption>
          ) : product.trackInventory ? (
            <>
              <View style={[styles.stockDot, { backgroundColor: stockDot }]} />
              <Caption style={{ color: stockDot === colors.ink400 ? colors.ink500 : stockDot }}>{stockText}</Caption>
            </>
          ) : (
            <Caption>{t('Made to order')}</Caption>
          )}
          {!product.active && !counterOnly ? <Pill label={t('Hidden')} tone="slate" style={{ marginLeft: space.xs }} /> : null}
        </Row>
      </View>
      {kitchen ? (
        <Touchable onPress={kitchen.onToggle} disabled={kitchen.busy} style={[styles.soldOutSwitch, kitchen.soldOut && styles.soldOutOn]}
          accessibilityRole="switch" accessibilityState={{ checked: kitchen.soldOut, busy: kitchen.busy }}
          accessibilityLabel={t('Sold out today')}>
          <Caption style={{ color: kitchen.soldOut ? '#ffffff' : colors.ink700, fontWeight: '600' }} numberOfLines={1}>
            {kitchen.soldOut ? t('Sold out') : t('Mark sold out')}
          </Caption>
        </Touchable>
      ) : <Ionicons name="chevron-forward" size={18} color={colors.ink400} />}
    </Touchable>
  );
};

export const CustomerRow = ({ customer, onPress }) => {
  const t = useT();
  return (
  <Touchable onPress={onPress} style={styles.row} accessibilityLabel={customer.name ?? customer.mobile}>
    <Thumb label={customer.name ?? '?'} size={44} />
    <View style={styles.rowBody}>
      {/* As in OrderRow: the name takes the full width, the spend sits on the detail line. */}
      <Body strong numberOfLines={2}>{customer.name ?? t('Guest')}</Body>
      <Row style={{ justifyContent: 'space-between' }} gap={space.sm}>
        <Caption numberOfLines={1} style={{ flex: 1 }}>
          {customer.mobile ?? '—'}
          {customer.city ? ` · ${customer.city}` : ''}
          {customer.lastOrderAt ? ` · ${shortAgo(customer.lastOrderAt)}` : ''}
        </Caption>
        <Body style={styles.money}>{formatMoney(customer.totalSpend)}</Body>
      </Row>
      <Row gap={space.sm} style={styles.rowPills}>
        <Pill label={t(customer.orderCount === 1 ? '{n} order' : '{n} orders', { n: customer.orderCount })} tone="slate" />
        {customer.blocked ? <Pill label={t('Blocked')} tone="red" /> : null}
        {customer.cancelledCount > 1 ? <Pill label={t('{n} cancelled', { n: customer.cancelledCount })} tone="amber" /> : null}
      </Row>
    </View>
    <Ionicons name="chevron-forward" size={18} color={colors.ink400} />
  </Touchable>
  );
};

/** A labelled figure. `delta` is a signed percentage against the comparison period. */
export const Stat = ({ label, value, delta, style }) => {
  const t = useT();
  return (
  <View style={[styles.stat, style]}>
    <Caption>{label}</Caption>
    <Body style={styles.statValue}>{value}</Body>
    {typeof delta === 'number' && delta !== 0 ? (
      <Row gap={2}>
        <Ionicons
          name={delta > 0 ? 'trending-up' : 'trending-down'}
          size={13}
          color={delta > 0 ? colors.success : colors.danger}
        />
        <Caption style={{ color: delta > 0 ? colors.success : colors.danger }}>
          {t('{n}% vs yesterday', { n: Math.abs(delta) })}
        </Caption>
      </Row>
    ) : (
      <Caption>—</Caption>
    )}
  </View>
  );
};

export const SectionHeader = ({ title, action, onAction }) => (
  <Row style={styles.sectionHeader}>
    <Body strong style={{ flex: 1 }}>{title}</Body>
    {action ? (
      <Touchable onPress={onAction} accessibilityLabel={action}>
        <Body style={styles.sectionAction}>{action}</Body>
      </Touchable>
    ) : null}
  </Row>
);

/**
 * The order's journey as a vertical timeline.
 *
 * The happy path is a fixed spine — placed, confirmed, preparing, on its way, delivered —
 * and each milestone is marked done, current, or still to come. This is the difference
 * between a merchant reading a status word and *seeing* where an order sits and what
 * happens next. A cancelled or rejected order breaks the spine with a red terminal marker
 * rather than pretending it is still travelling.
 *
 * `order.timeline` supplies the real timestamps; the spine supplies the shape, so an order
 * that skipped a step still reads as continuous.
 */
const ORDER_SPINE = [
  { key: 'placed', label: msg('Order placed'), matches: ['NEW', 'PENDING_PAYMENT'] },
  { key: 'confirmed', label: msg('Confirmed'), matches: ['PAYMENT_VERIFIED', 'CONFIRMED'] },
  { key: 'preparing', label: msg('Preparing'), matches: ['PREPARING', 'READY_TO_SHIP'] },
  { key: 'shipped', label: msg('On its way'), matches: ['SHIPPED'] },
  { key: 'delivered', label: msg('Delivered'), matches: ['DELIVERED'] },
];

const SPINE_INDEX = ORDER_SPINE.reduce((acc, step, i) => {
  step.matches.forEach((s) => { acc[s] = i; }); return acc;
}, {});

export const OrderTimeline = ({ order }) => {
  // The owner API sends the order as stored, so its status changes are `history`; `timeline` is the customer shape.
  const history = order.history ?? order.timeline ?? [];
  const timeFor = (matches) => {
    const entry = [...history].reverse().find((e) => matches.includes(e.status));
    return entry?.at ?? null;
  };

  const terminal = order.status === 'CANCELLED' || order.status === 'REJECTED';
  const currentIndex = SPINE_INDEX[order.status] ?? (terminal ? -1 : 0);

  const rows = ORDER_SPINE.map((step, index) => {
    const at = timeFor(step.matches);
    // The current step is still happening, except the last one: a delivered order is finished, not in progress.
    const finished = index === currentIndex && index === ORDER_SPINE.length - 1;
    let state = 'todo';
    if (at || index < currentIndex || finished) state = 'done';
    if (index === currentIndex && !terminal && !finished) state = 'active';
    return { ...step, at, state };
  });

  if (terminal) {
    const at = timeFor([order.status]);
    rows.push({
      key: 'terminal',
      label: order.status === 'CANCELLED' ? msg('Cancelled') : msg('Payment rejected'),
      at,
      state: 'cancelled',
    });
  }

  return (
    <View>
      {rows.map((row, index) => (
        <TimelineStep key={row.key} row={row} last={index === rows.length - 1} />
      ))}
    </View>
  );
};

const TimelineStep = ({ row, last }) => {
  const t = useT();
  const done = row.state === 'done';
  const active = row.state === 'active';
  const cancelled = row.state === 'cancelled';

  const dotColor = cancelled ? colors.danger : done ? colors.success : active ? colors.accent600 : colors.surface;
  const railColor = done ? colors.success : colors.ink200;

  return (
    <Row align="flex-start" gap={space.md} style={styles.tlRow}>
      <View style={styles.tlMarker}>
        <View style={[styles.tlDot, { backgroundColor: dotColor, borderColor: cancelled ? colors.danger : done ? colors.success : active ? colors.accent600 : colors.lineStrong }]}>
          {done ? <Ionicons name="checkmark" size={12} color="#ffffff" /> : null}
          {cancelled ? <Ionicons name="close" size={12} color="#ffffff" /> : null}
          {active ? <View style={styles.tlActiveCore} /> : null}
        </View>
        {!last ? <View style={[styles.tlRail, { backgroundColor: railColor }]} /> : null}
      </View>
      <View style={[styles.tlBody, last && { paddingBottom: 0 }]}>
        <Body strong style={[styles.tlLabel, !done && !active && !cancelled && styles.tlLabelMuted]}>{t(row.label)}</Body>
        {row.at ? <Caption>{formatDate(row.at)}</Caption> : active ? <Caption style={{ color: colors.accent700 }}>{t('In progress')}</Caption> : null}
      </View>
    </Row>
  );
};

const styles = StyleSheet.create({
  soldOutSwitch: { minHeight: 40, minWidth: 92, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  soldOutOn: { backgroundColor: colors.danger, borderColor: colors.danger },
  code: { color: colors.ink500, letterSpacing: 0.3 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    backgroundColor: colors.surface,
  },
  rowBody: { flex: 1, gap: 3 },
  rowPills: { marginTop: 2, flexWrap: 'wrap' },
  money: { ...type.money, color: colors.ink900 },
  strike: { textDecorationLine: 'line-through', color: colors.ink400 },
  off: { color: colors.success },
  stockDot: { width: 7, height: 7, borderRadius: 4 },
  featuredBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.accent600,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.surface,
  },

  thumb: { borderRadius: radius.md, backgroundColor: colors.ink200 },
  thumbFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent50 },
  thumbInitials: { ...type.bodyStrong, color: colors.accent700 },

  stat: { flex: 1, gap: 2 },
  statValue: { ...type.title, fontSize: 24, color: colors.ink900 },

  sectionHeader: { marginTop: space.xxl, marginBottom: space.md },
  sectionAction: { ...type.label, color: colors.accent700 },

  tlRow: {},
  tlMarker: { alignItems: 'center', width: 24 },
  tlDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tlActiveCore: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent600 },
  tlRail: { flex: 1, width: 2, minHeight: 18, backgroundColor: colors.ink200, marginVertical: 3, borderRadius: 2 },
  tlBody: { flex: 1, paddingBottom: space.lg, paddingTop: 2 },
  tlLabel: { ...type.bodyStrong, fontFamily: fonts.semibold },
  tlLabelMuted: { color: colors.ink400 },
});

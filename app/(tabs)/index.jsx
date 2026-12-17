import { useEffect, useRef, useState } from 'react';
import { Alert as RNAlert, Linking, Share, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen } from '../../src/components/Screen.jsx';
import {
  Body, Caption, Card, Display, Divider, ErrorState, Figure, Heading, Row, StatusDot, Touchable,
} from '../../src/components/ui.jsx';
import { OrderRow } from '../../src/components/domain.jsx';
import { PlanBanner } from '../../src/components/PlanBanner.jsx';
import { AdBanner } from '../../src/components/AdBanner.jsx';
import { Checklist } from '../../src/components/Stepper.jsx';
import { SkeletonList, SkeletonStats } from '../../src/components/Skeleton.jsx';
import { FadeIn, Stagger, haptic } from '../../src/components/motion.jsx';
import { useToast } from '../../src/components/Toast.jsx';
import { useAuth } from '../../src/state/auth.jsx';
import { usePlan } from '../../src/state/plan.jsx';
import { useT } from '../../src/state/locale.jsx';
import { msg } from '../../src/lib/i18n.js';
import { BookCard } from '../../src/components/book.jsx';
import { ExpiryAlertCard, LowStockCard, useAgriBook } from '../../src/components/agri.jsx';
import { ServiceDueCard, useGarageBook, useServiceNudge } from '../../src/components/garage.jsx';
import { useAction, useAsync, useRefreshOnFocus } from '../../src/lib/useAsync.js';
import { pickAndSaveLogo } from '../../src/lib/upload.js';
import {
  analytics, businesses as businessesApi, notifications as notificationsApi, products as productsApi,
} from '../../src/api/endpoints.js';
import { formatMoney, percentChange } from '../../src/lib/format.js';
import { storeUrl as storeAddress, storeHostname } from '../../src/lib/storefront.js';
import { TAB_BAR_HEIGHT, colors, fonts, radius, space, type } from '../../src/theme.js';

/**
 * Home — the merchant's command center.
 *
 * Ordered by what a merchant opens the app to answer, in order: is my store on and can I
 * reach it, is anything waiting on me, and how is business today. A brand-new store with
 * nothing to sell gets a setup path instead of empty stat cards — the dashboard's job on
 * day one is to get the merchant to their first product, not to show them three zeroes.
 *
 * The store strip at the top is the through-line from the launch screen: the same live
 * dot, the same address, the same open/share actions. The merchant lands here straight
 * after watching their store go live, and it is still right there.
 */

/**
 * One tap to the store settings a merchant returns to most. Orders, Products, Customers and
 * Account are tabs, the store opens from the card above, and payments to verify appear in
 * the attention list — so none of those is repeated here.
 */
const SHORTCUTS = [
  { label: 'Categories', icon: 'folder-outline', href: '/categories' },
  { label: 'Coupons', icon: 'ticket-outline', href: '/coupons' },
  { label: 'Delivery', icon: 'bicycle-outline', href: '/settings/delivery' },
  { label: 'Analytics', icon: 'bar-chart-outline', href: '/analytics' },
];

export default function Home() {
  const { books } = usePlan();
  return books ? <BooksHome /> : <Dashboard />;
}

const BOOK_TILES = [
  { label: msg('Search'), icon: 'search-outline', href: '/book/search' },
  { label: msg('Day book'), icon: 'book-outline', href: '/book' },
  { label: msg('Expense'), icon: 'wallet-outline', href: { pathname: '/book/entry', params: { kind: 'expense' } } },
  { label: msg('Reports'), icon: 'bar-chart-outline', href: '/book/report' },
];

/** A fertilizer shop's shortcuts: buying in, stock by batch, and the GST and accounts reports. */
const AGRI_TILES = [
  { label: msg('Purchase'), icon: 'cart-outline', href: { pathname: '/book/entry', params: { kind: 'purchase' } } },
  { label: msg('Stock'), icon: 'cube-outline', href: { pathname: '/book/accounts', params: { tab: 'stock' } } },
  { label: msg('GST & accounts'), icon: 'calculator-outline', href: '/book/accounts' },
  { label: msg('Day book'), icon: 'book-outline', href: '/book' },
];

/** A garage's shortcuts: an estimate before the work, service reminders, its vehicles, and the day book. */
const GARAGE_TILES = [
  { label: msg('Estimate'), icon: 'document-text-outline', href: { pathname: '/book/entry', params: { kind: 'estimate' } } },
  { label: msg('Service due'), icon: 'construct-outline', href: '/garage' },
  { label: msg('Vehicles'), icon: 'car-sport-outline', href: { pathname: '/garage', params: { tab: 'vehicles' } } },
  { label: msg('Day book'), icon: 'book-outline', href: '/book' },
];

/**
 * Home for a khata-only shop: bills, khata and expenses, nothing about an online store but one card that offers it.
 * The card turns the store on in the app only: no plan, price or link (see src/state/plan.jsx).
 */
function BooksHome() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const across = width / fontScale < 300 ? 2 : 4;
  const toast = useToast();
  const { business, user } = useAuth();
  const { status, setUsage, agri, garage, paidBooks } = usePlan();
  const t = useT();
  const { run: turnOn, pending: turning } = useAction(() => setUsage('store'));
  const agriBook = useAgriBook(agri);
  const garageBook = useGarageBook(garage);
  useServiceNudge(garage ? garageBook : null);

  const offerStore = () => RNAlert.alert(
    t('Start your online store?'),
    status?.trialAvailable
      ? t('You get a 3-day free trial of the website. Your khata stays free.')
      : t('Your free trial has been used, so the website stays locked until you have a plan. You can come back to khata only at any time.'),
    [
      { text: t('Not now'), style: 'cancel' },
      { text: t('Start'), onPress: () => turnOn().catch((error) => toast.error(error?.message ?? t('Could not start the online store'))) },
    ],
  );

  return (
    <Screen contentStyle={{ paddingTop: insets.top + space.md }}>
      <View style={styles.header}>
        <Caption>{t(greeting())}, {firstName(user?.name)}</Caption>
        <Display style={styles.storeName} numberOfLines={1}>{business?.name ?? t('Your shop')}</Display>
      </View>

      {paidBooks ? <PlanBanner /> : null}
      {garage ? <ServiceDueCard book={garageBook} onOpen={() => router.push('/garage')} /> : null}
      {agriBook ? (
        <>
          <ExpiryAlertCard stock={agriBook.stock} today={agriBook.today} onOpen={() => router.push({ pathname: '/book/accounts', params: { tab: 'stock' } })} />
          <LowStockCard alerts={agriBook.lowStock}
            onOpen={() => router.push({ pathname: '/book/accounts', params: { tab: 'stock', only: 'low' } })} />
        </>
      ) : null}

      <BookCard
        onOpen={() => router.push('/book')}
        onBill={() => router.push({ pathname: '/book/entry', params: { kind: 'sale' } })}
        onKhata={() => router.push('/khata')}
        onStaff={() => router.push('/staff')}
      />

      <View style={styles.grid}>
        {(agri ? AGRI_TILES : garage ? GARAGE_TILES : BOOK_TILES).map((item) => (
          <Touchable key={item.label} onPress={() => router.push(item.href)} accessibilityLabel={t(item.label)}
            style={[styles.gridTile, across === 2 && styles.gridTileWide]}>
            <View style={styles.gridIcon}><Ionicons name={item.icon} size={22} color={colors.accent700} /></View>
            <Caption numberOfLines={1} style={styles.gridLabel}>{t(item.label)}</Caption>
          </Touchable>
        ))}
      </View>

      {paidBooks || garage ? null : <Card style={[styles.emptyOrders, { marginTop: space.lg }]}>
        <View style={styles.emptyIcon}><Ionicons name="storefront-outline" size={22} color={colors.accent700} /></View>
        <View style={{ flex: 1 }}>
          <Body strong>{t('Sell online too')}</Body>
          <Caption>{t('Your own website with your products, and orders on WhatsApp.')}</Caption>
        </View>
        <Touchable onPress={offerStore} disabled={turning} accessibilityLabel={t('Start online store')} style={[styles.viewButton, styles.hugButton]}>
          <Body strong style={styles.viewText}>{turning ? '…' : t('Start')}</Body>
        </Touchable>
      </Card>}

      {/* Bill book home (khata only, fertilizer and garage): one ad in the empty space below the shortcuts. */}
      <AdBanner bottomControls={TAB_BAR_HEIGHT} />
    </Screen>
  );
}

function Dashboard() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Width in units of text: a narrow phone with large text fits two shortcuts across, not four ("Catego…").
  const { width, fontScale } = useWindowDimensions();
  const shortcutsAcross = width / fontScale < 300 ? 2 : 4;
  const toast = useToast();
  const { businessId, business, user, refreshUser } = useAuth();
  const [publishing, setPublishing] = useState(false);

  const { data, error, loading, refreshing, onRefresh, reload } = useAsync(
    () => (businessId ? analytics.dashboard(businessId) : Promise.resolve(null)),
    [businessId],
  );

  // One cheap call answers "has this merchant added anything yet", which decides between
  // the setup path and the running dashboard. Kept separate so it resolves independently.
  const { data: firstProducts, error: firstProductsError, reload: reloadFirstProducts } = useAsync(
    () => (businessId ? productsApi.list(businessId, { limit: 1 }) : Promise.resolve(null)),
    [businessId],
  );
  const hasProducts = (firstProducts?.items?.length ?? 0) > 0;

  // That check decides the whole layout, so a failure (a slow cold start on the server,
  // a dropped request) is retried a few times rather than taken to mean "has products".
  const [productRetries, setProductRetries] = useState(0);
  // `reload` is a new function each render; the timer must not restart on every one.
  const retryProducts = useRef(reloadFirstProducts);
  retryProducts.current = reloadFirstProducts;
  useEffect(() => {
    if (!firstProductsError || productRetries >= 3) return undefined;
    const timer = setTimeout(() => {
      setProductRetries((n) => n + 1);
      retryProducts.current();
    }, 1500 * (productRetries + 1));
    return () => clearTimeout(timer);
  }, [firstProductsError, productRetries]);

  // The bell's count. Cosmetic: if it fails, the bell simply shows no number.
  const { data: unread, reload: reloadUnread } = useAsync(
    () => (businessId ? notificationsApi.unreadCount(businessId).catch(() => null) : Promise.resolve(null)),
    [businessId],
  );
  const unreadCount = unread?.unread ?? 0;

  // Coming back from an order detail should show the new status, not a cached row. While the
  // store has no products yet, the product check is repeated too, so the setup card goes
  // away once the merchant comes back from adding their first one; after that it costs nothing.
  useFocusEffect(useRefreshOnFocus(() => {
    reload();
    reloadUnread();
    if (!hasProducts) reloadFirstProducts();
  }));

  const refreshAll = () => {
    onRefresh();
    reloadUnread();
    if (!hasProducts) reloadFirstProducts();
    // Opened offline, the owner and store never loaded; a pull is the natural moment to retry.
    if (!user) refreshUser();
  };

  const storeUrl = business?.slug ? storeAddress(business.slug) : null;

  const { run: uploadLogo, pending: uploadingLogo } = useAction(async () => {
    const saved = await pickAndSaveLogo(businessId);
    if (!saved) return;
    // The session carries the logo; refreshing it ticks the step off.
    await refreshUser();
    haptic.success();
    toast.success('Logo saved');
  });

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;

  const today = data?.today ?? {};
  const yesterday = data?.yesterday ?? {};
  const pending = data?.pending ?? {};
  const hasOrders = (data?.recentOrders?.length ?? 0) > 0;
  const isNew = firstProducts != null && !hasProducts && !hasOrders;
  // Until the product check has answered, a store with no orders could be brand new or
  // running: neither layout is shown, so the setup card never flips to "Today" and back.
  // Once the retries are spent it falls back to the running layout.
  const layoutUnknown = firstProducts == null && !hasOrders && productRetries < 3;

  const actions = [
    { key: 'newOrders', label: 'New orders', count: pending.newOrders, icon: 'sparkles', href: '/(tabs)/orders?status=NEW' },
    { key: 'verify', label: 'Payments to verify', count: pending.awaitingPaymentVerification, icon: 'shield-checkmark', href: '/(tabs)/orders?paymentStatus=PENDING_VERIFICATION' },
    { key: 'toShip', label: 'Ready to ship', count: pending.toShip, icon: 'cube', href: '/(tabs)/orders?status=CONFIRMED' },
    { key: 'lowStock', label: 'Low on stock', count: pending.lowStock, icon: 'trending-down', href: '/(tabs)/products?stock=low' },
  ].filter((a) => a.count > 0);

  const shareStore = async () => {
    if (!storeUrl) return;
    haptic.tap();
    try {
      await Share.share({ message: `Shop with ${business?.name ?? 'us'}: ${storeUrl}`, url: storeUrl });
    } catch { /* dismissed */ }
  };

  // `active` once published. A store made in setup starts as a draft, and saying "Live"
  // over a draft would send merchants to share a link that does not work yet.
  const isLive = business?.status === 'active';

  const publish = async () => {
    setPublishing(true);
    try {
      await businessesApi.publish(businessId);
      await refreshUser();
      haptic.success();
      toast.success('Your store is live');
    } catch (error) {
      // The API answers with what is missing ("Add your UPI ID"); that is the useful part.
      toast.error(error?.details?.[0]?.message ?? error?.message ?? 'Could not publish your store');
    } finally {
      setPublishing(false);
    }
  };

  const openStore = () => storeUrl && Linking.openURL(storeUrl).catch(() => toast.error('Could not open your store'));

  return (
    <Screen refreshing={refreshing} onRefresh={refreshAll} contentStyle={{ paddingTop: insets.top + space.md }}>
      <Row style={styles.header}>
        <View style={{ flex: 1 }}>
          <Caption>{greeting()}, {firstName(user?.name)}</Caption>
          <Display style={styles.storeName} numberOfLines={1}>{business?.name ?? 'Your store'}</Display>
        </View>
        <Touchable
          onPress={() => router.push('/notifications')}
          accessibilityLabel={unreadCount ? `Activity, ${unreadCount} unread` : 'Activity'}
          style={styles.iconButton}
        >
          <Ionicons name="notifications-outline" size={22} color={colors.ink700} />
          {unreadCount ? (
            <View style={styles.bellBadge}>
              <Caption style={styles.bellBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Caption>
            </View>
          ) : null}
        </Touchable>
      </Row>

      {/* The store: its state, its address, and the two things done with it. */}
      <FadeIn>
        <View style={styles.storeStrip}>
          <Row>
            <StatusDot live={isLive} size={9} />
            <Body strong style={[styles.storeLive, !isLive && styles.storeDraft]}>{isLive ? 'Live' : 'Not published'}</Body>
            <View style={{ flex: 1 }} />
            <Touchable onPress={shareStore} accessibilityLabel="Share store" style={styles.stripButton}>
              <Ionicons name="share-social-outline" size={16} color={colors.accent700} />
            </Touchable>
          </Row>
          <Caption numberOfLines={1} style={styles.storeUrl}>{business?.slug ? storeHostname(business.slug) : ''}</Caption>
          <Row gap={space.sm}>
            <Touchable onPress={openStore} accessibilityLabel="View store" style={styles.viewButton}>
              <Ionicons name="open-outline" size={17} color={colors.accent700} />
              <Body strong style={styles.viewText}>View store</Body>
            </Touchable>
            {!isLive ? (
              // Quieter while the setup card is showing: adding a product comes first there.
              <Touchable
                onPress={publish}
                disabled={publishing}
                accessibilityLabel="Publish store"
                style={[styles.publishButton, isNew && styles.publishButtonQuiet]}
              >
                <Body strong style={[styles.publishText, isNew && styles.publishTextQuiet]}>
                  {publishing ? 'Publishing…' : 'Publish'}
                </Body>
              </Touchable>
            ) : null}
          </Row>
        </View>
      </FadeIn>

      <PlanBanner />

      {isNew ? (
        <SetupCard
          isLive={isLive}
          hasLogo={Boolean(business?.logoKey)}
          uploadingLogo={uploadingLogo}
          onUploadLogo={() => uploadLogo().catch((err) => toast.error(err?.status === 0 ? 'Unable to upload. Please check your internet connection and try again.' : err?.message ?? 'Could not save the logo'))}
          onAddProduct={() => router.push('/products/new')}
          onShare={shareStore}
        />
      ) : null}

      {actions.length ? (
        <FadeIn>
          <Card padded={false} style={styles.actionCard}>
            {actions.map((action, index) => (
              <View key={action.key}>
                {index > 0 ? <Divider /> : null}
                <Touchable onPress={() => router.push(action.href)} style={styles.actionRow}>
                  <View style={styles.actionIcon}>
                    <Ionicons name={action.icon} size={17} color={colors.accent700} />
                  </View>
                  <Body strong style={{ flex: 1 }}>{action.label}</Body>
                  <View style={styles.countPill}>
                    <Body style={styles.countText}>{action.count}</Body>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.ink400} />
                </Touchable>
              </View>
            ))}
          </Card>
        </FadeIn>
      ) : null}

      <BookCard
        onOpen={() => router.push('/book')}
        onBill={() => router.push({ pathname: '/book/entry', params: { kind: 'sale' } })}
        onKhata={() => router.push('/khata')}
        onStaff={() => router.push('/staff')}
      />

      <SectionHeader title="Manage your store" />
      <FadeIn>
        <View style={styles.grid}>
          {SHORTCUTS.map((item) => (
            <Touchable
              key={item.label}
              onPress={() => router.push(item.href)}
              accessibilityLabel={item.label}
              style={[styles.gridTile, shortcutsAcross === 2 && styles.gridTileWide]}
            >
              <View style={styles.gridIcon}>
                <Ionicons name={item.icon} size={22} color={colors.accent700} />
              </View>
              <Caption numberOfLines={1} style={styles.gridLabel}>{item.label}</Caption>
            </Touchable>
          ))}
        </View>
      </FadeIn>

      {/* Day one: the setup card is the whole story. Three zeroes and an empty order list
          would only repeat "nothing yet" under it. */}
      {layoutUnknown ? (
        <View style={styles.pendingLayout}><SkeletonStats /></View>
      ) : isNew ? null : (
        <>
          {/* Today's business. The sales figure leads; orders and visitors support it. */}
          <SectionHeader title="Today" action="Full report" onAction={() => router.push('/analytics')} />
          {loading && !data ? (
            <SkeletonStats />
          ) : (
            <FadeIn>
              <Card style={styles.todayCard}>
                <Row style={styles.todayHead} align="flex-end">
                  <View style={{ flex: 1 }}>
                    <Caption>Sales today</Caption>
                    <Figure style={styles.salesFigure}>{formatMoney(today.sales ?? 0)}</Figure>
                  </View>
                  <Delta value={percentChange(today.sales ?? 0, yesterday.sales ?? 0)} />
                </Row>

                {data?.trend?.length ? <Sparkline points={data.trend.map((d) => d.sales)} /> : null}

                <Row style={styles.todayStats}>
                  <MiniStat label="Orders" value={String(today.orders ?? 0)} icon="receipt-outline" />
                  <View style={styles.statSplit} />
                  <MiniStat label="Visitors" value={String(today.visitors ?? 0)} icon="eye-outline" />
                  <View style={styles.statSplit} />
                  <MiniStat label="Views" value={String(today.pageViews ?? 0)} icon="albums-outline" />
                </Row>
              </Card>
            </FadeIn>
          )}

          <SectionHeader
            title="Recent orders"
            action={hasOrders ? 'See all' : undefined}
            onAction={() => router.push('/(tabs)/orders')}
          />
          {loading && !data ? (
            <SkeletonList count={3} />
          ) : hasOrders ? (
            <Card padded={false} style={styles.listCard}>
              <Stagger>
                {data.recentOrders.map((order, index) => (
                  <View key={order.orderId}>
                    {index > 0 ? <Divider /> : null}
                    <OrderRow order={order} onPress={() => router.push(`/orders/${order.orderId}`)} />
                  </View>
                ))}
              </Stagger>
            </Card>
          ) : (
            <Card style={styles.emptyOrders}>
              <View style={styles.emptyIcon}>
                <Ionicons name="receipt-outline" size={22} color={colors.accent700} />
              </View>
              <View style={{ flex: 1 }}>
                <Body strong>No orders yet</Body>
                <Caption>Share your store link and your first order will land here.</Caption>
              </View>
            </Card>
          )}
        </>
      )}

      {data?.lowStockProducts?.length ? (
        <>
          <SectionHeader title="Running low" action="Products" onAction={() => router.push('/(tabs)/products')} />
          <Card padded={false} style={styles.listCard}>
            {data.lowStockProducts.map((product, index) => (
              <View key={product.productId}>
                {index > 0 ? <Divider /> : null}
                <Touchable onPress={() => router.push(`/products/${product.productId}`)} style={styles.stockRow}>
                  <Body strong style={{ flex: 1 }} numberOfLines={1}>{product.name}</Body>
                  <Body style={[styles.stockCount, product.stock === 0 && { color: colors.danger }]}>
                    {product.stock === 0 ? 'Out of stock' : `${product.stock} left`}
                  </Body>
                  <Ionicons name="chevron-forward" size={18} color={colors.ink400} />
                </Touchable>
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

/**
 * The day-one path. Shown only until the merchant has a product or an order, then it
 * disappears for good — it is scaffolding, not a permanent widget.
 */
const SetupCard = ({ isLive, hasLogo, uploadingLogo, onUploadLogo, onAddProduct, onShare }) => (
  <FadeIn>
    <Card style={styles.setupCard}>
      <Caption style={styles.setupKicker}>GET YOUR STORE SELLING</Caption>
      <Heading style={styles.setupTitle}>A few steps to your first sale</Heading>
      <Body muted style={styles.setupBody}>
        {isLive
          ? 'Your store is live. Add something to sell so customers can order.'
          : 'Add something to sell, then publish your store so customers can order.'}
      </Body>

      <View style={styles.setupListWrap}>
        <Checklist
          items={[
            { key: 'created', label: 'Store created', hint: 'Done', state: 'done' },
            {
              key: 'logo',
              label: 'Upload your business logo',
              hint: hasLogo ? 'Done' : 'Shown at the top of your store',
              state: hasLogo ? 'done' : 'active',
              action: hasLogo ? undefined : { label: 'Upload logo', onPress: onUploadLogo, pending: uploadingLogo },
            },
            { key: 'product', label: 'Add your first product', hint: 'About a minute', state: 'active' },
            { key: 'share', label: 'Share your link with customers', state: 'todo' },
          ]}
        />
      </View>

      <Row gap={space.md}>
        <Touchable onPress={onAddProduct} style={styles.setupPrimary} accessibilityLabel="Add your first product">
          <Ionicons name="add" size={18} color="#ffffff" />
          <Body style={styles.setupPrimaryText}>Add product</Body>
        </Touchable>
        <Touchable onPress={onShare} style={styles.setupSecondary} accessibilityLabel="Share store">
          <Ionicons name="share-social-outline" size={17} color={colors.ink800} />
          <Body strong style={styles.setupSecondaryText}>Share</Body>
        </Touchable>
      </Row>
    </Card>
  </FadeIn>
);

/** A signed percentage chip against yesterday. Neutral when flat. */
const Delta = ({ value }) => {
  if (typeof value !== 'number' || value === 0) {
    return <Caption style={styles.deltaFlat}>vs yesterday</Caption>;
  }
  const up = value > 0;
  return (
    <View style={[styles.delta, { backgroundColor: up ? colors.successTint : colors.dangerTint }]}>
      <Ionicons name={up ? 'arrow-up' : 'arrow-down'} size={12} color={up ? colors.success : colors.danger} />
      <Caption style={[styles.deltaText, { color: up ? colors.success : colors.danger }]}>
        {Math.abs(value)}%
      </Caption>
    </View>
  );
};

const MiniStat = ({ label, value, icon }) => (
  <View style={styles.miniStat}>
    <Ionicons name={icon} size={15} color={colors.ink400} />
    <Body strong style={styles.miniValue}>{value}</Body>
    <Caption>{label}</Caption>
  </View>
);

const SectionHeader = ({ title, action, onAction }) => (
  <Row style={styles.sectionHeader}>
    <Heading style={{ flex: 1 }}>{title}</Heading>
    {action ? (
      <Touchable onPress={onAction} accessibilityLabel={action} haptics={null}>
        <Body style={styles.sectionAction}>{action}</Body>
      </Touchable>
    ) : null}
  </Row>
);

/**
 * A minimal 14-day bar chart drawn with views.
 *
 * A charting library would be the larger half of the bundle for one sparkline, and at this
 * size a bar per day reads better than a line anyway.
 */
const Sparkline = ({ points }) => {
  const max = Math.max(...points, 1);
  return (
    <View style={styles.sparkline} accessibilityLabel="Sales over the last fourteen days">
      {points.map((value, index) => (
        <View
          key={index}
          style={[
            styles.bar,
            {
              height: Math.max(3, (value / max) * 40),
              backgroundColor: index === points.length - 1 ? colors.accent600 : colors.accent200,
            },
          ]}
        />
      ))}
    </View>
  );
};

const greeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return msg('Good morning');
  if (hour < 17) return msg('Good afternoon');
  return msg('Good evening');
};

const firstName = (name) => String(name ?? '').trim().split(/\s+/)[0] || 'there';

const styles = StyleSheet.create({
  header: { marginBottom: space.lg },
  storeName: { fontSize: 26, lineHeight: 32, marginTop: 2 },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },

  bellBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.accent600,
    borderWidth: 2,
    borderColor: colors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeText: { color: '#ffffff', fontFamily: fonts.bold, fontSize: 10, lineHeight: 12 },

  storeStrip: {
    gap: space.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    padding: space.lg,
    marginBottom: space.lg,
  },
  storeLive: { color: colors.success, fontSize: 14 },
  storeDraft: { color: colors.ink600 },
  storeUrl: { marginBottom: space.xs },
  viewButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.accent50,
  },
  viewText: { color: colors.accent700, fontSize: 14.5 },
  /** Beside a line of text, a button only as wide as its word, so the text keeps the room. */
  hugButton: { flex: 0, paddingHorizontal: space.lg },
  publishButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.accent600,
  },
  publishText: { color: '#ffffff', fontSize: 14.5 },
  publishButtonQuiet: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.accent200 },
  publishTextQuiet: { color: colors.accent700 },

  // Four to a row at every width: tiles take a fixed share and the row spreads the rest as
  // gaps. A fixed 8pt gap plus 23% tiles overflowed by 1pt at 320pt and wrapped into 3+3+2.
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space.sm },
  gridTile: {
    width: '23.5%',
    alignItems: 'center',
    gap: space.xs,
    paddingVertical: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  gridIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.accent50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridTileWide: { width: '48.8%' },
  gridLabel: { ...type.caption, color: colors.ink700, fontSize: 11.5 },
  stripButton: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.accent50,
    alignItems: 'center',
    justifyContent: 'center',
  },

  setupCard: { marginBottom: space.lg, borderColor: colors.accent200, backgroundColor: colors.accent50 },
  setupKicker: { ...type.overline, color: colors.accent700, marginBottom: space.xs },
  setupTitle: { fontSize: 19 },
  setupBody: { marginTop: space.xs, marginBottom: space.lg },
  setupListWrap: { marginBottom: space.lg, paddingLeft: space.xs },
  setupPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.accent600,
  },
  setupPrimaryText: { ...type.bodyStrong, color: '#ffffff', fontSize: 15 },
  setupSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    height: 48,
    paddingHorizontal: space.xl,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.lineStrong,
  },
  setupSecondaryText: { color: colors.ink800 },

  actionCard: { overflow: 'hidden', marginBottom: space.xs },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.accent50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countPill: {
    minWidth: 26,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.accent600,
    alignItems: 'center',
  },
  countText: { color: '#ffffff', ...type.caption, fontFamily: fonts.bold },

  todayCard: {},
  todayHead: { marginBottom: space.md },
  salesFigure: { fontSize: 32, marginTop: 2 },
  delta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: space.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  deltaText: { fontFamily: fonts.bold },
  deltaFlat: { marginBottom: 4 },

  todayStats: {
    marginTop: space.lg,
    paddingTop: space.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  miniStat: { flex: 1, alignItems: 'center', gap: 3 },
  miniValue: { ...type.figure, fontSize: 20 },
  statSplit: { width: StyleSheet.hairlineWidth, backgroundColor: colors.line, alignSelf: 'stretch' },

  sectionHeader: { marginTop: space.xxl, marginBottom: space.md },
  pendingLayout: { marginTop: space.xxl },
  sectionAction: { ...type.label, color: colors.accent700 },

  listCard: { overflow: 'hidden' },
  emptyOrders: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  emptyIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.accent50,
    alignItems: 'center',
    justifyContent: 'center',
  },

  stockRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg },
  stockCount: { ...type.money, color: colors.warning },

  sparkline: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 44 },
  bar: { flex: 1, borderRadius: 3, minHeight: 3 },
});

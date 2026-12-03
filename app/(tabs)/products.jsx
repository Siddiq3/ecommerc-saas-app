import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { searchQuery } from '@storeflick/validation';
import { ListScreen, listColumn } from '../../src/components/Screen.jsx';
import { Body, Button, Display, Divider, EmptyState, ErrorState, Row, Touchable } from '../../src/components/ui.jsx';
import { ProductRow } from '../../src/components/domain.jsx';
import { usePlan } from '../../src/state/plan.jsx';
import { FilterChips, SearchBar } from '../../src/components/Filters.jsx';
import { SkeletonList } from '../../src/components/Skeleton.jsx';
import { useAuth } from '../../src/state/auth.jsx';
import { useT } from '../../src/state/locale.jsx';
import { msg } from '../../src/lib/i18n.js';
import { usePaginated } from '../../src/lib/usePaginated.js';
import { useRefreshOnFocus } from '../../src/lib/useAsync.js';
import { products as productsApi } from '../../src/api/endpoints.js';
import { colors, radius, space } from '../../src/theme.js';
import { isRestaurant, isSoldOutToday, istClock } from '@storeflick/shared';
import { useToast } from '../../src/components/Toast.jsx';

/**
 * The catalogue.
 *
 * The old screen stacked two separate filter rows (stock, then visibility) above the list —
 * seven chips over two lines before a merchant saw a single product. Stock state and
 * visibility are folded into one row here: "Hidden" sits alongside the stock filters because
 * a merchant thinks in one question ("show me which products?"), not two. Each stock filter
 * carries a tone, so "Low" and "Out" read as warnings in the filter bar itself.
 */

const FILTERS = [
  { value: 'all', label: msg('All') },
  { value: 'in', label: msg('In stock'), tone: 'success' },
  { value: 'low', label: msg('Low'), tone: 'warning' },
  { value: 'out', label: msg('Out'), tone: 'danger' },
  { value: 'hidden', label: msg('Hidden') },
];

/** Maps the single filter selection onto the two query params the API expects. */
const queryFor = (filter) =>
  filter === 'hidden' ? { active: 'false', stock: 'all' } : { active: 'all', stock: filter };

export default function Products() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { businessId, business } = useAuth();
  const params = useLocalSearchParams();
  const toast = useToast();
  const restaurant = isRestaurant(business);
  const [toggling, setToggling] = useState(null);
  const t = useT();
  // No website: "Hidden" (from the store) means nothing, so it is not offered as a filter or shown on rows.
  const { books, status } = usePlan();

  const [filter, setFilter] = useState(String(params.stock ?? 'all'));
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [searchError, setSearchError] = useState(null);

  /*
   * Debounced, and only sent when it matches the search format. A term the API would
   * refuse is shown as a message under the box instead of making a request that 400s.
   */
  useEffect(() => {
    const timer = setTimeout(() => {
      const result = searchQuery.safeParse(search);
      if (result.success) {
        setSearchError(null);
        setQuery(result.data ?? '');
      } else {
        setSearchError(result.error.issues[0].message);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (params.stock) setFilter(String(params.stock));
  }, [params.stock]);

  const { active, stock } = queryFor(filter);

  const list = usePaginated(
    (cursor) =>
      businessId
        ? productsApi.list(businessId, { stock, active, q: query || undefined, cursor, limit: 20 })
        : Promise.resolve({ items: [], nextCursor: null }),
    [businessId, filter, query],
  );

  useFocusEffect(useRefreshOnFocus(list.reload));

  /** "Sold out today" from the list: the dish greys out on the website at once and comes back tomorrow by itself. */
  const toggleSoldOut = async (item) => {
    const soldOutOn = isSoldOutToday(item) ? null : istClock().date;
    setToggling(item.productId);
    list.patchItem('productId', item.productId, { soldOutOn });
    try {
      await productsApi.update(businessId, item.productId, { soldOutOn });
    } catch (error) {
      list.patchItem('productId', item.productId, { soldOutOn: item.soldOutOn ?? null });
      toast.error(error?.message ?? t('Something went wrong. Try again.'));
    } finally {
      setToggling(null);
    }
  };

  const filtered = query || filter !== 'all';

  const header = (
    <View style={styles.header}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Display style={styles.title}>{t('Products')}</Display>
        <Row gap={space.sm} style={{ marginBottom: space.md }}>
          <Touchable
            onPress={() => router.push('/categories')}
            accessibilityLabel={t('Categories')}
            style={styles.iconButton}
          >
            <Ionicons name="folder-outline" size={18} color={colors.ink700} />
            <Body style={styles.iconButtonText}>{t('Categories')}</Body>
          </Touchable>
          <Touchable
            onPress={() => router.push('/products/scan-card')}
            accessibilityLabel={t('Counter scan card')}
            style={styles.iconOnly}
          >
            <Ionicons name="barcode-outline" size={20} color={colors.ink700} />
          </Touchable>
          <Touchable
            onPress={() => router.push('/products/import')}
            accessibilityLabel={t('Import products')}
            style={styles.iconButton}
          >
            <Ionicons name="cloud-download-outline" size={18} color={colors.ink700} />
            <Body style={styles.iconButtonText}>{t('Import')}</Body>
          </Touchable>
        </Row>
      </Row>
      {business?.role === 'owner' && status?.features?.smartStock ? (
        <Button title="Scan supplier bill" variant="secondary" onPress={() => router.push('/products/smart-stock')} />
      ) : null}
      <SearchBar value={search} onChange={setSearch} error={searchError} placeholder={msg('Search products')} />
      <FilterChips options={books ? FILTERS.filter((f) => f.value !== 'hidden') : FILTERS} value={filter} onChange={setFilter} />
    </View>
  );

  // One list for every state, so the search box keeps focus while a new query loads.
  return (
    <ListScreen
      footer={(
        <Button
          title={t('Add product')}
          icon={<Ionicons name="add" size={20} color="#ffffff" />}
          onPress={() => router.push('/products/new')}
        />
      )}
    >
      <FlatList
        data={list.items}
        keyExtractor={(item) => item.productId}
        renderItem={({ item }) => (
          <ProductRow product={item} counterOnly={books} onPress={() => router.push(`/products/${item.productId}`)}
            kitchen={restaurant ? {
              soldOut: isSoldOutToday(item),
              busy: toggling === item.productId,
              onToggle: () => toggleSoldOut(item),
            } : null} />
        )}
        ItemSeparatorComponent={Divider}
        ListHeaderComponent={header}
        ListHeaderComponentStyle={{ paddingHorizontal: space.lg }}
        contentContainerStyle={[styles.content, listColumn, { paddingTop: insets.top + space.md, paddingBottom: space.xxl }]}
        style={styles.list}
        refreshControl={(
          <RefreshControl refreshing={list.refreshing} onRefresh={list.onRefresh} tintColor={colors.accent600} colors={[colors.accent600]} />
        )}
        onEndReached={list.loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={list.loadingMore ? <ActivityIndicator style={styles.more} color={colors.accent600} /> : null}
        ListEmptyComponent={
          list.loading ? (
            <View style={styles.skeleton}><SkeletonList count={6} thumb={58} /></View>
          ) : list.error ? (
            <ErrorState error={list.error} onRetry={list.reload} />
          ) : (
            <EmptyState
              icon={filtered ? '🔍' : '🏷️'}
              tint={filtered ? colors.sunken : colors.accent50}
              title={filtered ? t('Nothing matches') : t('Your catalogue is empty')}
              message={
                filtered
                  ? t('Try a different filter or search term.')
                  : books ? t('Add what you sell. Each product gets a code to type or scan on a bill.')
                  : t('Add your first product and your store is ready to take orders.')
              }
              action={
                filtered ? null : (
                  <View style={{ gap: space.sm, alignSelf: 'stretch' }}>
                    <Button title={t('Add your first product')} onPress={() => router.push('/products/new')} />
                    <Button title={books ? t('Import from a file') : t('Import from another website')} variant="secondary" onPress={() => router.push('/products/import')} />
                  </View>
                )
              }
            />
          )
        }
      />
    </ListScreen>
  );
}

const styles = StyleSheet.create({
  iconOnly: { width: 44, height: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  list: { backgroundColor: colors.canvas },
  content: { backgroundColor: colors.canvas, flexGrow: 1 },
  header: { paddingBottom: space.sm, backgroundColor: colors.canvas },
  title: { fontSize: 28, marginBottom: space.md },
  iconButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  iconButtonText: { fontSize: 13, color: colors.ink700 },
  more: { paddingVertical: space.xl },
  skeleton: { paddingHorizontal: space.lg },
});

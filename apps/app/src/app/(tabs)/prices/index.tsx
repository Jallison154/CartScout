import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import type { ProductWithPrices } from '@cartscout/shared';
import { Body, EmptyState, ErrorState, Field, Loading, Muted, Row, StoreDot } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { cheapest, formatMoney, storeColor, storeName, timeAgo } from '@/lib/format';
import { useProducts, useStores } from '@/lib/queries';
import { useDebounced } from '@/lib/useDebounced';
import { CATEGORY_META, radius, space, useTheme } from '@/lib/theme';

export default function PricesScreen() {
  const { c } = useTheme();
  const [query, setQuery] = useState('');
  const q = useDebounced(query.trim(), 200);
  const products = useProducts(q);
  const stores = useStores();

  return (
    <>
      <Stack.Screen options={{ title: 'Prices' }} />
      <FlatList
        style={{ backgroundColor: c.bg }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        data={products.data ?? []}
        keyExtractor={(p) => String(p.id)}
        refreshControl={<RefreshControl refreshing={products.isRefetching} onRefresh={() => void products.refetch()} tintColor={c.primary} />}
        ListHeaderComponent={
          <View style={{ marginBottom: space.md, gap: space.sm }}>
            <Field value={query} onChangeText={setQuery} placeholder="Search everything you’ve bought" autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search" />
            {products.data?.length ? <Muted style={{ fontSize: 13 }}>{products.data.length} products · tap one to see and edit its prices</Muted> : null}
          </View>
        }
        ListEmptyComponent={
          products.isPending ? (
            <Loading />
          ) : products.isError ? (
            <ErrorState message={errorMessage(products.error)} onRetry={() => products.refetch()} />
          ) : q ? (
            <EmptyState icon="search" title={`No “${q}”`} message="Products appear here once they’re on a list, scanned, or read from a receipt." />
          ) : (
            <EmptyState icon="pricetags-outline" title="Your price book is empty" message="Every item you add to a list lands here, with the prices you’ve collected at each store." />
          )
        }
        ItemSeparatorComponent={() => <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginLeft: 60 }} />}
        renderItem={({ item }) => <ProductRow product={item} storeNameOf={(id) => storeName(stores.data, id)} storeColorOf={(id) => storeColor(stores.data, id)} />}
      />
    </>
  );
}

function ProductRow({ product, storeNameOf, storeColorOf }: { product: ProductWithPrices; storeNameOf: (id: number) => string; storeColorOf: (id: number) => string }) {
  const { c } = useTheme();
  const meta = CATEGORY_META[product.category];
  const best = cheapest(product.prices);
  const spread = product.prices.length > 1 ? Math.max(...product.prices.map((p) => p.price)) - (best?.price ?? 0) : 0;
  return (
    <Pressable onPress={() => router.push(`/prices/${product.id}`)} style={({ pressed }) => [styles.row, { backgroundColor: pressed ? c.surfaceAlt : c.bg }]}>
      <View style={[styles.icon, { backgroundColor: meta.tint + '22' }]}>
        <Ionicons name={meta.icon as never} size={18} color={meta.tint} />
      </View>
      <View style={{ flex: 1 }}>
        <Body style={{ fontWeight: '600' }} numberOfLines={1}>{product.name}</Body>
        <Muted style={{ fontSize: 13 }} numberOfLines={1}>
          {product.prices.length === 0 ? 'No prices yet' : `${product.prices.length} store${product.prices.length === 1 ? '' : 's'}${spread >= 0.5 ? ` · save up to ${formatMoney(spread)}` : ''}`}
        </Muted>
      </View>
      {best ? (
        <View style={{ alignItems: 'flex-end' }}>
          <Body style={{ fontWeight: '800' }}>{formatMoney(best.price)}</Body>
          <Row gap={4}>
            <StoreDot color={storeColorOf(best.storeId)} size={7} />
            <Muted style={{ fontSize: 12 }}>{storeNameOf(best.storeId)} · {timeAgo(best.observedAt)}</Muted>
          </Row>
        </View>
      ) : (
        <Ionicons name="chevron-forward" size={18} color={c.textFaint} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xxl, width: '100%', maxWidth: 720, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.xs, borderRadius: radius.md },
  icon: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});

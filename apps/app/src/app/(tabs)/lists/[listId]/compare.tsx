import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { RefreshControl, View } from 'react-native';
import type { ShoppingPlan, Store } from '@cartscout/shared';
import { useToast } from '@/components/Toast';
import { Badge, Banner, Body, Button, Card, Divider, EmptyState, ErrorState, Heading, Loading, Muted, Row, Screen, SectionLabel, StoreDot } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { formatMoney, storeColor, storeName } from '@/lib/format';
import { useCompare, useKrogerRefresh, useList, useMe, useStores } from '@/lib/queries';
import { radius, space, useTheme } from '@/lib/theme';

export default function CompareScreen() {
  const { listId: raw } = useLocalSearchParams<{ listId: string }>();
  const listId = Number(raw);
  const { c } = useTheme();
  const toast = useToast();
  const cmp = useCompare(listId);
  const list = useList(listId);
  const stores = useStores();
  const me = useMe();
  const kroger = useKrogerRefresh();
  const storeList = stores.data ?? [];
  const header = <Stack.Screen options={{ title: 'Compare stores', headerLargeTitle: false }} />;

  if (cmp.isPending) return <>{header}<Loading /></>;
  if (cmp.isError) return <>{header}<ErrorState message={errorMessage(cmp.error)} onRetry={() => cmp.refetch()} /></>;

  const data = cmp.data;
  const settings = me.data?.household.settings;
  const unpriced = (list.data?.items ?? []).filter((i) => data.unpricedItemIds.includes(i.id));
  const max = Math.max(...data.storeTotals.map((t) => t.total), 1);
  const canKroger = me.data?.features.kroger && storeList.some((s) => s.krogerLocationId);

  async function refreshKroger() {
    try {
      const r = await kroger.mutateAsync({ listId });
      toast(`Updated ${r.updated} Kroger prices`);
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
    }
  }

  return (
    <>
      {header}
      <Screen refreshControl={<RefreshControl refreshing={cmp.isRefetching} onRefresh={() => void cmp.refetch()} tintColor={c.primary} />} style={{ gap: space.xl }}>
        {!data.recommended ? (
          <EmptyState
            icon="pricetags-outline"
            title="Nothing to compare yet"
            message="Once items on this list have prices at your stores, CartScout will show you the cheapest way to shop."
            action={canKroger ? <Button icon="cloud-download" onPress={refreshKroger} loading={kroger.isPending}>Get Kroger prices</Button> : undefined}
          />
        ) : (
          <>
            <View>
              <SectionLabel>Recommended</SectionLabel>
              <PlanCard plan={data.recommended} stores={storeList} highlight savings={data.savings} />
              {data.savings === 0 && data.bestSplit && data.bestSingle ? (
                <Muted style={{ marginTop: space.sm, lineHeight: 19 }}>
                  Splitting between {data.bestSplit.storeIds.map((id) => storeName(storeList, id)).join(' and ')} would save {formatMoney(Math.max(0, data.bestSingle.total - data.bestSplit.total))} — under your {formatMoney(settings?.minSplitSavings ?? 5)} threshold, so one stop wins.
                </Muted>
              ) : null}
            </View>

            <View>
              <SectionLabel>Every store, whole list</SectionLabel>
              <Card style={{ gap: space.md }}>
                {data.storeTotals.map((t, i) => (
                  <View key={t.storeId} style={{ gap: 6 }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Row>
                        <StoreDot color={storeColor(storeList, t.storeId)} />
                        <Body style={{ fontWeight: '700' }}>{storeName(storeList, t.storeId)}</Body>
                        {i === 0 ? <Badge label="Cheapest" tone="savings" /> : null}
                      </Row>
                      <Body style={{ fontWeight: '800' }}>{formatMoney(t.total)}</Body>
                    </Row>
                    <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: c.surfaceAlt, overflow: 'hidden' }}>
                      <View style={{ width: `${(t.total / max) * 100}%`, height: 8, borderRadius: radius.pill, backgroundColor: storeColor(storeList, t.storeId), opacity: 0.85 }} />
                    </View>
                    <Muted style={{ fontSize: 12 }}>
                      {t.pricedCount} priced{t.estimatedCount ? ` · ${t.estimatedCount} estimated from other stores` : ''}
                    </Muted>
                  </View>
                ))}
              </Card>
              <Muted style={{ fontSize: 12, marginTop: space.sm, lineHeight: 17 }}>
                When a store has no price for an item, CartScout uses the typical price at your other stores so totals stay comparable.
              </Muted>
            </View>
          </>
        )}

        {unpriced.length ? (
          <View>
            <SectionLabel>No price anywhere yet</SectionLabel>
            <Card style={{ gap: space.sm }}>
              {unpriced.map((i) => (
                <Row key={i.id} style={{ justifyContent: 'space-between' }}>
                  <Body>{i.product.name}</Body>
                  <Button size="sm" variant="secondary" onPress={() => router.push(`/prices/${i.product.id}`)}>Add price</Button>
                </Row>
              ))}
            </Card>
          </View>
        ) : null}

        {canKroger && data.recommended ? <Button variant="secondary" icon="cloud-download" onPress={refreshKroger} loading={kroger.isPending}>Refresh Kroger prices</Button> : null}
        {settings ? (
          <Banner tone="info" icon="options" action={<Button size="sm" variant="ghost" onPress={() => router.push('/household')}>Change</Button>}>
            Up to {settings.maxStoresPerTrip} store{settings.maxStoresPerTrip === 1 ? '' : 's'} per trip · split only to save {formatMoney(settings.minSplitSavings)}+
          </Banner>
        ) : null}
      </Screen>
    </>
  );
}

function PlanCard({ plan, stores, highlight, savings }: { plan: ShoppingPlan; stores: Store[]; highlight?: boolean; savings: number }) {
  const { c } = useTheme();
  return (
    <Card style={[{ gap: space.md }, highlight && { borderColor: c.primary, borderWidth: 2 }]}>
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Heading style={{ fontSize: 20 }}>{plan.storeIds.map((id) => storeName(stores, id)).join(' + ')}</Heading>
          <Muted>{plan.storeIds.length === 1 ? 'One stop' : `${plan.storeIds.length} stops`}{plan.estimatedCount ? ` · ${plan.estimatedCount} estimated` : ''}</Muted>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Heading style={{ fontSize: 24 }}>{formatMoney(plan.total)}</Heading>
          {savings > 0 ? <Badge label={`Save ${formatMoney(savings)}`} tone="savings" /> : null}
        </View>
      </Row>
      {plan.stops.map((stop) => (
        <View key={stop.storeId} style={{ gap: 6 }}>
          <Divider />
          <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
            <Row>
              <StoreDot color={storeColor(stores, stop.storeId)} />
              <Body style={{ fontWeight: '700' }}>{storeName(stores, stop.storeId)}</Body>
            </Row>
            <Muted style={{ fontWeight: '700' }}>{formatMoney(stop.subtotal)}</Muted>
          </Row>
          {stop.lines.map((l) => (
            <Row key={l.itemId} style={{ justifyContent: 'space-between', paddingLeft: 18 }}>
              <Muted style={{ color: c.text, flex: 1 }} numberOfLines={1}>
                {l.name}{l.quantity !== 1 ? ` ×${l.quantity}` : ''}
              </Muted>
              <Row gap={4}>
                {l.estimated ? <Ionicons name="help-circle-outline" size={14} color={c.warning} accessibilityLabel="estimated" /> : null}
                <Muted style={{ color: l.estimated ? c.warning : c.textMuted }}>{formatMoney(l.lineTotal)}</Muted>
              </Row>
            </Row>
          ))}
        </View>
      ))}
    </Card>
  );
}

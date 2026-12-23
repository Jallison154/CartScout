import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { CATEGORIES, type Category } from '@cartscout/shared';
import { PriceEditor } from '@/components/PriceEditor';
import { useToast } from '@/components/Toast';
import { Banner, Body, Button, Card, Chip, confirm, ErrorState, Field, IconButton, Loading, Muted, Row, Screen, SectionLabel, Sheet, StoreDot } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { formatMoney, SOURCE_LABEL, storeColor, storeName, timeAgo } from '@/lib/format';
import { useDeletePrice, useDeleteProduct, useKrogerLink, useKrogerRefresh, useMe, useProduct, useStores, useUpdateProduct } from '@/lib/queries';
import { space, useTheme } from '@/lib/theme';
import type { KrogerProductResult } from '@/lib/types';

export default function ProductScreen() {
  const { productId: raw } = useLocalSearchParams<{ productId: string }>();
  const id = Number(raw);
  const { c } = useTheme();
  const toast = useToast();
  const product = useProduct(id);
  const stores = useStores();
  const me = useMe();
  const updateProduct = useUpdateProduct();
  const deleteProduct = useDeleteProduct();
  const deletePrice = useDeletePrice();
  const krogerRefresh = useKrogerRefresh();
  const [name, setName] = useState('');
  const [krogerOpen, setKrogerOpen] = useState(false);

  useEffect(() => {
    if (product.data) setName(product.data.name);
  }, [product.data?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  const header = <Stack.Screen options={{ title: product.data?.name ?? 'Product', headerLargeTitle: false }} />;
  if (product.isPending) return <>{header}<Loading /></>;
  if (product.isError) return <>{header}<ErrorState message={errorMessage(product.error)} onRetry={() => product.refetch()} /></>;
  const p = product.data;
  const krogerOn = me.data?.features.kroger && (stores.data ?? []).some((s) => s.krogerLocationId);

  const saveName = () => {
    if (name.trim() && name.trim() !== p.name)
      updateProduct.mutate({ id, name: name.trim() }, { onError: (e) => { toast(errorMessage(e), { tone: 'error' }); setName(p.name); } });
  };

  return (
    <>
      {header}
      <Screen style={{ gap: space.xl }}>
        <View style={{ gap: space.sm }}>
          <Field label="Name" value={name} onChangeText={setName} onBlur={saveName} onSubmitEditing={saveName} returnKeyType="done" />
          {p.size ? <Muted>Size: {p.size}</Muted> : null}
        </View>

        <View>
          <SectionLabel>Aisle</SectionLabel>
          <Row style={{ flexWrap: 'wrap' }} gap={6}>
            {CATEGORIES.map((cat: Category) => (
              <Chip key={cat} label={cat} selected={p.category === cat} onPress={() => updateProduct.mutate({ id, category: cat })} />
            ))}
          </Row>
        </View>

        <View>
          <SectionLabel>Latest price at each store</SectionLabel>
          {stores.data?.length ? <PriceEditor product={p} stores={stores.data} /> : <Muted>Add stores in Household first.</Muted>}
        </View>

        {krogerOn ? (
          <Card style={{ gap: space.sm }}>
            <Body style={{ fontWeight: '700' }}>Kroger match</Body>
            <Muted>{p.krogerDescription ?? 'Not matched yet — CartScout searches Kroger by name when you refresh prices.'}</Muted>
            <Row>
              <Button size="sm" variant="secondary" icon="search" onPress={() => setKrogerOpen(true)}>{p.krogerProductId ? 'Change match' : 'Pick product'}</Button>
              <Button
                size="sm"
                variant="ghost"
                icon="refresh"
                loading={krogerRefresh.isPending}
                onPress={() => krogerRefresh.mutate({ productIds: [id] }, { onSuccess: (r) => toast(r.updated ? 'Kroger price updated' : 'Not found at Kroger', { tone: r.updated ? 'success' : 'info' }), onError: (e) => toast(errorMessage(e), { tone: 'error' }) })}
              >
                Refresh
              </Button>
            </Row>
          </Card>
        ) : null}

        {p.history.length ? (
          <View>
            <SectionLabel>History</SectionLabel>
            <Card style={{ paddingVertical: space.sm, gap: 0 }}>
              {p.history.map((h) => (
                <Row key={h.id} style={{ justifyContent: 'space-between', paddingVertical: 6 }}>
                  <Row style={{ flex: 1 }}>
                    <StoreDot color={storeColor(stores.data, h.storeId)} size={8} />
                    <View style={{ flex: 1 }}>
                      <Body numberOfLines={1}>{storeName(stores.data, h.storeId)}</Body>
                      <Muted style={{ fontSize: 12 }}>{SOURCE_LABEL[h.source]} · {timeAgo(h.observedAt)}</Muted>
                    </View>
                  </Row>
                  <Body style={{ fontWeight: '700' }}>{formatMoney(h.price)}</Body>
                  <IconButton icon="close-circle-outline" size={20} color={c.textFaint} label="Delete this price" onPress={() => deletePrice.mutate(h.id)} />
                </Row>
              ))}
            </Card>
          </View>
        ) : null}

        <Button
          variant="danger"
          icon="trash"
          onPress={async () => {
            if (await confirm(`Delete “${p.name}”?`, 'It will be removed from every list along with its price history.')) {
              await deleteProduct.mutateAsync(id);
              router.back();
            }
          }}
        >
          Delete product
        </Button>
      </Screen>
      <KrogerPicker visible={krogerOpen} onClose={() => setKrogerOpen(false)} productId={id} initialQuery={p.name} />
    </>
  );
}

function KrogerPicker({ visible, onClose, productId, initialQuery }: { visible: boolean; onClose: () => void; productId: number; initialQuery: string }) {
  const toast = useToast();
  const link = useKrogerLink();
  const [q, setQ] = useState(initialQuery);
  const [results, setResults] = useState<KrogerProductResult[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function search() {
    setBusy(true);
    try {
      setResults(await api.get<KrogerProductResult[]>(`/kroger/search?q=${encodeURIComponent(q)}`));
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (visible && !results) void search();
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Sheet visible={visible} onClose={onClose} title="Match at Kroger">
      <Row>
        <View style={{ flex: 1 }}><Field value={q} onChangeText={setQ} returnKeyType="search" onSubmitEditing={search} /></View>
        <Button onPress={search} loading={busy}>Search</Button>
      </Row>
      {results?.length === 0 ? <Banner tone="info">No Kroger products found. Try fewer words.</Banner> : null}
      {results?.map((r) => (
        <Card
          key={r.productId}
          style={{ paddingVertical: space.md }}
          onPress={() =>
            link.mutate(
              { productId, krogerProductId: r.productId, description: r.description },
              { onSuccess: () => { toast('Linked to Kroger product'); onClose(); }, onError: (e) => toast(errorMessage(e), { tone: 'error' }) },
            )
          }
        >
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Body numberOfLines={2}>{r.description}</Body>
              <Muted style={{ fontSize: 13 }}>{[r.brand, r.size].filter(Boolean).join(' · ')}</Muted>
            </View>
            <Body style={{ fontWeight: '800' }}>{r.price != null ? formatMoney(r.price) : '—'}</Body>
          </Row>
        </Card>
      ))}
    </Sheet>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Pressable, TextInput, View, type TextInputInstance } from 'react-native';
import type { ProductWithPrices, Store } from '@cartscout/shared';
import { errorMessage } from '@/lib/api';
import { formatMoney, isStale, parsePrice, SOURCE_LABEL, timeAgo } from '@/lib/format';
import { useSetPrice } from '@/lib/queries';
import { radius, space, useTheme } from '@/lib/theme';
import { useToast } from './Toast';
import { Badge, Body, Button, Muted, Row, StoreDot, haptic } from './ui';

/**
 * One row per household store: shows the latest price (with source and age) and lets you
 * type a new shelf price. The cheapest store is highlighted.
 */
export function PriceEditor({ product, stores, focusStoreId }: { product: ProductWithPrices; stores: Store[]; focusStoreId?: number | null }) {
  const { c } = useTheme();
  const toast = useToast();
  const setPrice = useSetPrice();
  const [editing, setEditing] = useState<number | null>(focusStoreId ?? null);
  const [text, setText] = useState('');
  const cheapestPrice = product.prices.length ? Math.min(...product.prices.map((p) => p.price)) : null;

  async function save(storeId: number, raw: string = text) {
    const price = parsePrice(raw);
    if (price === null) {
      toast('Enter a price like 3.49', { tone: 'error' });
      return;
    }
    try {
      await setPrice.mutateAsync({ productId: product.id, storeId, price });
      haptic('success');
      setEditing(null);
      setText('');
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
    }
  }

  return (
    <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, overflow: 'hidden' }}>
      {stores.map((store, i) => {
        const p = product.prices.find((x) => x.storeId === store.id);
        const isBest = p && cheapestPrice !== null && p.price === cheapestPrice && product.prices.length > 1;
        const open = editing === store.id;
        return (
          <View key={store.id} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: c.border, backgroundColor: isBest ? c.savingsSoft : c.surface }}>
            <Pressable
              onPress={() => {
                setEditing(open ? null : store.id);
                setText(p ? String(p.price.toFixed(2)) : '');
              }}
              style={{ padding: space.md }}
              accessibilityRole="button"
              accessibilityLabel={`${store.name} price${p ? ` ${formatMoney(p.price)}` : ', not set'}. Tap to edit.`}
            >
              <Row style={{ justifyContent: 'space-between' }}>
                <Row style={{ flex: 1 }}>
                  <StoreDot color={store.color} />
                  <Body style={{ fontWeight: '600' }} numberOfLines={1}>{store.name}</Body>
                  {isBest ? <Badge label="Cheapest" tone="savings" /> : null}
                </Row>
                {p ? (
                  <View style={{ alignItems: 'flex-end' }}>
                    <Row gap={6}>
                      {p.regularPrice ? <Muted style={{ textDecorationLine: 'line-through', fontSize: 13 }}>{formatMoney(p.regularPrice)}</Muted> : null}
                      <Body style={{ fontWeight: '800' }}>{formatMoney(p.price)}</Body>
                    </Row>
                    <Muted style={{ fontSize: 12, color: isStale(p.observedAt) ? c.warning : c.textFaint }}>
                      {SOURCE_LABEL[p.source]} · {timeAgo(p.observedAt)}
                    </Muted>
                  </View>
                ) : (
                  <Muted style={{ color: c.primary, fontWeight: '700' }}>+ Add price</Muted>
                )}
              </Row>
            </Pressable>
            {open ? (
              <Row style={{ paddingHorizontal: space.md, paddingBottom: space.md }}>
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: c.primary, borderRadius: radius.md, backgroundColor: c.surface, paddingHorizontal: space.md, height: 46 }}>
                  <Body style={{ color: c.textMuted }}>$</Body>
                  <PriceInput value={text} onChangeText={setText} onSubmit={(raw) => save(store.id, raw)} />
                  <Muted style={{ fontSize: 12 }}>each{product.size ? ` · ${product.size}` : ''}</Muted>
                </View>
                <Button size="md" onPress={() => save(store.id)} loading={setPrice.isPending}>Save</Button>
              </Row>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/**
 * The price field. Focuses itself after mount — iOS ignores `autoFocus` while a modal
 * sheet is still animating in, which otherwise forces a second tap.
 */
function PriceInput({ value, onChangeText, onSubmit }: { value: string; onChangeText: (t: string) => void; onSubmit: (raw: string) => void }) {
  const { c } = useTheme();
  const ref = useRef<TextInputInstance>(null);
  useEffect(() => {
    const t = setTimeout(() => ref.current?.focus(), 350);
    return () => clearTimeout(t);
  }, []);
  return (
    <TextInput
      ref={ref}
      value={value}
      onChangeText={onChangeText}
      placeholder="0.00"
      placeholderTextColor={c.textFaint}
      keyboardType="decimal-pad"
      selectTextOnFocus
      returnKeyType="done"
      onSubmitEditing={(e) => onSubmit(e.nativeEvent.text ?? value)}
      accessibilityLabel="Price"
      style={{ flex: 1, fontSize: 18, fontWeight: '700', color: c.text, marginLeft: 4, height: 44 }}
    />
  );
}

import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, TextInput, View } from 'react-native';
import type { ReceiptLine } from '@cartscout/shared';
import { useToast } from '@/components/Toast';
import { Badge, Banner, Body, Button, Card, Chip, confirm, ErrorState, Field, haptic, Heading, Loading, Muted, Row, Screen, SectionLabel } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { formatMoney, parsePrice } from '@/lib/format';
import { useLists, useReceipt, useReceiptAction, useSaveReceipt, useStores } from '@/lib/queries';
import { radius, space, useTheme } from '@/lib/theme';

type Draft = { id: number; name: string; include: boolean; productId: number | null; priceText: string; line: ReceiptLine };

export default function ReceiptReview() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = Number(raw);
  const { c } = useTheme();
  const toast = useToast();
  const receipt = useReceipt(id);
  const stores = useStores();
  const lists = useLists();
  const save = useSaveReceipt(id);
  const action = useReceiptAction(id);

  const [storeId, setStoreId] = useState<number | 'new' | null>(null);
  const [newStore, setNewStore] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [checkOff, setCheckOff] = useState<number | null>(null);
  const r = receipt.data;

  // Seed the editable copy once the receipt has been read.
  useEffect(() => {
    if (!r || r.status === 'processing') return;
    setDrafts(
      r.lines.map((l) => ({ id: l.id, name: l.name, include: l.include, productId: l.productId, priceText: l.unitPrice != null ? l.unitPrice.toFixed(2) : '', line: l })),
    );
    setStoreId((prev) => prev ?? r.storeId ?? (r.detectedStoreName ? 'new' : null));
    setNewStore((prev) => prev || (r.detectedStoreName ?? '').replace(/\s*#?\d+.*$/, '').trim());
    setCheckOff((prev) => prev ?? lists.data?.find((l) => l.itemCount > l.checkedCount)?.id ?? null);
  }, [r?.status, r?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const includedTotal = useMemo(
    () => drafts.filter((d) => d.include).reduce((s, d) => s + (parsePrice(d.priceText) ?? 0) * d.line.quantity, 0),
    [drafts],
  );

  const close = () => (router.canGoBack() ? router.back() : router.replace('/scan'));
  const header = <Stack.Screen options={{ title: 'Review receipt', headerLeft: () => <Button size="sm" variant="ghost" onPress={close}>Close</Button> }} />;

  if (receipt.isPending) return <>{header}<Loading /></>;
  if (receipt.isError) return <>{header}<ErrorState message={errorMessage(receipt.error)} onRetry={() => receipt.refetch()} /></>;
  if (!r) return null;

  if (r.status === 'processing') {
    return (
      <>
        {header}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, backgroundColor: c.bg, gap: space.md }}>
          <ActivityIndicator size="large" color={c.primary} />
          <Heading>Reading your receipt…</Heading>
          <Muted style={{ textAlign: 'center', maxWidth: 320 }}>This usually takes 10–30 seconds. You can leave this screen — it’ll be waiting in Scan → Recent receipts.</Muted>
        </View>
      </>
    );
  }

  if (r.status === 'failed') {
    return (
      <>
        {header}
        <Screen style={{ gap: space.lg }}>
          <Banner tone="danger">{r.error ?? 'We couldn’t read this receipt.'}</Banner>
          <Button icon="refresh" onPress={() => action.mutate('retry')} loading={action.isPending}>Try reading it again</Button>
          <Button variant="danger" icon="trash" onPress={async () => { await action.mutateAsync('delete'); close(); }}>Delete</Button>
        </Screen>
      </>
    );
  }

  const saved = r.status === 'saved';
  const update = (rowId: number, patch: Partial<Draft>) => setDrafts((ds) => ds.map((d) => (d.id === rowId ? { ...d, ...patch } : d)));

  async function submit() {
    if (storeId === null || (storeId === 'new' && !newStore.trim())) {
      toast('Choose which store this receipt is from', { tone: 'error' });
      return;
    }
    try {
      const res = await save.mutateAsync({
        storeId: storeId === 'new' ? undefined : storeId,
        newStoreName: storeId === 'new' ? newStore.trim() : undefined,
        lines: drafts.map((d) => ({ id: d.id, name: d.name.trim() || d.line.name, include: d.include, productId: d.name.trim() === d.line.name ? d.productId : null, unitPrice: parsePrice(d.priceText) })),
        checkOffListId: checkOff,
      });
      haptic('success');
      toast(`Saved ${res.saved} prices${res.checkedOff ? ` · checked off ${res.checkedOff} item${res.checkedOff === 1 ? '' : 's'}` : ''}`);
      close();
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
    }
  }

  return (
    <>
      {header}
      <Screen style={{ gap: space.xl }}>
        {saved ? <Banner tone="savings" icon="checkmark-circle">These prices are saved. Changes here will add updated prices.</Banner> : null}

        <View>
          <SectionLabel>Store</SectionLabel>
          <Row style={{ flexWrap: 'wrap' }} gap={6}>
            {(stores.data ?? []).map((s) => (
              <Chip key={s.id} label={s.name} color={s.color} selected={storeId === s.id} onPress={() => setStoreId(s.id)} />
            ))}
            <Chip label={storeId === 'new' && newStore ? `New: ${newStore}` : 'Other store'} icon="add" selected={storeId === 'new'} onPress={() => setStoreId('new')} />
          </Row>
          {storeId === 'new' ? <View style={{ marginTop: space.sm }}><Field value={newStore} onChangeText={setNewStore} placeholder="Store name" /></View> : null}
          {r.detectedStoreName ? <Muted style={{ fontSize: 13, marginTop: space.sm }}>Printed on receipt: {r.detectedStoreName}</Muted> : null}
        </View>

        <View>
          <Row style={{ justifyContent: 'space-between', marginBottom: space.sm }}>
            <SectionLabel style={{ marginBottom: 0 }}>Items · tap to skip</SectionLabel>
            <Muted style={{ fontSize: 13 }}>{drafts.filter((d) => d.include).length} of {drafts.length}</Muted>
          </Row>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {drafts.map((d, i) => (
              <View key={d.id} style={{ padding: space.md, borderTopWidth: i ? 1 : 0, borderTopColor: c.border, opacity: d.include ? 1 : 0.45, gap: 6 }}>
                <Row style={{ alignItems: 'flex-start' }}>
                  <Pressable onPress={() => update(d.id, { include: !d.include })} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: d.include }} style={{ paddingTop: 10 }}>
                    <Ionicons name={d.include ? 'checkbox' : 'square-outline'} size={24} color={d.include ? c.primary : c.textFaint} />
                  </Pressable>
                  <View style={{ flex: 1, gap: 4 }}>
                    <TextInput
                      value={d.name}
                      onChangeText={(t) => update(d.id, { name: t })}
                      style={{ color: c.text, fontSize: 16, fontWeight: '600', paddingVertical: 8 }}
                      accessibilityLabel="Item name"
                    />
                    <Row gap={6}>
                      <Muted style={{ fontSize: 12, fontFamily: 'Menlo' }} numberOfLines={1}>{d.line.rawText}</Muted>
                      {d.productId && d.name === d.line.name ? <Badge label="Matched" tone="primary" /> : <Badge label="New item" />}
                    </Row>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Row gap={2} style={{ borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.sm, paddingHorizontal: 8 }}>
                      <Muted>$</Muted>
                      <TextInput
                        value={d.priceText}
                        onChangeText={(t) => update(d.id, { priceText: t })}
                        keyboardType="decimal-pad"
                        style={{ color: c.text, fontSize: 16, fontWeight: '700', width: 64, textAlign: 'right', paddingVertical: 8 }}
                        accessibilityLabel="Price each"
                      />
                    </Row>
                    <Muted style={{ fontSize: 12, marginTop: 2 }}>{d.line.quantity !== 1 ? `${d.line.quantity} × · ${formatMoney(d.line.lineTotal)}` : 'each'}</Muted>
                  </View>
                </Row>
              </View>
            ))}
          </Card>
          <Row style={{ justifyContent: 'space-between', marginTop: space.sm }}>
            <Muted>Selected items</Muted>
            <Body style={{ fontWeight: '800' }}>{formatMoney(includedTotal)}{r.total != null ? <Muted> of {formatMoney(r.total)}</Muted> : null}</Body>
          </Row>
        </View>

        {lists.data?.length ? (
          <View>
            <SectionLabel>Check off what you bought</SectionLabel>
            <Row style={{ flexWrap: 'wrap' }} gap={6}>
              <Chip label="Don’t" selected={checkOff === null} onPress={() => setCheckOff(null)} />
              {lists.data.map((l) => <Chip key={l.id} label={l.name} selected={checkOff === l.id} onPress={() => setCheckOff(l.id)} />)}
            </Row>
          </View>
        ) : null}

        <Button size="lg" icon="checkmark" onPress={submit} loading={save.isPending}>
          Save {drafts.filter((d) => d.include && parsePrice(d.priceText) != null).length} prices
        </Button>
        <Button
          variant="ghost"
          onPress={async () => {
            if (await confirm('Delete receipt?', 'Prices already saved from it stay.')) {
              await action.mutateAsync('delete');
              close();
            }
          }}
        >
          Delete receipt
        </Button>
      </Screen>
    </>
  );
}


import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { KrogerLocation, Store } from '@cartscout/shared';
import { useToast } from '@/components/Toast';
import { Badge, Banner, Body, Button, Card, confirm, Divider, Field, IconButton, Muted, Row, Screen, SectionLabel, Sheet, StoreDot } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { krogerLocations, useDeleteStore, useMe, useSaveStore, useStores } from '@/lib/queries';
import { space, useTheme } from '@/lib/theme';

const COLORS = ['#0071CE', '#E31837', '#2B5DAE', '#CC0000', '#0F766E', '#7C3AED', '#C2410C', '#BE185D', '#4D7C0F', '#B45309', '#475569', '#111827'];

export default function StoresScreen() {
  const { c } = useTheme();
  const stores = useStores();
  const me = useMe();
  const [editing, setEditing] = useState<Store | 'new' | null>(null);

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Stores',
          headerLargeTitle: false,
          headerRight: () => <IconButton icon="add-circle" size={28} color={c.primary} label="Add store" onPress={() => setEditing('new')} />,
        }}
      />
      <Screen style={{ gap: space.lg }}>
        <Muted style={{ lineHeight: 20 }}>CartScout compares prices across these stores. Remove ones you never visit so they don’t clutter your comparisons.</Muted>
        <Card style={{ padding: 0 }}>
          {(stores.data ?? []).map((s, i) => (
            <View key={s.id}>
              {i ? <Divider inset={space.lg} /> : null}
              <Pressable onPress={() => setEditing(s)} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg }, pressed && { backgroundColor: c.surfaceAlt }]}>
                <StoreDot color={s.color} size={14} />
                <View style={{ flex: 1 }}>
                  <Body style={{ fontWeight: '600' }}>{s.name}</Body>
                  {s.address ? <Muted style={{ fontSize: 13 }} numberOfLines={1}>{s.address}</Muted> : null}
                </View>
                {s.krogerLocationId ? <Badge label="Live prices" tone="primary" /> : null}
                <Ionicons name="chevron-forward" size={18} color={c.textFaint} />
              </Pressable>
            </View>
          ))}
        </Card>
        <Button variant="secondary" icon="add" onPress={() => setEditing('new')}>Add a store</Button>
        {me.data?.features.kroger ? (
          <Banner tone="info" icon="flash">
            Shop at a Kroger-family store (Kroger, King Soopers, Fred Meyer, Ralphs, Smith’s, Fry’s…)? Open it and link your location to pull live prices.
          </Banner>
        ) : null}
      </Screen>
      {editing ? <StoreEditor store={editing === 'new' ? null : editing} krogerOn={!!me.data?.features.kroger} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function StoreEditor({ store, krogerOn, onClose }: { store: Store | null; krogerOn: boolean; onClose: () => void }) {
  const { c } = useTheme();
  const toast = useToast();
  const save = useSaveStore();
  const del = useDeleteStore();
  const [name, setName] = useState(store?.name ?? '');
  const [color, setColor] = useState(store?.color ?? COLORS[4]!);
  const [location, setLocation] = useState<{ id: string | null; address: string | null }>({ id: store?.krogerLocationId ?? null, address: store?.address ?? null });
  const [zip, setZip] = useState('');
  const [results, setResults] = useState<KrogerLocation[] | null>(null);
  const [searching, setSearching] = useState(false);

  async function findLocations() {
    setSearching(true);
    try {
      setResults(await krogerLocations(zip.trim()));
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
    } finally {
      setSearching(false);
    }
  }

  async function submit() {
    if (!name.trim()) return toast('Give the store a name', { tone: 'error' });
    try {
      await save.mutateAsync({ id: store?.id, name: name.trim(), color, krogerLocationId: location.id, address: location.address });
      onClose();
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
    }
  }

  return (
    <Sheet visible onClose={onClose} title={store ? 'Edit store' : 'Add a store'}>
      <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Trader Joe’s" autoFocus={!store} />
      <View>
        <SectionLabel>Color</SectionLabel>
        <Row style={{ flexWrap: 'wrap' }} gap={10}>
          {COLORS.map((col) => (
            <Pressable key={col} onPress={() => setColor(col)} accessibilityLabel={`Color ${col}`} style={{ padding: 3, borderRadius: 20, borderWidth: 2, borderColor: color === col ? c.text : 'transparent' }}>
              <StoreDot color={col} size={28} />
            </Pressable>
          ))}
        </Row>
      </View>

      {krogerOn ? (
        <View style={{ gap: space.sm }}>
          <SectionLabel style={{ marginBottom: 0 }}>Kroger live prices</SectionLabel>
          {location.id ? (
            <Row style={{ justifyContent: 'space-between' }}>
              <Muted style={{ flex: 1 }}>Linked: {location.address ?? location.id}</Muted>
              <Button size="sm" variant="ghost" onPress={() => setLocation({ id: null, address: null })}>Unlink</Button>
            </Row>
          ) : (
            <Muted style={{ fontSize: 13 }}>For Kroger-family stores only. Find your location by ZIP code.</Muted>
          )}
          <Row>
            <View style={{ flex: 1 }}>
              <Field value={zip} onChangeText={(t) => setZip(t.replace(/\D/g, '').slice(0, 5))} placeholder="ZIP code" keyboardType="number-pad" returnKeyType="search" onSubmitEditing={findLocations} />
            </View>
            <Button variant="secondary" onPress={findLocations} loading={searching} disabled={zip.length !== 5}>Find</Button>
          </Row>
          {results?.map((l) => (
            <Pressable key={l.locationId} onPress={() => { setLocation({ id: l.locationId, address: `${l.name} — ${l.address}` }); setResults(null); }} style={{ paddingVertical: 8 }}>
              <Body style={{ fontWeight: '600' }}>{l.name}</Body>
              <Muted style={{ fontSize: 13 }}>{l.address}</Muted>
            </Pressable>
          ))}
          {results?.length === 0 ? <Muted>No Kroger stores near that ZIP.</Muted> : null}
        </View>
      ) : null}

      <Button onPress={submit} loading={save.isPending}>{store ? 'Save' : 'Add store'}</Button>
      {store ? (
        <Button
          variant="danger"
          icon="trash"
          onPress={async () => {
            if (await confirm(`Remove ${store.name}?`, 'Its prices will be deleted too.', 'Remove')) {
              await del.mutateAsync(store.id);
              onClose();
            }
          }}
        >
          Remove store
        </Button>
      ) : null}
    </Sheet>
  );
}

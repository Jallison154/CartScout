import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ProductWithPrices, Store } from '@cartscout/shared';
import { PriceEditor } from '@/components/PriceEditor';
import { useToast } from '@/components/Toast';
import { Body, Button, Chip, Field, haptic, Heading, Muted, Row, Sheet } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAddItem, useLists, useProduct, useStores } from '@/lib/queries';
import { radius, space, useTheme } from '@/lib/theme';

const TYPES = ['ean13', 'ean8', 'upc_a', 'upc_e'] as const;

export default function ScanBarcode() {
  const { listId: listParam } = useLocalSearchParams<{ listId?: string }>();
  const { c } = useTheme();
  const toast = useToast();
  const [permission, requestPermission] = useCameraPermissions();
  const [found, setFound] = useState<ProductWithPrices | null>(null);
  const [looking, setLooking] = useState(false);
  const [manual, setManual] = useState('');
  const lastCode = useRef<string | null>(null);
  const lists = useLists();
  const stores = useStores();
  const [targetList, setTargetList] = useState<number | null>(listParam ? Number(listParam) : null);
  const listId = targetList ?? lists.data?.[0]?.id ?? 0;
  const add = useAddItem(listId);

  async function lookup(code: string) {
    if (looking || lastCode.current === code) return;
    lastCode.current = code;
    setLooking(true);
    haptic();
    try {
      const res = await api.get<{ product: ProductWithPrices; created: boolean }>(`/products/barcode/${encodeURIComponent(code)}`);
      setFound(res.product);
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
      setTimeout(() => (lastCode.current = null), 2500);
    } finally {
      setLooking(false);
    }
  }

  async function addToList() {
    if (!found || !listId) return;
    try {
      await add.mutateAsync({ productId: found.id });
      haptic('success');
      toast(`Added ${found.name}`);
      if (listParam) router.back();
      else {
        setFound(null);
        lastCode.current = null;
      }
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
    }
  }

  const close = () => (router.canGoBack() ? router.back() : router.replace('/scan'));
  const product = found;

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      {permission?.granted ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: [...TYPES] }}
          onBarcodeScanned={found ? undefined : (r: BarcodeScanningResult) => void lookup(r.data)}
        />
      ) : null}

      <SafeAreaView style={{ flex: 1, justifyContent: 'space-between' }}>
        <Row style={{ justifyContent: 'space-between', padding: space.lg }}>
          <Pressable onPress={close} accessibilityLabel="Close scanner" style={styles.round}>
            <Ionicons name="close" size={24} color="#fff" />
          </Pressable>
          <Body style={{ color: '#fff', fontWeight: '700' }}>Scan a barcode</Body>
          <View style={{ width: 44 }} />
        </Row>

        {permission?.granted ? (
          <View style={styles.frameWrap} pointerEvents="none">
            <View style={styles.frame} />
            <Muted style={{ color: '#fff', marginTop: space.md, textAlign: 'center' }}>{looking ? 'Looking it up…' : 'Line up the barcode inside the box'}</Muted>
          </View>
        ) : (
          <View style={{ padding: space.xl, alignItems: 'center', gap: space.md }}>
            <Ionicons name="camera-outline" size={48} color="#fff" />
            <Body style={{ color: '#fff', textAlign: 'center' }}>
              {permission?.canAskAgain === false ? 'Camera access is off. Turn it on in Settings, or type the barcode below.' : 'CartScout needs the camera to scan barcodes.'}
            </Body>
            {permission?.canAskAgain !== false ? <Button onPress={requestPermission}>Allow camera</Button> : null}
          </View>
        )}

        <View style={[styles.manual, { backgroundColor: c.surface }]}>
          <Muted style={{ fontSize: 13 }}>No luck? Type the numbers under the barcode</Muted>
          <Row>
            <View style={{ flex: 1 }}>
              <Field value={manual} onChangeText={(t) => setManual(t.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="e.g. 016000275287" returnKeyType="search" onSubmitEditing={() => manual && lookup(manual)} />
            </View>
            <Button onPress={() => { lastCode.current = null; void lookup(manual); }} disabled={manual.length < 6} loading={looking}>Look up</Button>
          </Row>
        </View>
      </SafeAreaView>

      <Sheet
        visible={!!product}
        onClose={() => {
          setFound(null);
          setTimeout(() => (lastCode.current = null), 800);
        }}
        title={product?.name}
      >
        {product ? (
          <>
            <Muted>{[product.size, product.category].filter(Boolean).join(' · ')}</Muted>
            {lists.data && lists.data.length > 1 && !listParam ? (
              <View style={{ gap: space.sm }}>
                <Muted style={{ fontWeight: '700', fontSize: 13 }}>ADD TO</Muted>
                <Row style={{ flexWrap: 'wrap' }} gap={6}>
                  {lists.data.map((l) => (
                    <Chip key={l.id} label={l.name} selected={l.id === listId} onPress={() => setTargetList(l.id)} />
                  ))}
                </Row>
              </View>
            ) : null}
            <Button icon="add" onPress={addToList} loading={add.isPending} disabled={!listId}>
              Add to {lists.data?.find((l) => l.id === listId)?.name ?? 'list'}
            </Button>
            <Heading style={{ marginTop: space.sm }}>Prices</Heading>
            <Muted style={{ marginTop: -space.sm }}>In the store? Tap your store and enter the shelf price.</Muted>
            <LivePriceEditor productId={product.id} fallback={product} stores={stores.data ?? []} />
          </>
        ) : null}
      </Sheet>
    </View>
  );

}

/** Reads the freshest copy of the product so newly saved prices show up immediately. */
function LivePriceEditor({ productId, fallback, stores }: { productId: number; fallback: ProductWithPrices; stores: Store[] }) {
  const live = useProduct(productId).data ?? fallback;
  return <PriceEditor product={live} stores={stores} />;
}

const styles = StyleSheet.create({
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  frameWrap: { alignItems: 'center' },
  frame: { width: 280, height: 170, borderRadius: radius.lg, borderWidth: 3, borderColor: '#fff', backgroundColor: 'transparent' },
  manual: { margin: space.lg, padding: space.lg, borderRadius: radius.lg, gap: space.sm, ...(Platform.OS === 'web' ? { maxWidth: 560, alignSelf: 'center', width: '100%' } : {}) },
});

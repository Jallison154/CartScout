import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, RefreshControl, View } from 'react-native';
import type { Receipt } from '@cartscout/shared';
import { useToast } from '@/components/Toast';
import { Badge, Banner, Body, Button, Card, Heading, Muted, Row, Screen, SectionLabel } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { formatMoney, storeName, timeAgo } from '@/lib/format';
import { useMe, useReceipts, useStores, useUploadReceipt } from '@/lib/queries';
import { captureReceipt } from '@/lib/receiptUpload';
import { radius, space, useTheme } from '@/lib/theme';

export default function ScanScreen() {
  const { c } = useTheme();
  const toast = useToast();
  const me = useMe();
  const receipts = useReceipts();
  const stores = useStores();
  const upload = useUploadReceipt();
  const [busy, setBusy] = useState(false);
  const receiptsOn = me.data?.features.receipts ?? false;

  async function scanReceipt(source: 'camera' | 'library') {
    try {
      setBusy(true);
      const form = await captureReceipt(source);
      if (!form) return;
      const r = await upload.mutateAsync(form);
      router.push(`/receipt/${r.id}`);
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: 'Scan' }} />
      <Screen refreshControl={<RefreshControl refreshing={receipts.isRefetching} onRefresh={() => void receipts.refetch()} tintColor={c.primary} />} style={{ gap: space.lg }}>
        <Card style={{ gap: space.md }}>
          <Row gap={space.md}>
            <IconTile icon="receipt" color="#7B5BD6" />
            <View style={{ flex: 1 }}>
              <Heading>Scan a receipt</Heading>
              <Muted style={{ lineHeight: 19 }}>Every price on it is saved for that store — and items on your list get checked off.</Muted>
            </View>
          </Row>
          {receiptsOn ? (
            <Row>
              {Platform.OS !== 'web' ? (
                <Button icon="camera" style={{ flex: 1 }} onPress={() => scanReceipt('camera')} loading={busy}>Take photo</Button>
              ) : null}
              <Button icon="images" variant={Platform.OS === 'web' ? 'primary' : 'secondary'} style={{ flex: 1 }} onPress={() => scanReceipt('library')} loading={busy && Platform.OS === 'web'}>
                {Platform.OS === 'web' ? 'Upload photo' : 'Choose photo'}
              </Button>
            </Row>
          ) : (
            <Banner tone="info">Receipt reading needs an Anthropic API key on your CartScout server (ANTHROPIC_API_KEY).</Banner>
          )}
        </Card>

        <Card style={{ gap: space.md }}>
          <Row gap={space.md}>
            <IconTile icon="barcode" color="#1F6F4A" />
            <View style={{ flex: 1 }}>
              <Heading>Scan a barcode</Heading>
              <Muted style={{ lineHeight: 19 }}>Identify a product in the store, check its prices, add it to a list, or log the shelf price.</Muted>
            </View>
          </Row>
          <Button icon="scan" variant="secondary" onPress={() => router.push('/scan-barcode')}>Open scanner</Button>
        </Card>

        {receipts.data?.length ? (
          <View>
            <SectionLabel>Recent receipts</SectionLabel>
            <View style={{ gap: space.sm }}>
              {receipts.data.map((r) => (
                <ReceiptRow key={r.id} receipt={r} store={r.storeId ? storeName(stores.data, r.storeId) : r.detectedStoreName} />
              ))}
            </View>
          </View>
        ) : null}
      </Screen>
    </>
  );
}

function IconTile({ icon, color }: { icon: React.ComponentProps<typeof Ionicons>['name']; color: string }) {
  return (
    <View style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: color + '1F', alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={26} color={color} />
    </View>
  );
}

function ReceiptRow({ receipt, store }: { receipt: Receipt; store: string | null }) {
  const { c } = useTheme();
  const status = {
    processing: <Row gap={6}><ActivityIndicator size="small" color={c.primary} /><Muted>Reading…</Muted></Row>,
    ready: <Badge label="Needs review" tone="warning" />,
    failed: <Badge label="Couldn’t read" tone="neutral" />,
    saved: <Badge label="Saved" tone="savings" />,
  }[receipt.status];
  return (
    <Card onPress={() => router.push(`/receipt/${receipt.id}`)} style={{ paddingVertical: space.md }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Body style={{ fontWeight: '700' }} numberOfLines={1}>{store ?? 'Receipt'}</Body>
          <Muted style={{ fontSize: 13 }}>
            {receipt.purchasedAt ? new Date(`${receipt.purchasedAt}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : timeAgo(receipt.createdAt)}
            {receipt.lines.length ? ` · ${receipt.lines.length} items` : ''}
            {receipt.total != null ? ` · ${formatMoney(receipt.total)}` : ''}
          </Muted>
        </View>
        {status}
      </Row>
    </Card>
  );
}

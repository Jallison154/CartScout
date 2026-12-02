import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import type { ListComparison, ListItem, Store } from '@cartscout/shared';
import { AddBar } from '@/components/AddBar';
import { ItemSheet } from '@/components/ItemSheet';
import { useToast } from '@/components/Toast';
import { Body, Button, Chip, confirm, EmptyState, ErrorState, Field, haptic, IconButton, Loading, Muted, Row, Sheet, StoreDot } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { cheapest, formatMoney, formatQty, storeColor, storeName } from '@/lib/format';
import { useCompare, useDeleteList, useKrogerRefresh, useList, useListAction, useMe, useRenameList, useStores, useUpdateItem } from '@/lib/queries';
import { CATEGORY_META, radius, space, useTheme } from '@/lib/theme';
import { CATEGORIES } from '@cartscout/shared';

type View_ = 'aisle' | 'plan';
type Section = { key: string; title: string; color?: string; icon?: string; subtitle?: string; data: ListItem[]; collapsible?: boolean };

export default function ListScreen() {
  const { listId: raw } = useLocalSearchParams<{ listId: string }>();
  const listId = Number(raw);
  const { c } = useTheme();
  const toast = useToast();
  const list = useList(listId);
  const compare = useCompare(listId);
  const stores = useStores();
  const me = useMe();
  const update = useUpdateItem(listId);
  const listAction = useListAction(listId);
  const rename = useRenameList(listId);
  const del = useDeleteList();
  const kroger = useKrogerRefresh();

  const headerHeight = useHeaderHeight();
  const [shoppingAt, setShoppingAt] = useState<number | null>(null);
  const [mode, setMode] = useState<View_>('aisle');
  const [openItem, setOpenItem] = useState<{ id: number; focusStore?: number | null } | null>(null);
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [showChecked, setShowChecked] = useState(true);

  const items = list.data?.items ?? [];
  const storeList = stores.data ?? [];
  const sections = useMemo(
    () => buildSections(items, mode, compare.data, storeList, showChecked),
    [items, mode, compare.data, storeList, showChecked],
  );
  const selected = items.find((i) => i.id === openItem?.id) ?? null;
  const hasKroger = me.data?.features.kroger && storeList.some((s) => s.krogerLocationId);

  function toggle(item: ListItem) {
    haptic(item.checked ? 'light' : 'success');
    update.mutate(
      { itemId: item.id, checked: !item.checked },
      { onError: (e) => toast(errorMessage(e), { tone: 'error' }) },
    );
  }

  async function runMenu(action: 'rename' | 'uncheck' | 'clear' | 'kroger' | 'delete') {
    setMenu(false);
    try {
      if (action === 'rename') setRenaming(list.data?.name ?? '');
      if (action === 'uncheck') await listAction.mutateAsync('uncheck-all');
      if (action === 'clear') {
        const n = items.filter((i) => i.checked).length;
        await listAction.mutateAsync('clear-checked');
        toast(`Removed ${n} checked item${n === 1 ? '' : 's'}`);
      }
      if (action === 'kroger') {
        toast('Fetching Kroger prices…', { tone: 'info' });
        const r = await kroger.mutateAsync({ listId });
        toast(r.notFound.length ? `Updated ${r.updated} prices · ${r.notFound.length} not found at Kroger` : `Updated ${r.updated} Kroger prices`);
      }
      if (action === 'delete') {
        if (await confirm('Delete this list?', `“${list.data?.name}” and its items will be removed for everyone in your household.`)) {
          await del.mutateAsync(listId);
          router.back();
        }
      }
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
    }
  }

  const header = (
    <Stack.Screen
      options={{
        title: list.data?.name ?? 'List',
        headerLargeTitle: false,
        headerRight: () => <IconButton icon="ellipsis-horizontal-circle" size={26} color={c.primary} label="List options" onPress={() => setMenu(true)} />,
      }}
    />
  );

  if (list.isPending) return <>{header}<Loading /></>;
  if (list.isError) return <>{header}<ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} /></>;

  const checkedCount = items.filter((i) => i.checked).length;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? headerHeight : 0}>
      {header}
      <SectionList
        sections={sections}
        keyExtractor={(i) => String(i.id)}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.content]}
        refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => { void list.refetch(); void compare.refetch(); }} tintColor={c.primary} />}
        ListHeaderComponent={
          <View style={{ gap: space.md, marginBottom: space.sm }}>
            <PlanCard comparison={compare.data} stores={storeList} listId={listId} hasItems={items.some((i) => !i.checked)} />
            {items.length > 0 && storeList.length > 0 ? (
              <View style={{ gap: space.sm }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Muted style={{ fontWeight: '700', fontSize: 13 }}>{shoppingAt ? 'SHOPPING AT' : 'SHOW PRICES FOR'}</Muted>
                  <Row gap={4}>
                    <Chip label="Aisle" icon="grid-outline" selected={mode === 'aisle'} onPress={() => setMode('aisle')} />
                    <Chip label="By store" icon="storefront-outline" selected={mode === 'plan'} onPress={() => setMode('plan')} />
                  </Row>
                </Row>
                <Row style={{ flexWrap: 'wrap' }} gap={6}>
                  <Chip label="Best price" selected={shoppingAt === null} onPress={() => setShoppingAt(null)} />
                  {storeList.map((s) => (
                    <Chip key={s.id} label={s.name} color={s.color} selected={shoppingAt === s.id} onPress={() => setShoppingAt(shoppingAt === s.id ? null : s.id)} />
                  ))}
                </Row>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <EmptyState icon="basket-outline" title="This list is empty" message="Type below to add items. CartScout files them by aisle and finds the cheapest store as prices come in." />
        }
        renderSectionHeader={({ section }) => (
          <Pressable
            disabled={!section.collapsible}
            onPress={() => setShowChecked((v) => !v)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.lg, marginBottom: space.sm }}
          >
            {section.color ? <StoreDot color={section.color} size={12} /> : section.icon ? <Ionicons name={section.icon as never} size={16} color={CATEGORY_META[section.title as keyof typeof CATEGORY_META]?.tint ?? c.textMuted} /> : null}
            <Muted style={{ fontWeight: '800', fontSize: 13, textTransform: 'uppercase', letterSpacing: 0.6, color: c.text }}>{section.title}</Muted>
            <Muted style={{ fontSize: 13 }}>{section.subtitle ?? section.data.length}</Muted>
            {section.collapsible ? <Ionicons name={showChecked ? 'chevron-up' : 'chevron-down'} size={16} color={c.textMuted} /> : null}
            {section.collapsible && checkedCount > 0 ? (
              <Pressable onPress={() => runMenu('clear')} hitSlop={8} style={{ marginLeft: 'auto' }}>
                <Muted style={{ color: c.primary, fontWeight: '700' }}>Clear</Muted>
              </Pressable>
            ) : null}
          </Pressable>
        )}
        renderItem={({ item, index, section }) => (
          <ItemRow
            item={item}
            first={index === 0}
            last={index === section.data.length - 1}
            stores={storeList}
            shoppingAt={shoppingAt}
            onToggle={() => toggle(item)}
            onOpen={(focusStore) => setOpenItem({ id: item.id, focusStore })}
          />
        )}
      />
      <AddBar listId={listId} />

      <ItemSheet item={selected} stores={storeList} listId={listId} focusStoreId={openItem?.focusStore} onClose={() => setOpenItem(null)} />

      <Sheet visible={menu} onClose={() => setMenu(false)} title={list.data.name}>
        <MenuRow icon="pencil" label="Rename list" onPress={() => runMenu('rename')} />
        <MenuRow icon="analytics" label="Compare stores" onPress={() => { setMenu(false); router.push(`/lists/${listId}/compare`); }} />
        {hasKroger ? <MenuRow icon="cloud-download" label="Get live Kroger prices" onPress={() => runMenu('kroger')} /> : null}
        {checkedCount > 0 ? <MenuRow icon="refresh" label="Uncheck everything" onPress={() => runMenu('uncheck')} /> : null}
        {checkedCount > 0 ? <MenuRow icon="checkmark-done" label={`Clear ${checkedCount} checked`} onPress={() => runMenu('clear')} /> : null}
        <MenuRow icon="trash" label="Delete list" danger onPress={() => runMenu('delete')} />
      </Sheet>

      <Sheet visible={renaming !== null} onClose={() => setRenaming(null)} title="Rename list">
        <Field value={renaming ?? ''} onChangeText={setRenaming} autoFocus returnKeyType="done" onSubmitEditing={() => renaming?.trim() && rename.mutate(renaming.trim(), { onSuccess: () => setRenaming(null) })} />
        <Button onPress={() => renaming?.trim() && rename.mutate(renaming.trim(), { onSuccess: () => setRenaming(null) })} loading={rename.isPending}>Save</Button>
      </Sheet>
    </KeyboardAvoidingView>
  );
}

function buildSections(items: ListItem[], mode: View_, cmp: ListComparison | undefined, stores: Store[], showChecked: boolean): Section[] {
  const open = items.filter((i) => !i.checked);
  const done = items.filter((i) => i.checked);
  const sections: Section[] = [];

  if (mode === 'plan' && cmp?.recommended) {
    const assigned = new Set<number>();
    for (const stop of cmp.recommended.stops) {
      const data = stop.lines.map((l) => open.find((i) => i.id === l.itemId)).filter((i): i is ListItem => !!i);
      data.forEach((i) => assigned.add(i.id));
      if (data.length)
        sections.push({ key: `s${stop.storeId}`, title: storeName(stores, stop.storeId), color: storeColor(stores, stop.storeId), subtitle: formatMoney(stop.subtotal), data });
    }
    const rest = open.filter((i) => !assigned.has(i.id));
    if (rest.length) sections.push({ key: 'unpriced', title: 'No price yet', icon: 'help-circle', data: rest });
  } else {
    for (const cat of CATEGORIES) {
      const data = open.filter((i) => i.product.category === cat);
      if (data.length) sections.push({ key: cat, title: cat, icon: CATEGORY_META[cat].icon, data });
    }
  }
  if (done.length) sections.push({ key: 'done', title: 'In cart', icon: 'checkmark-circle', data: showChecked ? done : [], subtitle: String(done.length), collapsible: true });
  return sections;
}

function ItemRow({
  item,
  first,
  last,
  stores,
  shoppingAt,
  onToggle,
  onOpen,
}: {
  item: ListItem;
  first: boolean;
  last: boolean;
  stores: Store[];
  shoppingAt: number | null;
  onToggle: () => void;
  onOpen: (focusStore?: number | null) => void;
}) {
  const { c } = useTheme();
  const qty = formatQty(item.quantity, item.unit);
  const best = cheapest(item.product.prices);
  const here = shoppingAt ? item.product.prices.find((p) => p.storeId === shoppingAt) : null;
  const shown = shoppingAt ? here : best;
  const isBestHere = shoppingAt && here && best && here.price <= best.price;

  return (
    <View
      style={[
        styles.row,
        { backgroundColor: c.surface, borderColor: c.border },
        first && { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, borderTopWidth: StyleSheet.hairlineWidth },
        last && { borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg },
        !last && { borderBottomWidth: 0 },
      ]}
    >
      <Pressable onPress={onToggle} hitSlop={10} accessibilityRole="checkbox" accessibilityState={{ checked: item.checked }} accessibilityLabel={item.product.name} style={{ padding: 4 }}>
        <View style={[styles.check, { borderColor: item.checked ? c.checkbox : c.borderStrong, backgroundColor: item.checked ? c.checkbox : 'transparent' }]}>
          {item.checked ? <Ionicons name="checkmark" size={16} color={c.onPrimary} /> : null}
        </View>
      </Pressable>
      <Pressable onPress={() => onOpen(null)} style={{ flex: 1, paddingVertical: 2 }} accessibilityHint="Edit item and prices">
        <Row gap={6}>
          <Body numberOfLines={1} style={[{ flexShrink: 1, fontWeight: '600' }, item.checked && { color: c.textFaint, textDecorationLine: 'line-through' }]}>
            {item.product.name}
          </Body>
          {qty ? <Muted style={{ fontWeight: '700', color: c.primary }}>{qty}</Muted> : null}
        </Row>
        {item.note ? <Muted numberOfLines={1} style={{ fontSize: 13 }}>{item.note}</Muted> : null}
      </Pressable>
      {item.checked ? null : (
        <Pressable onPress={() => onOpen(shoppingAt ?? best?.storeId ?? null)} hitSlop={6} accessibilityLabel={shown ? `Price ${formatMoney(shown.price)}` : 'Add price'}>
          {shown ? (
            <View style={{ alignItems: 'flex-end' }}>
              <Body style={{ fontWeight: '700', color: isBestHere ? c.savings : c.text }}>{formatMoney(shown.price * item.quantity)}</Body>
              {!shoppingAt ? (
                <Row gap={4}>
                  <StoreDot color={storeColor(stores, shown.storeId)} size={7} />
                  <Muted style={{ fontSize: 12 }} numberOfLines={1}>{storeName(stores, shown.storeId)}</Muted>
                </Row>
              ) : best && here && best.price < here.price ? (
                <Muted style={{ fontSize: 12, color: c.warning }}>{formatMoney(best.price)} at {storeName(stores, best.storeId)}</Muted>
              ) : null}
            </View>
          ) : (
            <View style={[styles.addPrice, { borderColor: c.borderStrong }]}>
              <Muted style={{ fontSize: 13, fontWeight: '700', color: c.primary }}>+ $</Muted>
            </View>
          )}
        </Pressable>
      )}
    </View>
  );
}

function PlanCard({ comparison, stores, listId, hasItems }: { comparison?: ListComparison; stores: Store[]; listId: number; hasItems: boolean }) {
  const { c } = useTheme();
  if (!hasItems) return null;
  const rec = comparison?.recommended;
  if (!comparison || !rec) {
    return (
      <Pressable onPress={() => router.push(`/lists/${listId}/compare`)} style={[styles.plan, { backgroundColor: c.surfaceAlt }]}>
        <Ionicons name="pricetags-outline" size={22} color={c.textMuted} />
        <View style={{ flex: 1 }}>
          <Body style={{ fontWeight: '700' }}>No prices yet</Body>
          <Muted style={{ fontSize: 13 }}>Tap “+ $” on an item, scan a receipt, or pull Kroger prices to compare stores.</Muted>
        </View>
      </Pressable>
    );
  }
  const names = rec.storeIds.map((id) => storeName(stores, id)).join(' + ');
  const missing = comparison.unpricedItemIds.length;
  return (
    <Pressable
      onPress={() => router.push(`/lists/${listId}/compare`)}
      style={({ pressed }) => [styles.plan, { backgroundColor: c.primary }, pressed && { opacity: 0.9 }]}
      accessibilityRole="button"
      accessibilityHint="Open store comparison"
    >
      <View style={{ flex: 1 }}>
        <Muted style={{ color: c.onPrimary, opacity: 0.8, fontWeight: '700', fontSize: 12, letterSpacing: 0.6 }}>BEST PLAN</Muted>
        <Body style={{ color: c.onPrimary, fontWeight: '800', fontSize: 20 }} numberOfLines={1}>
          {names} · {formatMoney(rec.total)}
        </Body>
        <Muted style={{ color: c.onPrimary, opacity: 0.85, fontSize: 13 }}>
          {comparison.savings > 0 ? `Saves ${formatMoney(comparison.savings)} vs one store` : rec.storeIds.length === 1 && comparison.bestSplit ? 'One stop — splitting wouldn’t save enough' : 'Cheapest single store'}
          {missing ? ` · ${missing} item${missing === 1 ? '' : 's'} unpriced` : ''}
        </Muted>
      </View>
      <Ionicons name="chevron-forward" size={22} color={c.onPrimary} />
    </Pressable>
  );
}

function MenuRow({ icon, label, onPress, danger }: { icon: string; label: string; onPress: () => void; danger?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.sm, borderRadius: radius.md }, pressed && { backgroundColor: c.surfaceAlt }]}>
      <Ionicons name={icon as never} size={22} color={danger ? c.danger : c.primary} />
      <Body style={[{ fontWeight: '600' }, danger && { color: c.danger }]}>{label}</Body>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xl, width: '100%', maxWidth: 720, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: 12, borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  addPrice: { borderWidth: 1, borderStyle: 'dashed', borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  plan: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.lg },
});

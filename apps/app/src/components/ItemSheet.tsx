import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { ListItem, Store } from '@cartscout/shared';
import { errorMessage } from '@/lib/api';
import { useDeleteItem, useUpdateItem } from '@/lib/queries';
import { CATEGORY_META, radius, space, useTheme } from '@/lib/theme';
import { PriceEditor } from './PriceEditor';
import { useToast } from './Toast';
import { Badge, Body, Button, Field, IconButton, Muted, Row, SectionLabel, Sheet } from './ui';

const UNITS = [null, 'lb', 'oz', 'pack', 'bag', 'box', 'can', 'dozen'] as const;

/** Edit an item on a list: name, quantity, note, and its prices at every store. */
export function ItemSheet({
  item,
  stores,
  listId,
  focusStoreId,
  onClose,
}: {
  item: ListItem | null;
  stores: Store[];
  listId: number;
  focusStoreId?: number | null;
  onClose: () => void;
}) {
  const { c } = useTheme();
  const toast = useToast();
  const update = useUpdateItem(listId);
  const remove = useDeleteItem(listId);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (item) {
      setName(item.product.name);
      setNote(item.note ?? '');
    }
  }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!item) return <Sheet visible={false} onClose={onClose}>{null}</Sheet>;

  const meta = CATEGORY_META[item.product.category];
  const change = (patch: Parameters<typeof update.mutate>[0]) =>
    update.mutate(patch, { onError: (e) => toast(errorMessage(e), { tone: 'error' }) });
  const step = item.unit === 'lb' || item.unit === 'oz' ? 0.5 : 1;

  function commitText() {
    const patch: { itemId: number; name?: string; note?: string | null } = { itemId: item!.id };
    if (name.trim() && name.trim() !== item!.product.name) patch.name = name.trim();
    if ((note.trim() || null) !== item!.note) patch.note = note.trim() || null;
    if (patch.name !== undefined || patch.note !== undefined) change(patch);
  }

  return (
    <Sheet
      visible
      onClose={() => {
        commitText();
        onClose();
      }}
    >
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ width: 40, height: 40, borderRadius: radius.md, backgroundColor: meta.tint + '22', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={meta.icon as never} size={20} color={meta.tint} />
        </View>
        <View style={{ flex: 1 }}>
          <Field value={name} onChangeText={setName} onBlur={commitText} onSubmitEditing={commitText} returnKeyType="done" style={{ fontSize: 18, fontWeight: '700' }} />
        </View>
        <IconButton icon="close" label="Close" color={c.textMuted} onPress={() => { commitText(); onClose(); }} />
      </Row>
      <Row style={{ flexWrap: 'wrap' }}>
        <Badge label={item.product.category} />
        {item.product.size ? <Badge label={item.product.size} /> : null}
        {item.addedBy ? <Muted style={{ fontSize: 13 }}>Added by {item.addedBy}</Muted> : null}
      </Row>

      <View>
        <SectionLabel>Quantity</SectionLabel>
        <Row style={{ justifyContent: 'space-between' }}>
          <Row gap={0} style={{ borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, overflow: 'hidden' }}>
            <IconButton icon="remove" label="Less" onPress={() => change({ itemId: item.id, quantity: Math.max(step, +(item.quantity - step).toFixed(2)) })} style={{ borderRadius: 0, padding: 12 }} />
            <Body style={{ minWidth: 56, textAlign: 'center', fontWeight: '800', fontSize: 18 }}>{item.quantity}</Body>
            <IconButton icon="add" label="More" onPress={() => change({ itemId: item.id, quantity: +(item.quantity + step).toFixed(2) })} style={{ borderRadius: 0, padding: 12 }} />
          </Row>
          <Row gap={6} style={{ flexWrap: 'wrap', flex: 1, justifyContent: 'flex-end' }}>
            {UNITS.map((u) => (
              <Button key={u ?? 'each'} size="sm" variant={item.unit === u ? 'primary' : 'secondary'} onPress={() => change({ itemId: item.id, unit: u })}>
                {u ?? 'each'}
              </Button>
            ))}
          </Row>
        </Row>
      </View>

      <Field label="Note" value={note} onChangeText={setNote} onBlur={commitText} placeholder="Brand, size, “the good kind”…" returnKeyType="done" onSubmitEditing={commitText} />

      <View>
        <SectionLabel>Prices</SectionLabel>
        {stores.length ? (
          <PriceEditor product={item.product} stores={stores} focusStoreId={focusStoreId} />
        ) : (
          <Muted>Add your stores in Household to start tracking prices.</Muted>
        )}
      </View>

      <Row>
        <Button
          variant="secondary"
          icon="stats-chart"
          style={{ flex: 1 }}
          onPress={() => {
            onClose();
            router.push(`/prices/${item.product.id}`);
          }}
        >
          Price history
        </Button>
        <Button
          variant="danger"
          icon="trash"
          style={{ flex: 1 }}
          onPress={() => {
            remove.mutate(item.id);
            onClose();
          }}
        >
          Remove
        </Button>
      </Row>
    </Sheet>
  );
}

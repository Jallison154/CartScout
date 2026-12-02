import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useToast } from '@/components/Toast';
import { Body, Button, Card, EmptyState, ErrorState, Field, Heading, IconButton, Loading, Muted, Row, Screen, Sheet } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { formatMoney, timeAgo } from '@/lib/format';
import { useCreateList, useLists, useMe } from '@/lib/queries';
import { radius, space, useTheme } from '@/lib/theme';

export default function ListsScreen() {
  const { c } = useTheme();
  const lists = useLists();
  const me = useMe();
  const create = useCreateList();
  const toast = useToast();
  const [sheet, setSheet] = useState(false);
  const [name, setName] = useState('');

  async function submit() {
    if (!name.trim()) return;
    try {
      const list = await create.mutateAsync(name.trim());
      setSheet(false);
      setName('');
      router.push(`/lists/${list.id}`);
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
    }
  }

  const header = (
    <Stack.Screen
      options={{
        title: 'Lists',
        headerRight: () => <IconButton icon="add-circle" size={28} color={c.primary} label="New list" onPress={() => setSheet(true)} />,
      }}
    />
  );

  if (lists.isPending) return <>{header}<Loading /></>;
  if (lists.isError) return <>{header}<ErrorState message={errorMessage(lists.error)} onRetry={() => lists.refetch()} /></>;

  const firstName = me.data?.user.name.split(' ')[0];

  return (
    <>
      {header}
      <Screen refreshControl={<RefreshControl refreshing={lists.isRefetching} onRefresh={() => void lists.refetch()} tintColor={c.primary} />}>
        {firstName ? <Muted style={{ marginBottom: space.md, fontSize: 16 }}>Hi {firstName} — here’s what {me.data?.household.members.length === 1 ? 'you need' : 'your household needs'}.</Muted> : null}

        {lists.data.length === 0 ? (
          <EmptyState
            icon="list"
            title="No lists yet"
            message="Make a list for this week’s shop, Costco runs, or anything else."
            action={<Button icon="add" onPress={() => setSheet(true)}>New list</Button>}
          />
        ) : (
          <View style={{ gap: space.md }}>
            {lists.data.map((l) => {
              const remaining = l.itemCount - l.checkedCount;
              const progress = l.itemCount ? l.checkedCount / l.itemCount : 0;
              return (
                <Card key={l.id} onPress={() => router.push(`/lists/${l.id}`)}>
                  <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <View style={{ flex: 1 }}>
                      <Heading style={{ fontSize: 19 }} numberOfLines={1}>{l.name}</Heading>
                      <Muted style={{ marginTop: 2 }}>
                        {l.itemCount === 0 ? 'Empty' : remaining === 0 ? 'All done' : `${remaining} to get`}
                        {l.checkedCount > 0 && remaining > 0 ? ` · ${l.checkedCount} in cart` : ''} · {timeAgo(l.updatedAt)}
                      </Muted>
                    </View>
                    {l.estimatedTotal != null ? (
                      <View style={{ alignItems: 'flex-end' }}>
                        <Body style={{ fontWeight: '800', fontSize: 18 }}>{formatMoney(l.estimatedTotal)}</Body>
                        <Muted style={{ fontSize: 12 }}>est. best price</Muted>
                      </View>
                    ) : (
                      <Ionicons name="chevron-forward" size={20} color={c.textFaint} />
                    )}
                  </Row>
                  {l.itemCount > 0 ? (
                    <View style={{ height: 6, borderRadius: radius.pill, backgroundColor: c.surfaceAlt, marginTop: space.md, overflow: 'hidden' }}>
                      <View style={{ height: 6, width: `${progress * 100}%`, backgroundColor: c.primary, borderRadius: radius.pill }} />
                    </View>
                  ) : null}
                </Card>
              );
            })}
            <Button variant="ghost" icon="add" onPress={() => setSheet(true)}>New list</Button>
          </View>
        )}
      </Screen>

      <Sheet visible={sheet} onClose={() => setSheet(false)} title="New list">
        <Field value={name} onChangeText={setName} placeholder="e.g. Weekly groceries, Costco run" autoFocus returnKeyType="done" onSubmitEditing={submit} />
        <Row style={{ flexWrap: 'wrap' }}>
          {['Weekly groceries', 'Costco run', 'Party', 'Pantry restock'].map((s) => (
            <Button key={s} size="sm" variant="secondary" onPress={() => setName(s)}>{s}</Button>
          ))}
        </Row>
        <Button onPress={submit} loading={create.isPending} disabled={!name.trim()}>Create list</Button>
      </Sheet>
    </>
  );
}

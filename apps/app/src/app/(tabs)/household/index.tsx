import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, Share, View } from 'react-native';
import { ServerSetting } from '@/components/ServerSetting';
import { useToast } from '@/components/Toast';
import { Body, Button, Card, Chip, confirm, Divider, ErrorState, Field, Heading, Loading, Muted, Row, Screen, SectionLabel, Sheet, StoreDot } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { useHouseholdAction, useMe, useStores, useUpdateHousehold, useUpdateMe } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { radius, space, useTheme } from '@/lib/theme';

export default function HouseholdScreen() {
  const { c } = useTheme();
  const toast = useToast();
  const me = useMe();
  const stores = useStores();
  const updateHousehold = useUpdateHousehold();
  const householdAction = useHouseholdAction();
  const updateMe = useUpdateMe();
  const { signOut } = useSession();
  const [edit, setEdit] = useState<null | 'household' | 'me' | 'join'>(null);
  const [text, setText] = useState('');

  const header = <Stack.Screen options={{ title: 'Household' }} />;
  if (me.isPending) return <>{header}<Loading /></>;
  if (me.isError) return <>{header}<ErrorState message={errorMessage(me.error)} onRetry={() => me.refetch()} /></>;
  const { household, user, features } = me.data;
  const s = household.settings;

  async function shareInvite() {
    const message = `Join our CartScout household! Open CartScout, choose “Join with a code”, and enter ${household.inviteCode}`;
    if (Platform.OS === 'web') {
      await Clipboard.setStringAsync(household.inviteCode);
      toast('Invite code copied');
    } else {
      await Share.share({ message });
    }
  }

  async function saveEdit() {
    const v = text.trim();
    if (!v) return;
    try {
      if (edit === 'household') await updateHousehold.mutateAsync({ name: v });
      if (edit === 'me') await updateMe.mutateAsync(v);
      if (edit === 'join') {
        if (!(await confirm('Switch households?', 'You’ll leave your current household and see the new one’s lists. If you’re the last member, the old household is deleted.', 'Join', false))) return;
        await householdAction.mutateAsync({ kind: 'join', inviteCode: v });
        toast('Joined household');
      }
      setEdit(null);
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
    }
  }

  const setting = (patch: { maxStoresPerTrip?: number; minSplitSavings?: number }) =>
    updateHousehold.mutate(patch, { onError: (e) => toast(errorMessage(e), { tone: 'error' }) });

  return (
    <>
      {header}
      <Screen style={{ gap: space.xl }}>
        <Card style={{ gap: space.md }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Heading style={{ fontSize: 22, flex: 1 }} numberOfLines={1}>{household.name}</Heading>
            <Button size="sm" variant="ghost" onPress={() => { setText(household.name); setEdit('household'); }}>Rename</Button>
          </Row>
          <View style={{ gap: space.sm }}>
            {household.members.map((m) => (
              <Row key={m.id}>
                <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Body style={{ color: c.primary, fontWeight: '800' }}>{m.name[0]?.toUpperCase()}</Body>
                </View>
                <View style={{ flex: 1 }}>
                  <Body style={{ fontWeight: '600' }}>{m.name}{m.id === user.id ? ' (you)' : ''}</Body>
                  <Muted style={{ fontSize: 13 }}>{m.email}</Muted>
                </View>
              </Row>
            ))}
          </View>
          <Divider />
          <View style={{ gap: space.sm }}>
            <Muted>Invite someone — they enter this code when they sign up:</Muted>
            <Row style={{ justifyContent: 'space-between' }}>
              <Pressable onPress={shareInvite} style={{ backgroundColor: c.surfaceAlt, borderRadius: radius.md, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
                <Body selectable style={{ fontSize: 24, fontWeight: '800', letterSpacing: 3, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) }}>{household.inviteCode}</Body>
              </Pressable>
              <Button size="sm" icon={Platform.OS === 'web' ? 'copy' : 'share-outline'} onPress={shareInvite}>{Platform.OS === 'web' ? 'Copy' : 'Share'}</Button>
            </Row>
            <Pressable onPress={async () => { if (await confirm('New invite code?', 'The old code will stop working.', 'Reset', false)) householdAction.mutate({ kind: 'reset-invite' }); }}>
              <Muted style={{ fontSize: 13, color: c.primary }}>Reset code</Muted>
            </Pressable>
          </View>
        </Card>

        <View>
          <SectionLabel>Stores you shop at</SectionLabel>
          <Card onPress={() => router.push('/household/stores')} style={{ gap: space.sm }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row style={{ flexWrap: 'wrap', flex: 1 }} gap={space.md}>
                {(stores.data ?? []).map((st) => (
                  <Row key={st.id} gap={6}>
                    <StoreDot color={st.color} />
                    <Body>{st.name}</Body>
                    {st.krogerLocationId ? <Ionicons name="flash" size={13} color={c.primary} accessibilityLabel="Kroger live prices" /> : null}
                  </Row>
                ))}
                {stores.data?.length === 0 ? <Muted>No stores yet</Muted> : null}
              </Row>
              <Ionicons name="chevron-forward" size={20} color={c.textFaint} />
            </Row>
          </Card>
        </View>

        <View>
          <SectionLabel>Shopping trips</SectionLabel>
          <Card style={{ gap: space.lg }}>
            <View style={{ gap: space.sm }}>
              <Body style={{ fontWeight: '600' }}>Most stores in one trip</Body>
              <Row gap={6}>
                {[1, 2, 3].map((n) => <Chip key={n} label={n === 1 ? 'Just one' : `Up to ${n}`} selected={s.maxStoresPerTrip === n} onPress={() => setting({ maxStoresPerTrip: n })} />)}
              </Row>
            </View>
            <View style={{ gap: space.sm }}>
              <Body style={{ fontWeight: '600' }}>Only add a stop if it saves at least</Body>
              <Row gap={6} style={{ flexWrap: 'wrap' }}>
                {[0, 3, 5, 10, 20].map((n) => <Chip key={n} label={n === 0 ? 'Any amount' : formatMoney(n).replace('.00', '')} selected={s.minSplitSavings === n} onPress={() => setting({ minSplitSavings: n })} />)}
              </Row>
            </View>
          </Card>
        </View>

        <View>
          <SectionLabel>Server features</SectionLabel>
          <Card style={{ gap: space.sm }}>
            <Feature on={features.receipts} label="AI receipt reading" off="Add ANTHROPIC_API_KEY to the server" />
            <Feature on={features.kroger} label="Kroger live prices" off="Add KROGER_CLIENT_ID and KROGER_CLIENT_SECRET to the server" />
          </Card>
        </View>

        <View>
          <SectionLabel>Your account</SectionLabel>
          <Card style={{ gap: space.md }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View>
                <Body style={{ fontWeight: '600' }}>{user.name}</Body>
                <Muted>{user.email}</Muted>
              </View>
              <Button size="sm" variant="ghost" onPress={() => { setText(user.name); setEdit('me'); }}>Edit</Button>
            </Row>
            <Divider />
            <Button variant="secondary" icon="enter-outline" onPress={() => { setText(''); setEdit('join'); }}>Join a different household</Button>
            <Button variant="danger" icon="log-out-outline" onPress={async () => { if (await confirm('Sign out?', 'You can sign back in any time.', 'Sign out')) await signOut(); }}>Sign out</Button>
          </Card>
          <ServerSetting />
        </View>
      </Screen>

      <Sheet visible={edit !== null} onClose={() => setEdit(null)} title={edit === 'household' ? 'Household name' : edit === 'me' ? 'Your name' : 'Join a household'}>
        <Field value={text} onChangeText={setText} autoFocus placeholder={edit === 'join' ? 'Invite code, e.g. ABCD-EF23' : undefined} autoCapitalize={edit === 'join' ? 'characters' : 'words'} returnKeyType="done" onSubmitEditing={saveEdit} />
        <Button onPress={saveEdit} loading={updateHousehold.isPending || updateMe.isPending || householdAction.isPending}>{edit === 'join' ? 'Join' : 'Save'}</Button>
      </Sheet>
    </>
  );
}

function Feature({ on, label, off }: { on: boolean; label: string; off: string }) {
  const { c } = useTheme();
  return (
    <Row style={{ alignItems: 'flex-start' }}>
      <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={on ? c.savings : c.textFaint} />
      <View style={{ flex: 1 }}>
        <Body style={{ fontWeight: '600' }}>{label}</Body>
        <Muted style={{ fontSize: 13 }}>{on ? 'On' : off}</Muted>
      </View>
    </Row>
  );
}

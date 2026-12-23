import { Link } from 'expo-router';
import { useRef, useState } from 'react';
import { View, type TextInputInstance } from 'react-native';
import { ServerSetting } from '@/components/ServerSetting';
import { Banner, Button, Card, Chip, Field, Muted, Row, Screen, Title } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { space, useTheme } from '@/lib/theme';

export default function SignUp() {
  const { c } = useTheme();
  const { signUp } = useSession();
  const [mode, setMode] = useState<'new' | 'join'>('new');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  async function submit() {
    if (!name.trim()) return setError('Enter your name');
    if (!email.trim()) return setError('Enter your email');
    if (password.length < 8) return setError('Use a password with at least 8 characters');
    if (mode === 'join' && !invite.trim()) return setError('Enter the invite code from your household');
    setBusy(true);
    setError(null);
    try {
      await signUp({ name: name.trim(), email: email.trim(), password, inviteCode: mode === 'join' ? invite.trim() : undefined });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen style={{ maxWidth: 480, gap: space.lg }}>
      <View>
        <Title>Create your account</Title>
        <Muted style={{ marginTop: space.xs, fontSize: 16 }}>Start a household, or join one someone already set up.</Muted>
      </View>

      <Row>
        <Chip label="Start a household" icon="home" selected={mode === 'new'} onPress={() => setMode('new')} />
        <Chip label="Join with a code" icon="people" selected={mode === 'join'} onPress={() => setMode('join')} />
      </Row>

      {mode === 'join' ? (
        <Card style={{ backgroundColor: c.primarySoft, borderColor: 'transparent', gap: space.sm }}>
          <Field
            label="Invite code"
            value={invite}
            onChangeText={setInvite}
            placeholder="ABCD-EF23"
            autoCapitalize="characters"
            autoCorrect={false}
            hint="Find it in Household on a phone that’s already set up."
          />
        </Card>
      ) : null}

      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Field label="Your name" value={name} onChangeText={setName} autoComplete="name" textContentType="givenName" returnKeyType="next" onSubmitEditing={() => emailRef.current?.focus()} />
      <Field
        ref={emailRef}
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <Field
        ref={passwordRef}
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        textContentType="newPassword"
        hint="At least 8 characters"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <Button size="lg" onPress={submit} loading={busy}>
        {mode === 'join' ? 'Join household' : 'Create household'}
      </Button>
      <Muted style={{ textAlign: 'center' }}>
        Already have an account?{' '}
        <Link href="/sign-in" replace style={{ color: c.primary, fontWeight: '700' }}>
          Sign in
        </Link>
      </Muted>
      <ServerSetting />
    </Screen>
  );
}

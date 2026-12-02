import { Link } from 'expo-router';
import { useRef, useState } from 'react';
import { View, type TextInputInstance } from 'react-native';
import { ServerSetting } from '@/components/ServerSetting';
import { Banner, Button, Field, Muted, Screen, Title } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { space, useTheme } from '@/lib/theme';

export default function SignIn() {
  const { c } = useTheme();
  const { signIn } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<TextInputInstance>(null);

  async function submit() {
    if (!email.trim() || !password) {
      setError('Enter your email and password');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen style={{ maxWidth: 480, gap: space.lg }}>
      <View>
        <Title>Welcome back</Title>
        <Muted style={{ marginTop: space.xs, fontSize: 16 }}>Sign in to your household’s lists.</Muted>
      </View>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Field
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
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <Button size="lg" onPress={submit} loading={busy}>Sign in</Button>
      <Muted style={{ textAlign: 'center' }}>
        New here?{' '}
        <Link href="/sign-up" replace style={{ color: c.primary, fontWeight: '700' }}>
          Create an account
        </Link>
      </Muted>
      <ServerSetting />
    </Screen>
  );
}

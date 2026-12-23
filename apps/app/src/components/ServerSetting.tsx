import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { api, checkServer, normalizeServer } from '@/lib/api';
import { space, useTheme } from '@/lib/theme';
import { Button, Field, Muted, Row, Sheet } from './ui';

/**
 * Shows which server the app talks to and lets you change it. The iPhone app needs your
 * server's LAN address (e.g. 192.168.1.20); the web app is served by the server itself.
 */
export function ServerSetting({ onChanged }: { onChanged?: () => void }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(api.server);
  const [status, setStatus] = useState<'idle' | 'checking' | 'bad'>('idle');
  const [, force] = useState(0);

  if (Platform.OS === 'web' && api.server === window.location.origin) return null;

  async function save() {
    setStatus('checking');
    const ok = await checkServer(value);
    if (!ok) {
      setStatus('bad');
      return;
    }
    await api.setServer(value);
    setStatus('idle');
    setOpen(false);
    force((n) => n + 1);
    onChanged?.();
  }

  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="Change server address">
        <Row style={{ justifyContent: 'center', paddingVertical: space.sm }} gap={6}>
          <Ionicons name={api.server ? 'server-outline' : 'alert-circle'} size={15} color={api.server ? c.textFaint : c.warning} />
          <Muted style={{ fontSize: 13, color: api.server ? c.textFaint : c.warning }}>
            {api.server ? `Server: ${api.server.replace(/^https?:\/\//, '')}` : 'Set your server address'}
          </Muted>
        </Row>
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title="CartScout server">
        <Muted style={{ lineHeight: 20 }}>
          Enter the address of the computer running the CartScout server — usually its IP on your Wi-Fi, like 192.168.1.20. Port 4000 is added automatically.
        </Muted>
        <Field
          value={value}
          onChangeText={(t) => {
            setValue(t);
            setStatus('idle');
          }}
          placeholder="192.168.1.20"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onSubmitEditing={save}
          error={status === 'bad' ? `No CartScout server answered at ${normalizeServer(value) || 'that address'}.` : null}
        />
        <View style={{ gap: space.sm }}>
          <Button onPress={save} loading={status === 'checking'} disabled={!value.trim()}>
            Connect
          </Button>
        </View>
      </Sheet>
    </>
  );
}

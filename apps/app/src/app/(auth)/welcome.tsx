import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ServerSetting } from '@/components/ServerSetting';
import { Body, Button, Muted, Row, Title } from '@/components/ui';
import { font, radius, space, useTheme } from '@/lib/theme';

const FEATURES: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; text: string }[] = [
  { icon: 'people', title: 'One list for the whole house', text: 'Everyone adds to the same list and sees changes instantly.' },
  { icon: 'pricetags', title: 'Know where it’s cheapest', text: 'Compare your stores and see whether a second stop is worth it.' },
  { icon: 'receipt', title: 'Prices that keep themselves current', text: 'Snap a receipt, scan a barcode, or pull live Kroger prices.' },
];

export default function Welcome() {
  const { c } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={styles.wrap}>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <View style={[styles.logo, { backgroundColor: c.primary }]}>
            <Ionicons name="cart" size={40} color={c.onPrimary} />
          </View>
          <Title style={{ fontSize: 40, marginTop: space.lg }}>CartScout</Title>
          <Body style={{ color: c.textMuted, fontSize: 18, marginTop: space.xs, fontFamily: font.display }}>The smart grocery list for your household.</Body>

          <View style={{ marginTop: space.xxl, gap: space.lg }}>
            {FEATURES.map((f) => (
              <Row key={f.title} gap={space.md} style={{ alignItems: 'flex-start' }}>
                <View style={[styles.featureIcon, { backgroundColor: c.primarySoft }]}>
                  <Ionicons name={f.icon} size={20} color={c.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Body style={{ fontWeight: '700' }}>{f.title}</Body>
                  <Muted style={{ marginTop: 2, lineHeight: 19 }}>{f.text}</Muted>
                </View>
              </Row>
            ))}
          </View>
        </View>

        <View style={{ gap: space.sm }}>
          <Button size="lg" onPress={() => router.push('/sign-up')}>Get started</Button>
          <Button size="lg" variant="secondary" onPress={() => router.push('/sign-in')}>I have an account</Button>
          <ServerSetting />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: space.xl, width: '100%', maxWidth: 480, alignSelf: 'center' },
  logo: { width: 76, height: 76, borderRadius: radius.xl, alignItems: 'center', justifyContent: 'center' },
  featureIcon: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});

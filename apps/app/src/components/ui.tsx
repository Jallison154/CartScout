import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { forwardRef, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputInstance,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font, radius, space, useTheme } from '@/lib/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function haptic(kind: 'light' | 'success' | 'warning' = 'light') {
  if (Platform.OS === 'web') return;
  if (kind === 'light') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  else void Haptics.notificationAsync(kind === 'success' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
}

/** Cross-platform confirm (React Native's Alert is a no-op on web). */
export function confirm(title: string, message: string, confirmLabel = 'Delete', destructive = true): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]),
  );
}

// ---------- text ----------

type TextProps = { children: ReactNode; style?: StyleProp<TextStyle>; numberOfLines?: number; selectable?: boolean };

export function Title({ children, style }: TextProps) {
  const { c } = useTheme();
  return <Text style={[{ color: c.text, fontSize: 28, fontWeight: '800', fontFamily: font.display, letterSpacing: -0.5 }, style]}>{children}</Text>;
}

export function Heading({ children, style, numberOfLines }: TextProps) {
  const { c } = useTheme();
  return (
    <Text numberOfLines={numberOfLines} style={[{ color: c.text, fontSize: 17, fontWeight: '700', fontFamily: font.display }, style]}>
      {children}
    </Text>
  );
}

export function Body({ children, style, numberOfLines, selectable }: TextProps) {
  const { c } = useTheme();
  return (
    <Text selectable={selectable} numberOfLines={numberOfLines} style={[{ color: c.text, fontSize: 16, fontFamily: font.body }, style]}>
      {children}
    </Text>
  );
}

export function Muted({ children, style, numberOfLines }: TextProps) {
  const { c } = useTheme();
  return (
    <Text numberOfLines={numberOfLines} style={[{ color: c.textMuted, fontSize: 14, fontFamily: font.body }, style]}>
      {children}
    </Text>
  );
}

export function SectionLabel({ children, style }: TextProps) {
  const { c } = useTheme();
  return (
    <Text style={[{ color: c.textMuted, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: space.sm }, style]}>
      {children}
    </Text>
  );
}

// ---------- layout ----------

export function Screen({
  children,
  scroll = true,
  padded = true,
  style,
  refreshControl,
}: {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
  refreshControl?: ComponentProps<typeof ScrollView>['refreshControl'];
}) {
  const { c } = useTheme();
  const content = [padded && { padding: space.lg, paddingBottom: space.xxl * 2 }, styles.maxWidth, style];
  if (!scroll) return <View style={[{ flex: 1, backgroundColor: c.bg }]}><View style={[{ flex: 1 }, ...content]}>{children}</View></View>;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      refreshControl={refreshControl}
    >
      {children}
    </ScrollView>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const { c } = useTheme();
  const base = [styles.card, { backgroundColor: c.surface, borderColor: c.border }, style];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [...base, pressed && { opacity: 0.85, transform: [{ scale: 0.995 }] }]}>
      {children}
    </Pressable>
  );
}

export function Row({ children, style, gap = space.sm }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const { c } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.borderStrong, marginLeft: inset }} />;
}

// ---------- controls ----------

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  children,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  size = 'md',
  style,
}: {
  children: ReactNode;
  onPress?: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const palette = {
    primary: { bg: c.primary, fg: c.onPrimary, border: c.primary },
    secondary: { bg: c.surface, fg: c.text, border: c.borderStrong },
    ghost: { bg: 'transparent', fg: c.primary, border: 'transparent' },
    danger: { bg: c.dangerSoft, fg: c.danger, border: 'transparent' },
  }[variant];
  const height = { sm: 36, md: 48, lg: 54 }[size];
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      onPress={inactive ? undefined : onPress}
      style={({ pressed }) => [
        styles.button,
        { height, backgroundColor: palette.bg, borderColor: palette.border, paddingHorizontal: size === 'sm' ? space.md : space.lg },
        pressed && !inactive && { opacity: 0.8 },
        disabled && { opacity: 0.45 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={size === 'sm' ? 16 : 19} color={palette.fg} /> : null}
          <Text style={{ color: palette.fg, fontSize: size === 'sm' ? 14 : 16, fontWeight: '700' }}>{children}</Text>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({
  icon,
  onPress,
  label,
  color,
  size = 22,
  style,
}: {
  icon: IconName;
  onPress: () => void;
  label: string;
  color?: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [{ padding: 6, borderRadius: radius.pill }, pressed && { backgroundColor: c.surfaceAlt }, style]}
    >
      <Ionicons name={icon} size={size} color={color ?? c.text} />
    </Pressable>
  );
}

export const Field = forwardRef<TextInputInstance, TextInputProps & { label?: string; error?: string | null; hint?: string }>(function Field(
  { label, error, hint, style, ...props },
  ref,
) {
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={{ color: c.textMuted, fontSize: 14, fontWeight: '600' }}>{label}</Text> : null}
      <TextInput
        ref={ref}
        placeholderTextColor={c.textFaint}
        {...props}
        onFocus={(e) => {
          setFocused(true);
          props.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          props.onBlur?.(e);
        }}
        style={[
          styles.input,
          { color: c.text, backgroundColor: c.surface, borderColor: error ? c.danger : focused ? c.primary : c.borderStrong },
          Platform.OS === 'web' && ({ outlineStyle: 'none' } as object),
          style,
        ]}
      />
      {error ? <Text style={{ color: c.danger, fontSize: 13 }}>{error}</Text> : hint ? <Text style={{ color: c.textFaint, fontSize: 13 }}>{hint}</Text> : null}
    </View>
  );
});

export function Chip({
  label,
  selected,
  onPress,
  color,
  icon,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  color?: string;
  icon?: IconName;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: selected ? c.primary : c.surface, borderColor: selected ? c.primary : c.borderStrong },
        pressed && { opacity: 0.8 },
      ]}
    >
      {color ? <View style={[styles.dot, { backgroundColor: color }]} /> : null}
      {icon ? <Ionicons name={icon} size={15} color={selected ? c.onPrimary : c.textMuted} /> : null}
      <Text style={{ color: selected ? c.onPrimary : c.text, fontWeight: '600', fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

export function StoreDot({ color, size = 10 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
}

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'savings' | 'warning' | 'primary' }) {
  const { c } = useTheme();
  const map = {
    neutral: { bg: c.surfaceAlt, fg: c.textMuted },
    savings: { bg: c.savingsSoft, fg: c.savings },
    warning: { bg: c.warningSoft, fg: c.warning },
    primary: { bg: c.primarySoft, fg: c.primary },
  }[tone];
  return (
    <View style={{ backgroundColor: map.bg, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3 }}>
      <Text style={{ color: map.fg, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

// ---------- states ----------

export function Loading({ label }: { label?: string }) {
  const { c } = useTheme();
  return (
    <View style={[styles.center, { backgroundColor: c.bg }]}>
      <ActivityIndicator color={c.primary} size="large" />
      {label ? <Muted style={{ marginTop: space.md }}>{label}</Muted> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { c } = useTheme();
  return (
    <View style={[styles.center, { backgroundColor: c.bg, padding: space.xl }]}>
      <Ionicons name="cloud-offline-outline" size={44} color={c.textFaint} />
      <Body style={{ textAlign: 'center', marginTop: space.md, maxWidth: 340 }}>{message}</Body>
      {onRetry ? <Button variant="secondary" onPress={onRetry} style={{ marginTop: space.lg }} icon="refresh">Try again</Button> : null}
    </View>
  );
}

export function EmptyState({ icon, title, message, action }: { icon: IconName; title: string; message: string; action?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.xxl, paddingHorizontal: space.lg }}>
      <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={34} color={c.primary} />
      </View>
      <Heading style={{ marginTop: space.lg, textAlign: 'center' }}>{title}</Heading>
      <Muted style={{ textAlign: 'center', marginTop: space.xs, maxWidth: 320, lineHeight: 20 }}>{message}</Muted>
      {action ? <View style={{ marginTop: space.lg }}>{action}</View> : null}
    </View>
  );
}

export function Banner({ tone = 'warning', icon, children, action }: { tone?: 'warning' | 'danger' | 'info' | 'savings'; icon?: IconName; children: ReactNode; action?: ReactNode }) {
  const { c } = useTheme();
  const map = {
    warning: { bg: c.warningSoft, fg: c.warning, icon: 'alert-circle' as IconName },
    danger: { bg: c.dangerSoft, fg: c.danger, icon: 'close-circle' as IconName },
    info: { bg: c.primarySoft, fg: c.primary, icon: 'information-circle' as IconName },
    savings: { bg: c.savingsSoft, fg: c.savings, icon: 'trending-down' as IconName },
  }[tone];
  return (
    <View style={{ backgroundColor: map.bg, borderRadius: radius.md, padding: space.md, flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
      <Ionicons name={icon ?? map.icon} size={20} color={map.fg} />
      <Text style={{ color: map.fg, flex: 1, fontSize: 14, fontWeight: '600', lineHeight: 19 }}>{children}</Text>
      {action}
    </View>
  );
}

// ---------- sheet ----------

/**
 * Bottom sheet built on Modal so it behaves the same on iPhone and web
 * (Expo Router's native form sheets don't exist on web).
 */
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: visible ? 1 : 0, duration: 180, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [visible, fade]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]} />
        <View
          style={[
            styles.sheet,
            { backgroundColor: c.surface, paddingBottom: Math.max(insets.bottom, space.lg) },
            Platform.OS === 'web' && { alignSelf: 'center', width: '100%', maxWidth: 560 },
          ]}
        >
          <View style={[styles.grabber, { backgroundColor: c.borderStrong }]} />
          {title ? (
            <Row style={{ justifyContent: 'space-between', marginBottom: space.md }}>
              <Heading style={{ fontSize: 20, flex: 1 }} numberOfLines={2}>{title}</Heading>
              <IconButton icon="close" label="Close" onPress={onClose} color={c.textMuted} />
            </Row>
          ) : null}
          <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 620 }} contentContainerStyle={{ gap: space.md }}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  maxWidth: { width: '100%', maxWidth: 720, alignSelf: 'center' },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg },
  button: { borderRadius: radius.md, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  input: { borderWidth: 1.5, borderRadius: radius.md, paddingHorizontal: space.md, height: 50, fontSize: 16 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 12, height: 34 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  sheet: { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingHorizontal: space.lg, paddingTop: space.sm },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: space.md },
});

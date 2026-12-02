import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import { errorMessage } from '@/lib/api';
import { useAddItem, useSuggestions } from '@/lib/queries';
import { useDebounced } from '@/lib/useDebounced';
import { CATEGORY_META, radius, space, useTheme } from '@/lib/theme';
import { useToast } from './Toast';
import { haptic, Muted } from './ui';

/**
 * The always-visible add bar at the bottom of a list. Type “2 lb chicken” and hit return,
 * or tap a suggestion. The keyboard stays up so you can add several items in a row.
 */
export function AddBar({ listId }: { listId: number }) {
  const { c } = useTheme();
  const toast = useToast();
  const add = useAddItem(listId);
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<TextInputInstance>(null);
  const q = useDebounced(text.trim(), 150);
  const suggestions = useSuggestions(q, focused);

  async function submit(body: { text?: string; productId?: number }, label: string) {
    setText('');
    haptic();
    try {
      const res = await add.mutateAsync(body);
      if (res.merged) toast(`${label} is already on the list — quantity now ${res.item.quantity}`, { tone: 'info' });
    } catch (e) {
      setText(label);
      toast(errorMessage(e), { tone: 'error' });
    }
    inputRef.current?.focus();
  }

  const shown = focused ? (suggestions.data ?? []).filter((s) => s.name.toLowerCase() !== text.trim().toLowerCase()).slice(0, 8) : [];

  return (
    <View style={[styles.wrap, { backgroundColor: c.bg, borderTopColor: c.border }]}>
      {shown.length ? (
        <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm }}>
          {!q ? <Muted style={{ alignSelf: 'center', fontSize: 13 }}>Frequent:</Muted> : null}
          {shown.map((s) => {
            const meta = CATEGORY_META[s.category];
            return (
              <Pressable
                key={`${s.id ?? 'c'}-${s.name}`}
                onPress={() => submit(s.id ? { productId: s.id } : { text: s.name }, s.name)}
                style={({ pressed }) => [styles.suggestion, { backgroundColor: c.surface, borderColor: c.borderStrong }, pressed && { opacity: 0.7 }]}
              >
                <Ionicons name={meta.icon as never} size={14} color={meta.tint} />
                <Muted style={{ color: c.text, fontWeight: '600' }}>{s.name}</Muted>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
      <View style={[styles.row, styles.maxWidth]}>
        <View style={[styles.inputWrap, { backgroundColor: c.surface, borderColor: focused ? c.primary : c.borderStrong }]}>
          <Ionicons name="add" size={22} color={c.primary} />
          <TextInput
            ref={inputRef}
            value={text}
            onChangeText={setText}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder="Add an item — try “2 lb chicken”"
            placeholderTextColor={c.textFaint}
            returnKeyType="done"
            submitBehavior="submit"
            autoCorrect
            autoCapitalize="sentences"
            onSubmitEditing={(e) => {
              // Read the native value: the last keystroke may not be in state yet when Return fires.
              const value = (e.nativeEvent.text ?? text).trim();
              if (value) void submit({ text: value }, value);
            }}
            style={[styles.input, { color: c.text }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
            accessibilityLabel="Add an item"
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Scan a barcode"
          onPress={() => router.push({ pathname: '/scan-barcode', params: { listId: String(listId) } })}
          style={({ pressed }) => [styles.scanBtn, { backgroundColor: c.primary }, pressed && { opacity: 0.8 }]}
        >
          <Ionicons name="barcode-outline" size={24} color={c.onPrimary} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.sm, paddingBottom: space.sm },
  maxWidth: { width: '100%', maxWidth: 720, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg },
  inputWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderRadius: radius.pill, paddingHorizontal: space.md, height: 48, gap: 6 },
  input: { flex: 1, fontSize: 16, height: 46 },
  scanBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  suggestion: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 12, height: 34 },
});

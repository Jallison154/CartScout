import Ionicons from '@expo/vector-icons/Ionicons';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, space, useTheme } from '@/lib/theme';

type ToastOpts = { tone?: 'success' | 'error' | 'info'; action?: { label: string; onPress: () => void } };
const ToastContext = createContext<(message: string, opts?: ToastOpts) => void>(() => {});

/** Lightweight toast for confirmations and undo. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { c, dark } = useTheme();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<{ message: string } & ToastOpts>({ message: '' });
  const anim = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback(
    (message: string, opts: ToastOpts = {}) => {
      if (timer.current) clearTimeout(timer.current);
      setToast({ message, ...opts });
      Animated.spring(anim, { toValue: 1, useNativeDriver: Platform.OS !== 'web' }).start();
      timer.current = setTimeout(() => Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: Platform.OS !== 'web' }).start(), opts.action ? 5000 : 2800);
    },
    [anim],
  );

  const hide = () => Animated.timing(anim, { toValue: 0, duration: 150, useNativeDriver: Platform.OS !== 'web' }).start();
  const icon = toast.tone === 'error' ? 'alert-circle' : toast.tone === 'info' ? 'information-circle' : 'checkmark-circle';
  const iconColor = toast.tone === 'error' ? '#FF8A80' : '#7EE2AE';

  return (
    <ToastContext.Provider value={show}>
      {children}
      <Animated.View
        pointerEvents={toast.message ? 'box-none' : 'none'}
        style={[
          styles.wrap,
          {
            bottom: insets.bottom + 72,
            opacity: anim,
            transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) }],
          },
        ]}
      >
        <Pressable onPress={hide} style={[styles.toast, { backgroundColor: dark ? '#26332B' : '#17211B' }]}>
          <Ionicons name={icon} size={20} color={iconColor} />
          <Text style={styles.text}>{toast.message}</Text>
          {toast.action ? (
            <Pressable
              hitSlop={10}
              onPress={() => {
                toast.action?.onPress();
                hide();
              }}
            >
              <Text style={styles.action}>{toast.action.label}</Text>
            </Pressable>
          ) : null}
        </Pressable>
      </Animated.View>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: space.lg, right: space.lg, alignItems: 'center' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.lg,
    maxWidth: 520,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  text: { color: '#FFFFFF', fontSize: 15, fontWeight: '600', flexShrink: 1 },
  action: { color: '#7EE2AE', fontSize: 15, fontWeight: '800', marginLeft: space.sm },
});

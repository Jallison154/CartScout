import { useTheme } from './theme';

/** Shared header look for each tab's stack: compact title on the app background. */
export function useStackOptions() {
  const { c } = useTheme();
  return {
    contentStyle: { backgroundColor: c.bg },
    headerTintColor: c.primary,
    headerTitleStyle: { color: c.text, fontWeight: '700' as const },
    headerLargeTitle: false,
    headerShadowVisible: false,
    headerStyle: { backgroundColor: c.bg },
    headerBackTitle: 'Back',
  };
}

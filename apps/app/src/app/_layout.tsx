import { QueryClient, QueryClientProvider, focusManager, onlineManager } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '@/components/Toast';
import { Loading } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useRealtimeSync } from '@/lib/realtime';
import { SessionProvider, useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';

// Refetch when the app comes back to the foreground (native has no window focus events).
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
  onlineManager.setOnline(true);
}

function RootNavigator() {
  const { status } = useSession();
  const { c, dark } = useTheme();
  useRealtimeSync(status === 'signedIn');

  if (status === 'loading') return <Loading />;

  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: c.bg },
          headerTintColor: c.primary,
          headerStyle: { backgroundColor: c.bg },
          headerTitleStyle: { color: c.text },
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Protected guard={status === 'signedIn'}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="scan-barcode" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
          <Stack.Screen
            name="receipt/[id]"
            options={{ headerShown: true, title: 'Review receipt', presentation: Platform.OS === 'ios' ? 'modal' : 'card', headerTransparent: false }}
          />
        </Stack.Protected>
        <Stack.Protected guard={status === 'signedOut'}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 10_000,
            retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
          },
        },
      }),
  );

  useEffect(() => {
    if (Platform.OS === 'web') document.title = 'CartScout';
  }, []);

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <ToastProvider>
            <RootNavigator />
          </ToastProvider>
        </SessionProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AuthResponse } from '@cartscout/shared';
import { api } from './api';

type Status = 'loading' | 'signedOut' | 'signedIn';

type Session = {
  status: Status;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (args: { name: string; email: string; password: string; inviteCode?: string }) => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const queryClient = useQueryClient();

  useEffect(() => {
    api.onSignedOut = () => {
      queryClient.clear();
      setStatus('signedOut');
    };
    void api.load().then(({ hasSession }) => setStatus(hasSession ? 'signedIn' : 'signedOut'));
  }, [queryClient]);

  const finish = useCallback(async (res: AuthResponse) => {
    queryClient.clear();
    await api.setTokens(res.tokens);
    setStatus('signedIn');
  }, [queryClient]);

  const value = useMemo<Session>(
    () => ({
      status,
      signIn: async (email, password) => finish(await api.request<AuthResponse>('POST', '/auth/login', { email, password }, { auth: false })),
      signUp: async (args) => finish(await api.request<AuthResponse>('POST', '/auth/register', args, { auth: false })),
      signOut: async () => {
        const refreshToken = api.refreshToken;
        if (refreshToken) api.request('POST', '/auth/logout', { refreshToken }, { auth: false }).catch(() => {});
        await api.setTokens(null);
        queryClient.clear();
        setStatus('signedOut');
      },
    }),
    [status, finish, queryClient],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}

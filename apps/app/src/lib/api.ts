import { Platform } from 'react-native';
import type { ApiErrorBody, AuthResponse, AuthTokens } from '@cartscout/shared';
import { storage } from './storage';

const KEYS = { server: 'cartscout.server', tokens: 'cartscout.tokens' } as const;

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

function defaultServer(): string {
  const env = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (env) return env.replace(/\/$/, '');
  // The web build is served by the CartScout server itself, so same-origin just works.
  if (Platform.OS === 'web' && typeof window !== 'undefined') return window.location.origin;
  return '';
}

/**
 * Holds the server address and tokens, refreshes the access token on 401, and
 * exposes typed JSON helpers. A single instance is shared app-wide.
 */
class ApiClient {
  server = defaultServer();
  private tokens: AuthTokens | null = null;
  private refreshing: Promise<boolean> | null = null;
  onSignedOut: (() => void) | null = null;
  onTokens: ((t: AuthTokens | null) => void) | null = null;

  async load(): Promise<{ hasSession: boolean }> {
    const [server, tokens] = await Promise.all([storage.get(KEYS.server), storage.get(KEYS.tokens)]);
    if (server) this.server = server;
    if (tokens) {
      try {
        this.tokens = JSON.parse(tokens);
      } catch {
        this.tokens = null;
      }
    }
    return { hasSession: !!this.tokens };
  }

  get accessToken(): string | null {
    return this.tokens?.accessToken ?? null;
  }

  get refreshToken(): string | null {
    return this.tokens?.refreshToken ?? null;
  }

  async setServer(url: string): Promise<void> {
    this.server = normalizeServer(url);
    await storage.set(KEYS.server, this.server);
  }

  async setTokens(tokens: AuthTokens | null): Promise<void> {
    this.tokens = tokens;
    await storage.set(KEYS.tokens, tokens ? JSON.stringify(tokens) : null);
    this.onTokens?.(tokens);
  }

  wsUrl(): string | null {
    if (!this.server || !this.tokens) return null;
    return `${this.server.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(this.tokens.accessToken)}`;
  }

  private async refresh(): Promise<boolean> {
    if (!this.tokens) return false;
    this.refreshing ??= (async () => {
      try {
        const res = await fetch(`${this.server}/api/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: this.tokens!.refreshToken }),
        });
        if (!res.ok) return false;
        const json = (await res.json()) as { data: AuthResponse };
        await this.setTokens(json.data.tokens);
        return true;
      } catch {
        return false;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  async request<T>(method: string, path: string, body?: unknown, opts: { auth?: boolean; form?: FormData } = {}): Promise<T> {
    if (!this.server) throw new ApiError('Set your CartScout server address first', 0, 'NO_SERVER');
    const send = () => {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (opts.auth !== false && this.tokens) headers.Authorization = `Bearer ${this.tokens.accessToken}`;
      return fetch(`${this.server}/api${path}`, {
        method,
        headers,
        body: opts.form ?? (body === undefined ? undefined : JSON.stringify(body)),
      });
    };

    let res: Response;
    try {
      res = await send();
      if (res.status === 401 && opts.auth !== false && this.tokens) {
        if (await this.refresh()) res = await send();
        else {
          await this.setTokens(null);
          this.onSignedOut?.();
          throw new ApiError('Your session ended. Please sign in again.', 401, 'SESSION_ENDED');
        }
      }
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(`Can’t reach the CartScout server at ${this.server}. Check that it’s running and you’re on the same network.`, 0, 'NETWORK');
    }

    if (res.status === 204) return undefined as T;
    let json: { data?: T; error?: ApiErrorBody } = {};
    try {
      json = await res.json();
    } catch {
      // non-JSON (e.g. proxy error page)
    }
    if (!res.ok) throw new ApiError(json.error?.message ?? `Request failed (${res.status})`, res.status, json.error?.code);
    return json.data as T;
  }

  get = <T>(path: string) => this.request<T>('GET', path);
  post = <T>(path: string, body?: unknown) => this.request<T>('POST', path, body ?? {});
  patch = <T>(path: string, body: unknown) => this.request<T>('PATCH', path, body);
  del = <T = void>(path: string) => this.request<T>('DELETE', path);
  upload = <T>(path: string, form: FormData) => this.request<T>('POST', path, undefined, { form });
}

export function normalizeServer(url: string): string {
  let u = url.trim().replace(/\/+$/, '');
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = `http://${u}`;
  // Bare IPs/hosts without a port get the default server port.
  if (!/:\d+$/.test(u.replace(/^https?:\/\//, '')) && /^http:\/\//i.test(u)) u = `${u}:4000`;
  return u;
}

export async function checkServer(url: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${normalizeServer(url)}/health`, { signal: controller.signal });
    clearTimeout(t);
    const json = (await res.json()) as { status?: string };
    return json.status === 'ok';
  } catch {
    return false;
  }
}

export const api = new ApiClient();

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return 'Something went wrong';
}

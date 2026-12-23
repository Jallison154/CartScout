import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { RealtimeEvent } from '@cartscout/shared';
import { api } from './api';
import { invalidatePrices, qk } from './queries';

/**
 * Keeps the household in sync: when anyone changes a list, prices or stores, the server
 * pushes a tiny event and we refetch the affected queries. Reconnects with backoff and
 * whenever the app returns to the foreground.
 */
export function useRealtimeSync(enabled: boolean) {
  const qc = useQueryClient();
  const socketRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let closed = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const handle = (e: RealtimeEvent) => {
      switch (e.type) {
        case 'lists':
          void qc.invalidateQueries({ queryKey: qk.lists });
          break;
        case 'list':
          void qc.invalidateQueries({ queryKey: qk.list(e.listId) });
          void qc.invalidateQueries({ queryKey: qk.compare(e.listId) });
          break;
        case 'prices':
          invalidatePrices(qc);
          break;
        case 'stores':
          void qc.invalidateQueries({ queryKey: qk.stores });
          break;
        case 'household':
          void qc.invalidateQueries({ queryKey: qk.me });
          break;
        case 'receipt':
          void qc.invalidateQueries({ queryKey: qk.receipt(e.receiptId) });
          void qc.invalidateQueries({ queryKey: qk.receipts });
          break;
      }
    };

    const connect = () => {
      if (closed) return;
      const url = api.wsUrl();
      if (!url) return;
      const ws = new WebSocket(url);
      socketRef.current = ws;
      ws.onopen = () => {
        if (attempt > 0) void qc.invalidateQueries(); // catch up on anything missed while offline
        attempt = 0;
      };
      ws.onmessage = (msg) => {
        try {
          handle(JSON.parse(String(msg.data)) as RealtimeEvent);
        } catch {
          // ignore malformed
        }
      };
      ws.onclose = () => {
        if (closed) return;
        attempt++;
        timer = setTimeout(connect, Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5)));
      };
    };

    connect();
    // A new access token means a new socket (the old one authenticated with the old token).
    api.onTokens = (t) => {
      if (!t) return;
      socketRef.current?.close();
    };
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && socketRef.current?.readyState !== WebSocket.OPEN) {
        if (timer) clearTimeout(timer);
        attempt = 1;
        connect();
      }
    });

    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      sub.remove();
      api.onTokens = null;
      socketRef.current?.close();
    };
  }, [enabled, qc]);
}

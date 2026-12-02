import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { RealtimeEvent } from '@cartscout/shared';

type Verify = (token: string) => { householdId: number } | null;

/**
 * Household-scoped broadcast hub. Clients connect to /ws?token=<accessToken> and receive
 * small "something changed" events; they refetch what they need.
 */
export class Realtime {
  private rooms = new Map<number, Set<WebSocket>>();
  private wss: WebSocketServer | null = null;

  attach(server: Server, verify: Verify): void {
    this.wss = new WebSocketServer({ server, path: '/ws' });
    this.wss.on('connection', (socket, req) => {
      const url = new URL(req.url ?? '', 'http://localhost');
      const auth = verify(url.searchParams.get('token') ?? '');
      if (!auth) {
        socket.close(4401, 'unauthorized');
        return;
      }
      const room = this.rooms.get(auth.householdId) ?? new Set();
      room.add(socket);
      this.rooms.set(auth.householdId, room);
      (socket as WebSocket & { alive?: boolean }).alive = true;
      socket.on('pong', () => ((socket as WebSocket & { alive?: boolean }).alive = true));
      socket.on('close', () => room.delete(socket));
    });

    // Drop dead connections (phones that went to sleep) every 30s.
    const timer = setInterval(() => {
      for (const room of this.rooms.values()) {
        for (const s of room) {
          const ws = s as WebSocket & { alive?: boolean };
          if (!ws.alive) {
            ws.terminate();
            room.delete(ws);
            continue;
          }
          ws.alive = false;
          ws.ping();
        }
      }
    }, 30_000);
    timer.unref();
  }

  emit(householdId: number, ...events: RealtimeEvent[]): void {
    const room = this.rooms.get(householdId);
    if (!room) return;
    for (const event of events) {
      const msg = JSON.stringify(event);
      for (const s of room) if (s.readyState === s.OPEN) s.send(msg);
    }
  }

  close(): void {
    this.wss?.close();
  }
}

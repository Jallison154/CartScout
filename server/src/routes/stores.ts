import { Router } from 'express';
import { z } from 'zod';
import type { KrogerLocation, Store } from '@cartscout/shared';
import type { Deps } from '../app.js';
import { all, get, run, type Db } from '../db/index.js';
import { authOf } from '../lib/auth.js';
import { body, handler, HttpError, intParam } from '../lib/http.js';

type StoreRow = { id: number; name: string; color: string; kroger_location_id: string | null; address: string | null };
const toStore = (s: StoreRow): Store => ({ id: s.id, name: s.name, color: s.color, krogerLocationId: s.kroger_location_id, address: s.address });

const PALETTE = ['#0F766E', '#7C3AED', '#C2410C', '#0369A1', '#BE185D', '#4D7C0F', '#B45309', '#475569'];

export function listStores(db: Db, householdId: number): Store[] {
  return all<StoreRow>(db, 'SELECT * FROM stores WHERE household_id = ? ORDER BY id', householdId).map(toStore);
}

export function createStore(db: Db, householdId: number, name: string, extra: { color?: string; krogerLocationId?: string | null; address?: string | null } = {}): Store {
  const clean = name.trim().slice(0, 60);
  const dupe = get<StoreRow>(db, 'SELECT * FROM stores WHERE household_id = ? AND lower(name) = lower(?)', householdId, clean);
  if (dupe) return toStore(dupe);
  const count = get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM stores WHERE household_id = ?', householdId)!.n;
  const { id } = run(
    db,
    'INSERT INTO stores (household_id, name, color, kroger_location_id, address) VALUES (?, ?, ?, ?, ?)',
    householdId,
    clean,
    extra.color ?? PALETTE[count % PALETTE.length]!,
    extra.krogerLocationId ?? null,
    extra.address ?? null,
  );
  return toStore(get<StoreRow>(db, 'SELECT * FROM stores WHERE id = ?', id)!);
}

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color must be like #12AB34');
const StoreBody = z.object({
  name: z.string().trim().min(1, 'Enter a store name').max(60),
  color: hex.optional(),
  krogerLocationId: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(200).nullable().optional(),
});

export function storeRoutes({ db, realtime, kroger }: Deps): Router {
  const r = Router();

  r.get('/stores', handler((req) => listStores(db, authOf(req).householdId)));

  r.post(
    '/stores',
    handler((req, res) => {
      const { householdId } = authOf(req);
      const b = body(req, StoreBody);
      const store = createStore(db, householdId, b.name, b);
      realtime.emit(householdId, { type: 'stores' }, { type: 'lists' });
      res.status(201);
      return store;
    }),
  );

  r.patch(
    '/stores/:id',
    handler((req) => {
      const { householdId } = authOf(req);
      const id = intParam(req, 'id');
      const b = body(req, StoreBody.partial());
      const store = get<StoreRow>(db, 'SELECT * FROM stores WHERE id = ? AND household_id = ?', id, householdId);
      if (!store) throw new HttpError(404, 'Store not found', 'NOT_FOUND');
      run(
        db,
        'UPDATE stores SET name = ?, color = ?, kroger_location_id = ?, address = ? WHERE id = ?',
        b.name ?? store.name,
        b.color ?? store.color,
        b.krogerLocationId !== undefined ? b.krogerLocationId : store.kroger_location_id,
        b.address !== undefined ? b.address : store.address,
        id,
      );
      realtime.emit(householdId, { type: 'stores' });
      return toStore(get<StoreRow>(db, 'SELECT * FROM stores WHERE id = ?', id)!);
    }),
  );

  r.delete(
    '/stores/:id',
    handler((req) => {
      const { householdId } = authOf(req);
      const { changes } = run(db, 'DELETE FROM stores WHERE id = ? AND household_id = ?', intParam(req, 'id'), householdId);
      if (!changes) throw new HttpError(404, 'Store not found', 'NOT_FOUND');
      realtime.emit(householdId, { type: 'stores' }, { type: 'lists' }, { type: 'prices' });
      return undefined;
    }),
  );

  r.get(
    '/kroger/locations',
    handler(async (req): Promise<KrogerLocation[]> => {
      if (!kroger) throw new HttpError(400, 'Kroger prices aren’t set up on this server', 'KROGER_DISABLED');
      const zip = String(req.query.zip ?? '').trim();
      if (!/^\d{5}$/.test(zip)) throw new HttpError(400, 'Enter a 5-digit ZIP code', 'VALIDATION_ERROR');
      return kroger.locations(zip);
    }),
  );

  return r;
}

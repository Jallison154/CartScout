import { Router } from 'express';
import { z } from 'zod';
import type { Household, MeResponse, User } from '@cartscout/shared';
import type { Deps } from '../app.js';
import { all, get, run, tx, type Db } from '../db/index.js';
import { authOf, newInviteCode } from '../lib/auth.js';
import { body, handler, HttpError } from '../lib/http.js';
import { getSettings } from '../services/lists.js';

export const normalizeInvite = (code: string) => {
  const c = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
};

export function loadHousehold(db: Db, householdId: number): Household {
  const h = get<{ id: number; name: string; invite_code: string }>(db, 'SELECT id, name, invite_code FROM households WHERE id = ?', householdId);
  if (!h) throw new HttpError(404, 'Household not found', 'NOT_FOUND');
  const members = all<User>(db, 'SELECT id, email, name FROM users WHERE household_id = ? ORDER BY id', householdId);
  return { id: h.id, name: h.name, inviteCode: h.invite_code, settings: getSettings(db, householdId), members };
}

const PatchHousehold = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  maxStoresPerTrip: z.number().int().min(1).max(4).optional(),
  minSplitSavings: z.number().min(0).max(500).optional(),
});

export function householdRoutes({ db, realtime, kroger, anthropic }: Deps): Router {
  const r = Router();

  r.get(
    '/me',
    handler((req): MeResponse => {
      const { userId, householdId } = authOf(req);
      const user = get<User>(db, 'SELECT id, email, name FROM users WHERE id = ?', userId)!;
      return { user, household: loadHousehold(db, householdId), features: { receipts: anthropic !== null, kroger: kroger !== null } };
    }),
  );

  r.patch(
    '/me',
    handler((req): User => {
      const { userId } = authOf(req);
      const b = body(req, z.object({ name: z.string().trim().min(1).max(60) }));
      run(db, 'UPDATE users SET name = ? WHERE id = ?', b.name, userId);
      realtime.emit(authOf(req).householdId, { type: 'household' });
      return get<User>(db, 'SELECT id, email, name FROM users WHERE id = ?', userId)!;
    }),
  );

  r.patch(
    '/household',
    handler((req): Household => {
      const { householdId } = authOf(req);
      const b = body(req, PatchHousehold);
      if (b.name !== undefined) run(db, 'UPDATE households SET name = ? WHERE id = ?', b.name, householdId);
      if (b.maxStoresPerTrip !== undefined) run(db, 'UPDATE households SET max_stores_per_trip = ? WHERE id = ?', b.maxStoresPerTrip, householdId);
      if (b.minSplitSavings !== undefined) run(db, 'UPDATE households SET min_split_savings = ? WHERE id = ?', b.minSplitSavings, householdId);
      realtime.emit(householdId, { type: 'household' }, { type: 'lists' });
      return loadHousehold(db, householdId);
    }),
  );

  r.post(
    '/household/invite/reset',
    handler((req): Household => {
      const { householdId } = authOf(req);
      run(db, 'UPDATE households SET invite_code = ? WHERE id = ?', newInviteCode(), householdId);
      realtime.emit(householdId, { type: 'household' });
      return loadHousehold(db, householdId);
    }),
  );

  /** Move the signed-in user into another household. Their old household is removed if empty. */
  r.post(
    '/household/join',
    handler((req): Household => {
      const { userId, householdId } = authOf(req);
      const b = body(req, z.object({ inviteCode: z.string().trim().min(4) }));
      const target = get<{ id: number }>(db, 'SELECT id FROM households WHERE invite_code = ?', normalizeInvite(b.inviteCode));
      if (!target) throw new HttpError(400, 'That invite code doesn’t match a household', 'BAD_INVITE');
      if (target.id === householdId) return loadHousehold(db, householdId);
      tx(db, () => {
        run(db, 'UPDATE users SET household_id = ? WHERE id = ?', target.id, userId);
        const left = get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM users WHERE household_id = ?', householdId)!;
        if (left.n === 0) run(db, 'DELETE FROM households WHERE id = ?', householdId);
      });
      realtime.emit(target.id, { type: 'household' });
      realtime.emit(householdId, { type: 'household' });
      return loadHousehold(db, target.id);
    }),
  );

  return r;
}

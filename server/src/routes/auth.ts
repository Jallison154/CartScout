import { Router } from 'express';
import { z } from 'zod';
import type { AuthResponse, User } from '@cartscout/shared';
import type { Deps } from '../app.js';
import { get, run, tx } from '../db/index.js';
import { hashPassword, issueTokens, newInviteCode, revokeRefreshToken, rotateRefreshToken, verifyPassword } from '../lib/auth.js';
import { body, handler, HttpError } from '../lib/http.js';
import { normalizeInvite } from './household.js';

const email = z.string().trim().toLowerCase().email('Enter a valid email');
const password = z.string().min(8, 'Use at least 8 characters').max(200);

const RegisterBody = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(60),
  email,
  password,
  inviteCode: z.string().trim().optional(),
  householdName: z.string().trim().max(60).optional(),
});
const LoginBody = z.object({ email, password: z.string().min(1, 'Enter your password') });
const RefreshBody = z.object({ refreshToken: z.string().min(10) });

type UserRow = { id: number; email: string; name: string; password_hash: string; household_id: number };
const toUser = (u: UserRow): User => ({ id: u.id, email: u.email, name: u.name });

export const DEFAULT_STORES: [string, string][] = [
  ['Walmart', '#0071CE'],
  ['Costco', '#E31837'],
  ['Kroger', '#2B5DAE'],
  ['Target', '#CC0000'],
];

export function authRoutes({ db, config }: Deps): Router {
  const r = Router();

  r.post(
    '/register',
    handler(async (req, res): Promise<AuthResponse> => {
      const b = body(req, RegisterBody);
      if (get(db, 'SELECT id FROM users WHERE email = ?', b.email)) {
        throw new HttpError(409, 'An account with this email already exists. Try signing in.', 'EMAIL_TAKEN');
      }
      const passwordHash = await hashPassword(b.password);

      const user = tx(db, () => {
        let householdId: number;
        if (b.inviteCode) {
          const h = get<{ id: number }>(db, 'SELECT id FROM households WHERE invite_code = ?', normalizeInvite(b.inviteCode));
          if (!h) throw new HttpError(400, 'That invite code doesn’t match a household. Check it with whoever sent it.', 'BAD_INVITE');
          householdId = h.id;
        } else {
          const name = b.householdName || `${b.name.split(' ')[0]}’s household`;
          householdId = run(db, 'INSERT INTO households (name, invite_code) VALUES (?, ?)', name, newInviteCode()).id;
          for (const [store, color] of DEFAULT_STORES) {
            run(db, 'INSERT INTO stores (household_id, name, color) VALUES (?, ?, ?)', householdId, store, color);
          }
          run(db, 'INSERT INTO lists (household_id, name) VALUES (?, ?)', householdId, 'Groceries');
        }
        const { id } = run(db, 'INSERT INTO users (household_id, email, name, password_hash) VALUES (?, ?, ?, ?)', householdId, b.email, b.name, passwordHash);
        return get<UserRow>(db, 'SELECT * FROM users WHERE id = ?', id)!;
      });

      res.status(201);
      return { user: toUser(user), tokens: issueTokens(db, config, user.id, user.household_id) };
    }),
  );

  r.post(
    '/login',
    handler(async (req): Promise<AuthResponse> => {
      const b = body(req, LoginBody);
      const user = get<UserRow>(db, 'SELECT * FROM users WHERE email = ?', b.email);
      if (!user || !(await verifyPassword(b.password, user.password_hash))) {
        throw new HttpError(401, 'Email or password is incorrect', 'BAD_CREDENTIALS');
      }
      return { user: toUser(user), tokens: issueTokens(db, config, user.id, user.household_id) };
    }),
  );

  r.post(
    '/refresh',
    handler((req): AuthResponse => {
      const b = body(req, RefreshBody);
      const { userId, tokens } = rotateRefreshToken(db, config, b.refreshToken);
      const user = get<UserRow>(db, 'SELECT * FROM users WHERE id = ?', userId)!;
      return { user: toUser(user), tokens };
    }),
  );

  r.post(
    '/logout',
    handler((req) => {
      const parsed = RefreshBody.safeParse(req.body);
      if (parsed.success) revokeRefreshToken(db, parsed.data.refreshToken);
      return undefined;
    }),
  );

  return r;
}

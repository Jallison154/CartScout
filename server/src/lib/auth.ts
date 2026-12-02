import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import type { AuthTokens } from '@cartscout/shared';
import type { Config } from '../config.js';
import { get, run, type Db } from '../db/index.js';
import { HttpError } from './http.js';

export type AuthContext = { userId: number; householdId: number };

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
  }
}

export const hashPassword = (pw: string) => bcrypt.hash(pw, 11);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export function issueTokens(db: Db, config: Config, userId: number, householdId: number): AuthTokens {
  const accessToken = jwt.sign({ hid: householdId }, config.jwtSecret, {
    subject: String(userId),
    expiresIn: config.accessTokenSeconds,
  });
  const refreshToken = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + config.refreshTokenDays * 86400_000).toISOString();
  run(db, 'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)', userId, sha256(refreshToken), expires);
  return { accessToken, refreshToken, expiresIn: config.accessTokenSeconds };
}

/** Rotates a refresh token: the old one is consumed, a new pair is issued. */
export function rotateRefreshToken(db: Db, config: Config, token: string): { userId: number; tokens: AuthTokens } {
  const row = get<{ id: number; user_id: number; expires_at: string; household_id: number }>(
    db,
    `SELECT rt.id, rt.user_id, rt.expires_at, u.household_id
       FROM refresh_tokens rt JOIN users u ON u.id = rt.user_id
      WHERE rt.token_hash = ?`,
    sha256(token),
  );
  if (!row) throw new HttpError(401, 'Your session has ended. Please sign in again.', 'INVALID_REFRESH');
  run(db, 'DELETE FROM refresh_tokens WHERE id = ?', row.id);
  if (new Date(row.expires_at).getTime() < Date.now()) {
    throw new HttpError(401, 'Your session has ended. Please sign in again.', 'INVALID_REFRESH');
  }
  return { userId: row.user_id, tokens: issueTokens(db, config, row.user_id, row.household_id) };
}

export function revokeRefreshToken(db: Db, token: string): void {
  run(db, 'DELETE FROM refresh_tokens WHERE token_hash = ?', sha256(token));
}

export function verifyAccessToken(db: Db, config: Config, token: string): AuthContext | null {
  try {
    const payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
    const userId = Number(payload.sub);
    // Look the household up fresh: membership can change (joining another household).
    const user = get<{ household_id: number }>(db, 'SELECT household_id FROM users WHERE id = ?', userId);
    if (!user) return null;
    return { userId, householdId: user.household_id };
  } catch {
    return null;
  }
}

export function requireAuth(db: Db, config: Config): RequestHandler {
  return (req, _res, next) => {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
    const auth = token ? verifyAccessToken(db, config, token) : null;
    if (!auth) {
      next(new HttpError(401, 'Please sign in', 'UNAUTHORIZED'));
      return;
    }
    req.auth = auth;
    next();
  };
}

export function authOf(req: { auth?: AuthContext }): AuthContext {
  if (!req.auth) throw new HttpError(401, 'Please sign in', 'UNAUTHORIZED');
  return req.auth;
}

/** Readable invite codes without ambiguous characters (no 0/O/1/I). */
export function newInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += alphabet[bytes[i]! % alphabet.length];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

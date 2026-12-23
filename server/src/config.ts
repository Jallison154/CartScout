import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The server package folder (holds package.json) — same answer from src/ and from dist/server/src/. */
function findServerRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    const pkg = path.join(dir, 'package.json');
    if (fs.existsSync(pkg) && fs.readFileSync(pkg, 'utf8').includes('"@cartscout/server"')) return dir;
    dir = path.dirname(dir);
  }
  throw new Error('Could not locate the CartScout server folder');
}

const serverRoot = findServerRoot();

function resolveFromServer(p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(serverRoot, p);
}

function loadOrCreateSecret(dataDir: string): string {
  const fromEnv = process.env.JWT_SECRET?.trim();
  if (fromEnv) {
    if (fromEnv.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
    return fromEnv;
  }
  const file = path.join(dataDir, '.jwt-secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = crypto.randomBytes(48).toString('base64url');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

function resolveWebDist(): string | null {
  const configured = process.env.WEB_DIST?.trim();
  const candidate = configured ? resolveFromServer(configured) : path.resolve(serverRoot, '../apps/app/dist');
  return fs.existsSync(path.join(candidate, 'index.html')) ? candidate : null;
}

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(overrides: { dataDir?: string; databasePath?: string } = {}) {
  const dataDir = resolveFromServer(overrides.dataDir ?? process.env.DATA_DIR ?? 'data');
  fs.mkdirSync(path.join(dataDir, 'receipts'), { recursive: true });

  return {
    port: Number(process.env.PORT ?? 4000),
    host: process.env.HOST ?? '0.0.0.0',
    dataDir,
    databasePath: overrides.databasePath ?? path.join(dataDir, 'cartscout.sqlite'),
    receiptsDir: path.join(dataDir, 'receipts'),
    jwtSecret: loadOrCreateSecret(dataDir),
    accessTokenSeconds: 60 * 60,
    refreshTokenDays: 90,
    anthropicApiKey: process.env.ANTHROPIC_API_KEY?.trim() || null,
    claudeModel: process.env.CLAUDE_MODEL?.trim() || 'claude-opus-5-5',
    krogerClientId: process.env.KROGER_CLIENT_ID?.trim() || null,
    krogerClientSecret: process.env.KROGER_CLIENT_SECRET?.trim() || null,
    webDist: resolveWebDist(),
  };
}

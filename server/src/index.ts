import http from 'node:http';
import Anthropic from '@anthropic-ai/sdk';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/index.js';
import { verifyAccessToken } from './lib/auth.js';
import { Realtime } from './lib/realtime.js';
import { KrogerClient } from './services/kroger.js';

const config = loadConfig();
const db = openDatabase(config.databasePath);
const realtime = new Realtime();
const kroger = config.krogerClientId && config.krogerClientSecret ? new KrogerClient(config.krogerClientId, config.krogerClientSecret) : null;
const anthropic = config.anthropicApiKey ? new Anthropic({ apiKey: config.anthropicApiKey }) : null;

const app = createApp({ db, config, realtime, kroger, anthropic });
const server = http.createServer(app);
realtime.attach(server, (token) => verifyAccessToken(db, config, token));

server.listen(config.port, config.host, () => {
  console.log(`CartScout server on http://${config.host}:${config.port}`);
  console.log(`  database:  ${config.databasePath}`);
  console.log(`  receipts:  ${anthropic ? `on (${config.claudeModel})` : 'off — set ANTHROPIC_API_KEY to enable'}`);
  console.log(`  kroger:    ${kroger ? 'on' : 'off — set KROGER_CLIENT_ID / KROGER_CLIENT_SECRET to enable'}`);
  console.log(`  web app:   ${config.webDist ?? 'not built (npm run build:web)'}`);
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    realtime.close();
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  });
}

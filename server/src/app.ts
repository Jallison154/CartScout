import fs from 'node:fs';
import path from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import cors from 'cors';
import express from 'express';
import type { Config } from './config.js';
import type { Db } from './db/index.js';
import { requireAuth } from './lib/auth.js';
import { errorHandler } from './lib/http.js';
import type { Realtime } from './lib/realtime.js';
import { authRoutes } from './routes/auth.js';
import { householdRoutes } from './routes/household.js';
import { listRoutes } from './routes/lists.js';
import { productRoutes } from './routes/products.js';
import { receiptRoutes } from './routes/receipts.js';
import { storeRoutes } from './routes/stores.js';
import type { KrogerClient } from './services/kroger.js';

export type Deps = {
  db: Db;
  config: Config;
  realtime: Realtime;
  kroger: KrogerClient | null;
  anthropic: Anthropic | null;
  fetchImpl?: typeof fetch;
};

export function createApp(deps: Deps): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', version: 2 });
  });

  const api = express.Router();
  api.use('/auth', authRoutes(deps));
  api.use(requireAuth(deps.db, deps.config));
  api.use(householdRoutes(deps));
  api.use(storeRoutes(deps));
  api.use(productRoutes(deps));
  api.use(listRoutes(deps));
  api.use(receiptRoutes(deps));
  app.use('/api', api);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { message: 'Unknown API route', code: 'NOT_FOUND' } });
  });

  // The web build of the app, served from the same origin so it needs no configuration.
  const web = deps.config.webDist;
  if (web) {
    app.use(express.static(web, { index: false, maxAge: '1h' }));
    const indexHtml = path.join(web, 'index.html');
    app.get(/^(?!\/(api|ws|health)).*/, (req, res, next) => {
      // Expo's static export writes one HTML file per route; fall back to the SPA shell.
      const candidate = path.join(web, `${req.path.replace(/\/$/, '') || '/index'}.html`);
      if (candidate.startsWith(web) && fs.existsSync(candidate)) res.sendFile(candidate);
      else if (fs.existsSync(indexHtml)) res.sendFile(indexHtml);
      else next();
    });
  }

  app.use(errorHandler);
  return app;
}

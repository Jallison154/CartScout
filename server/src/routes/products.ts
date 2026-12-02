import { Router } from 'express';
import { z } from 'zod';
import type { PricePoint, ProductWithPrices } from '@cartscout/shared';
import type { Deps } from '../app.js';
import { all, get, run } from '../db/index.js';
import { authOf } from '../lib/auth.js';
import { body, handler, HttpError, intParam } from '../lib/http.js';
import { CATEGORY_LIST, normalizeName, tidyName } from '../lib/text.js';
import {
  findOrCreateProduct,
  getProductRow,
  recordPrice,
  suggest,
  withPrices,
  type ProductRow,
} from '../services/catalog.js';
import type { KrogerClient, KrogerProduct } from '../services/kroger.js';
import { lookupBarcode } from '../services/openFoodFacts.js';

const PatchProduct = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  category: z.enum(CATEGORY_LIST).optional(),
  size: z.string().trim().max(60).nullable().optional(),
});

const PriceBody = z.object({
  storeId: z.number().int().positive(),
  price: z.number().min(0).max(100000),
});

function krogerStore(db: Deps['db'], householdId: number, storeId?: number) {
  const row = storeId
    ? get<{ id: number; kroger_location_id: string | null }>(db, 'SELECT id, kroger_location_id FROM stores WHERE id = ? AND household_id = ?', storeId, householdId)
    : get<{ id: number; kroger_location_id: string | null }>(db, 'SELECT id, kroger_location_id FROM stores WHERE household_id = ? AND kroger_location_id IS NOT NULL ORDER BY id LIMIT 1', householdId);
  if (!row?.kroger_location_id) throw new HttpError(400, 'Link a store to a Kroger location first (Household → Stores)', 'NO_KROGER_STORE');
  return { storeId: row.id, locationId: row.kroger_location_id };
}

/**
 * Pulls live Kroger prices for the given products into every Kroger-linked store.
 * Products without a Kroger match are matched by searching their name (first priced hit).
 */
export async function refreshKrogerPrices(deps: Deps, householdId: number, productIds: number[]) {
  const kroger = deps.kroger as KrogerClient;
  const stores = all<{ id: number; kroger_location_id: string }>(
    deps.db,
    'SELECT id, kroger_location_id FROM stores WHERE household_id = ? AND kroger_location_id IS NOT NULL',
    householdId,
  );
  if (stores.length === 0) throw new HttpError(400, 'Link a store to a Kroger location first (Household → Stores)', 'NO_KROGER_STORE');
  const products = productIds.length
    ? all<ProductRow>(deps.db, 'SELECT * FROM products WHERE household_id = ? AND id IN (SELECT value FROM json_each(?))', householdId, JSON.stringify(productIds))
    : [];

  let updated = 0;
  const notFound: string[] = [];
  const queue = [...products];
  // A handful of requests at a time keeps us well inside Kroger's rate limits.
  async function worker() {
    for (let p = queue.shift(); p; p = queue.shift()) {
      let found = false;
      for (const store of stores) {
        let match: KrogerProduct | null = null;
        if (p.kroger_product_id) match = await kroger.product(p.kroger_product_id, store.kroger_location_id);
        if (!match) {
          const results = await kroger.searchProducts(p.name, store.kroger_location_id, 5);
          match = results.find((r) => r.price !== null) ?? null;
          if (match) {
            run(deps.db, 'UPDATE products SET kroger_product_id = ?, kroger_description = ? WHERE id = ?', match.productId, match.description, p.id);
            p.kroger_product_id = match.productId;
          }
        }
        if (match?.price != null) {
          recordPrice(deps.db, { householdId, productId: p.id, storeId: store.id, price: match.price, regularPrice: match.regularPrice, source: 'kroger' });
          updated++;
          found = true;
        }
      }
      if (!found) notFound.push(p.name);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { updated, notFound };
}

export function productRoutes(deps: Deps): Router {
  const { db, realtime, kroger } = deps;
  const r = Router();

  r.get(
    '/products/suggest',
    handler((req) => suggest(db, authOf(req).householdId, String(req.query.q ?? ''), Math.min(Number(req.query.limit) || 8, 20))),
  );

  r.get(
    '/products',
    handler((req): ProductWithPrices[] => {
      const { householdId } = authOf(req);
      const q = normalizeName(String(req.query.q ?? ''));
      const rows = q
        ? all<ProductRow>(db, 'SELECT * FROM products WHERE household_id = ? AND (norm LIKE ? OR norm LIKE ?) ORDER BY name COLLATE NOCASE LIMIT 300', householdId, `${q}%`, `% ${q}%`)
        : all<ProductRow>(db, 'SELECT * FROM products WHERE household_id = ? ORDER BY name COLLATE NOCASE LIMIT 500', householdId);
      return withPrices(db, householdId, rows);
    }),
  );

  r.get(
    '/products/barcode/:code',
    handler(async (req) => {
      const { householdId } = authOf(req);
      const code = String(req.params.code).replace(/\D/g, '');
      if (code.length < 6) throw new HttpError(400, 'That barcode looks incomplete', 'VALIDATION_ERROR');
      const existing = get<ProductRow>(db, 'SELECT * FROM products WHERE household_id = ? AND barcode = ?', householdId, code);
      if (existing) return { product: withPrices(db, householdId, [existing])[0]!, created: false };
      const info = await lookupBarcode(code, deps.fetchImpl);
      if (!info) throw new HttpError(404, 'We couldn’t find that barcode. Type the item name instead.', 'BARCODE_UNKNOWN');
      const row = findOrCreateProduct(db, householdId, info.name, { barcode: code, size: info.size, imageUrl: info.imageUrl, category: info.category ?? undefined });
      realtime.emit(householdId, { type: 'prices' });
      return { product: withPrices(db, householdId, [row])[0]!, created: true };
    }),
  );

  r.get(
    '/products/:id',
    handler((req) => {
      const { householdId } = authOf(req);
      const row = getProductRow(db, householdId, intParam(req, 'id'));
      const history = all<{ id: number; store_id: number; price: number; regular_price: number | null; source: PricePoint['source']; observed_at: string }>(
        db,
        'SELECT id, store_id, price, regular_price, source, observed_at FROM prices WHERE product_id = ? ORDER BY observed_at DESC, id DESC LIMIT 40',
        row.id,
      ).map((p): PricePoint => ({ id: p.id, storeId: p.store_id, price: p.price, regularPrice: p.regular_price, source: p.source, observedAt: p.observed_at }));
      return { ...withPrices(db, householdId, [row])[0]!, history };
    }),
  );

  r.patch(
    '/products/:id',
    handler((req) => {
      const { householdId } = authOf(req);
      const row = getProductRow(db, householdId, intParam(req, 'id'));
      const b = body(req, PatchProduct);
      if (b.name !== undefined) {
        const name = tidyName(b.name);
        const norm = normalizeName(name);
        const clash = get<{ id: number }>(db, 'SELECT id FROM products WHERE household_id = ? AND norm = ? AND id != ?', householdId, norm, row.id);
        if (clash) throw new HttpError(409, `“${name}” already exists`, 'DUPLICATE_PRODUCT');
        run(db, 'UPDATE products SET name = ?, norm = ? WHERE id = ?', name, norm, row.id);
      }
      if (b.category !== undefined) run(db, 'UPDATE products SET category = ? WHERE id = ?', b.category, row.id);
      if (b.size !== undefined) run(db, 'UPDATE products SET size = ? WHERE id = ?', b.size, row.id);
      realtime.emit(householdId, { type: 'prices' }, { type: 'lists' });
      return withPrices(db, householdId, [getProductRow(db, householdId, row.id)])[0]!;
    }),
  );

  r.delete(
    '/products/:id',
    handler((req) => {
      const { householdId } = authOf(req);
      const { changes } = run(db, 'DELETE FROM products WHERE id = ? AND household_id = ?', intParam(req, 'id'), householdId);
      if (!changes) throw new HttpError(404, 'Product not found', 'NOT_FOUND');
      realtime.emit(householdId, { type: 'prices' }, { type: 'lists' });
      return undefined;
    }),
  );

  r.post(
    '/products/:id/prices',
    handler((req, res) => {
      const { householdId, userId } = authOf(req);
      const productId = intParam(req, 'id');
      const b = body(req, PriceBody);
      recordPrice(db, { householdId, productId, storeId: b.storeId, price: b.price, source: 'manual', userId });
      realtime.emit(householdId, { type: 'prices' }, { type: 'lists' });
      res.status(201);
      return withPrices(db, householdId, [getProductRow(db, householdId, productId)])[0]!;
    }),
  );

  r.delete(
    '/prices/:id',
    handler((req) => {
      const { householdId } = authOf(req);
      const { changes } = run(db, 'DELETE FROM prices WHERE id = ? AND household_id = ?', intParam(req, 'id'), householdId);
      if (!changes) throw new HttpError(404, 'Price not found', 'NOT_FOUND');
      realtime.emit(householdId, { type: 'prices' }, { type: 'lists' });
      return undefined;
    }),
  );

  // ----- Kroger -----

  const requireKroger = () => {
    if (!kroger) throw new HttpError(400, 'Kroger prices aren’t set up on this server', 'KROGER_DISABLED');
    return kroger;
  };

  r.get(
    '/kroger/search',
    handler(async (req) => {
      const k = requireKroger();
      const { householdId } = authOf(req);
      const q = String(req.query.q ?? '').trim();
      if (!q) throw new HttpError(400, 'Enter something to search for', 'VALIDATION_ERROR');
      const { locationId } = krogerStore(db, householdId, req.query.storeId ? Number(req.query.storeId) : undefined);
      return k.searchProducts(q, locationId, 12);
    }),
  );

  /** Link a product to a specific Kroger product (fixing a bad automatic match) and price it. */
  r.post(
    '/products/:id/kroger',
    handler(async (req) => {
      requireKroger();
      const { householdId } = authOf(req);
      const productId = intParam(req, 'id');
      getProductRow(db, householdId, productId);
      const b = body(req, z.object({ krogerProductId: z.string().min(1).max(40), description: z.string().max(200).optional() }));
      run(db, 'UPDATE products SET kroger_product_id = ?, kroger_description = ? WHERE id = ?', b.krogerProductId, b.description ?? null, productId);
      const result = await refreshKrogerPrices(deps, householdId, [productId]);
      realtime.emit(householdId, { type: 'prices' }, { type: 'lists' });
      return { ...result, product: withPrices(db, householdId, [getProductRow(db, householdId, productId)])[0]! };
    }),
  );

  r.post(
    '/kroger/refresh',
    handler(async (req) => {
      requireKroger();
      const { householdId } = authOf(req);
      const b = body(req, z.object({ listId: z.number().int().positive().optional(), productIds: z.array(z.number().int()).max(200).optional() }));
      let ids = b.productIds ?? [];
      if (b.listId) {
        ids = all<{ product_id: number }>(
          db,
          'SELECT li.product_id FROM list_items li JOIN lists l ON l.id = li.list_id WHERE l.id = ? AND l.household_id = ? AND li.checked = 0',
          b.listId,
          householdId,
        ).map((x) => x.product_id);
      }
      const result = await refreshKrogerPrices(deps, householdId, ids);
      realtime.emit(householdId, { type: 'prices' }, { type: 'lists' });
      return result;
    }),
  );

  return r;
}

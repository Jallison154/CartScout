import type { Category, PricePoint, PriceSource, Product, ProductSuggestion, ProductWithPrices } from '@cartscout/shared';
import { all, get, run, type Db } from '../db/index.js';
import { HttpError, roundMoney } from '../lib/http.js';
import { categorize, commonSuggestions, isCategory, normalizeName, tidyName } from '../lib/text.js';

export type ProductRow = {
  id: number;
  household_id: number;
  name: string;
  norm: string;
  category: string;
  size: string | null;
  barcode: string | null;
  image_url: string | null;
  kroger_product_id: string | null;
  kroger_description: string | null;
  use_count: number;
};

type PriceRow = {
  id: number;
  product_id: number;
  store_id: number;
  price: number;
  regular_price: number | null;
  source: PriceSource;
  observed_at: string;
};

export function toProduct(r: ProductRow): Product {
  return {
    id: r.id,
    name: r.name,
    category: isCategory(r.category) ? r.category : 'Other',
    size: r.size,
    barcode: r.barcode,
    imageUrl: r.image_url,
    krogerProductId: r.kroger_product_id,
    krogerDescription: r.kroger_description,
  };
}

const toPricePoint = (r: PriceRow): PricePoint => ({
  id: r.id,
  storeId: r.store_id,
  price: r.price,
  regularPrice: r.regular_price,
  source: r.source,
  observedAt: r.observed_at,
});

export function getProductRow(db: Db, householdId: number, productId: number): ProductRow {
  const row = get<ProductRow>(db, 'SELECT * FROM products WHERE id = ? AND household_id = ?', productId, householdId);
  if (!row) throw new HttpError(404, 'Product not found', 'NOT_FOUND');
  return row;
}

/** Finds a product by name (normalised) or creates it, categorising automatically. */
export function findOrCreateProduct(
  db: Db,
  householdId: number,
  name: string,
  extra: { category?: Category; size?: string | null; barcode?: string | null; imageUrl?: string | null } = {},
): ProductRow {
  const clean = tidyName(name).slice(0, 120);
  const norm = normalizeName(clean);
  if (!norm) throw new HttpError(400, 'Item name is empty', 'VALIDATION_ERROR');
  const existing = get<ProductRow>(db, 'SELECT * FROM products WHERE household_id = ? AND norm = ?', householdId, norm);
  if (existing) {
    if (extra.barcode && !existing.barcode) {
      run(db, 'UPDATE products SET barcode = ? WHERE id = ?', extra.barcode, existing.id);
      existing.barcode = extra.barcode;
    }
    return existing;
  }
  const { id } = run(
    db,
    'INSERT INTO products (household_id, name, norm, category, size, barcode, image_url) VALUES (?, ?, ?, ?, ?, ?, ?)',
    householdId,
    clean,
    norm,
    extra.category ?? categorize(clean),
    extra.size ?? null,
    extra.barcode ?? null,
    extra.imageUrl ?? null,
  );
  return getProductRow(db, householdId, id);
}

export function markUsed(db: Db, productId: number): void {
  run(db, "UPDATE products SET use_count = use_count + 1, last_used_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?", productId);
}

/** Latest price per (product, store) for the given products. */
export function latestPrices(db: Db, householdId: number, productIds: number[]): Map<number, PricePoint[]> {
  const out = new Map<number, PricePoint[]>();
  if (productIds.length === 0) return out;
  const rows = all<PriceRow>(
    db,
    `SELECT id, product_id, store_id, price, regular_price, source, observed_at FROM (
       SELECT p.*, ROW_NUMBER() OVER (PARTITION BY p.product_id, p.store_id ORDER BY p.observed_at DESC, p.id DESC) AS rn
         FROM prices p
         JOIN stores s ON s.id = p.store_id
        WHERE p.household_id = ? AND p.product_id IN (SELECT value FROM json_each(?))
     ) WHERE rn = 1`,
    householdId,
    JSON.stringify([...new Set(productIds)]),
  );
  for (const r of rows) {
    const list = out.get(r.product_id) ?? [];
    list.push(toPricePoint(r));
    out.set(r.product_id, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.price - b.price);
  return out;
}

export function withPrices(db: Db, householdId: number, rows: ProductRow[]): ProductWithPrices[] {
  const prices = latestPrices(db, householdId, rows.map((r) => r.id));
  return rows.map((r) => ({ ...toProduct(r), prices: prices.get(r.id) ?? [] }));
}

export function recordPrice(
  db: Db,
  args: {
    householdId: number;
    productId: number;
    storeId: number;
    price: number;
    regularPrice?: number | null;
    source: PriceSource;
    userId?: number | null;
    receiptId?: number | null;
    observedAt?: string | null;
  },
): number {
  if (!(args.price >= 0) || args.price > 100000) throw new HttpError(400, 'Price looks wrong', 'VALIDATION_ERROR');
  const store = get(db, 'SELECT id FROM stores WHERE id = ? AND household_id = ?', args.storeId, args.householdId);
  if (!store) throw new HttpError(400, 'Unknown store', 'UNKNOWN_STORE');
  getProductRow(db, args.householdId, args.productId);
  const observed = args.observedAt ? new Date(args.observedAt) : new Date();
  const { id } = run(
    db,
    'INSERT INTO prices (household_id, product_id, store_id, price, regular_price, source, user_id, receipt_id, observed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    args.householdId,
    args.productId,
    args.storeId,
    roundMoney(args.price),
    args.regularPrice != null ? roundMoney(args.regularPrice) : null,
    args.source,
    args.userId ?? null,
    args.receiptId ?? null,
    (Number.isNaN(observed.getTime()) ? new Date() : observed).toISOString().replace(/\.\d{3}Z$/, 'Z'),
  );
  return id;
}

/**
 * Autocomplete for the add bar: the household's own products first (prefix matches, then most
 * used), topped up with common grocery items it hasn't used yet.
 */
export function suggest(db: Db, householdId: number, query: string, limit = 8): ProductSuggestion[] {
  const q = normalizeName(query);
  if (!q) {
    return all<ProductRow>(db, 'SELECT * FROM products WHERE household_id = ? ORDER BY use_count DESC, last_used_at DESC LIMIT ?', householdId, limit).map(
      (r) => ({ id: r.id, name: r.name, category: toProduct(r).category }),
    );
  }
  const like = q.replace(/[%_]/g, '');
  const rows = all<ProductRow>(
    db,
    `SELECT * FROM products
      WHERE household_id = ? AND (norm LIKE ? OR norm LIKE ?)
      ORDER BY (norm LIKE ?) DESC, use_count DESC, length(norm) ASC
      LIMIT ?`,
    householdId,
    `${like}%`,
    `% ${like}%`,
    `${like}%`,
    limit,
  );
  const out: ProductSuggestion[] = rows.map((r) => ({ id: r.id, name: r.name, category: toProduct(r).category }));
  if (out.length < limit) {
    const have = new Set(rows.map((r) => r.norm));
    for (const c of commonSuggestions(query, limit * 2)) {
      if (out.length >= limit) break;
      const norm = normalizeName(c.name);
      if (have.has(norm)) continue;
      have.add(norm);
      out.push({ id: null, name: c.name, category: c.category });
    }
  }
  return out;
}

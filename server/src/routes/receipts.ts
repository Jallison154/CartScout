import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { Receipt, ReceiptLine } from '@cartscout/shared';
import type { Deps } from '../app.js';
import { all, get, run, tx } from '../db/index.js';
import { authOf } from '../lib/auth.js';
import { body, handler, HttpError, intParam, roundMoney } from '../lib/http.js';
import { categorize, isCategory, normalizeName } from '../lib/text.js';
import { findOrCreateProduct, getProductRow, markUsed, recordPrice } from '../services/catalog.js';
import { parseReceiptImage } from '../services/receiptParser.js';
import { createStore } from './stores.js';

type ReceiptRow = {
  id: number;
  household_id: number;
  status: Receipt['status'];
  error: string | null;
  store_id: number | null;
  detected_store_name: string | null;
  purchased_at: string | null;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  image_path: string | null;
  created_at: string;
};
type LineRow = {
  id: number;
  raw_text: string;
  name: string;
  category: string;
  quantity: number;
  unit_price: number | null;
  line_total: number;
  product_id: number | null;
  include: number;
};

const MEDIA: Record<string, 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'> = {
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/png': 'image/png',
  'image/webp': 'image/webp',
  'image/gif': 'image/gif',
};

const SaveBody = z.object({
  storeId: z.number().int().positive().optional(),
  newStoreName: z.string().trim().min(1).max(60).optional(),
  purchasedAt: z.string().max(40).nullable().optional(),
  lines: z.array(
    z.object({
      id: z.number().int(),
      name: z.string().trim().min(1).max(120),
      include: z.boolean(),
      productId: z.number().int().positive().nullable(),
      unitPrice: z.number().min(0).max(100000).nullable(),
    }),
  ),
  checkOffListId: z.number().int().positive().nullable().optional(),
});

export function receiptRoutes(deps: Deps): Router {
  const { db, config, realtime, anthropic } = deps;
  const r = Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } });

  function load(householdId: number, id: number): Receipt {
    const row = get<ReceiptRow>(db, 'SELECT * FROM receipts WHERE id = ? AND household_id = ?', id, householdId);
    if (!row) throw new HttpError(404, 'Receipt not found', 'NOT_FOUND');
    const lines = all<LineRow>(db, 'SELECT * FROM receipt_lines WHERE receipt_id = ? ORDER BY position', id).map(
      (l): ReceiptLine => ({
        id: l.id,
        rawText: l.raw_text,
        name: l.name,
        category: isCategory(l.category) ? l.category : 'Other',
        quantity: l.quantity,
        unitPrice: l.unit_price,
        lineTotal: l.line_total,
        productId: l.product_id,
        include: l.include === 1,
      }),
    );
    return {
      id: row.id,
      status: row.status,
      error: row.error,
      storeId: row.store_id,
      detectedStoreName: row.detected_store_name,
      purchasedAt: row.purchased_at,
      subtotal: row.subtotal,
      tax: row.tax,
      total: row.total,
      lines,
      createdAt: row.created_at,
    };
  }

  /** Runs Claude on the stored photo and fills in the receipt. Never throws. */
  async function process(householdId: number, receiptId: number, imagePath: string, mediaType: (typeof MEDIA)[string]) {
    const known = all<{ name: string }>(db, 'SELECT name FROM products WHERE household_id = ? ORDER BY use_count DESC LIMIT 400', householdId).map((p) => p.name);
    const result = await parseReceiptImage({ client: anthropic!, model: config.claudeModel, image: fs.readFileSync(imagePath), mediaType, knownProducts: known });
    if (!get(db, 'SELECT id FROM receipts WHERE id = ?', receiptId)) return; // deleted meanwhile

    if (!result.ok) {
      run(db, "UPDATE receipts SET status = 'failed', error = ? WHERE id = ?", result.error, receiptId);
      realtime.emit(householdId, { type: 'receipt', receiptId });
      return;
    }
    const data = result.data;
    tx(db, () => {
      // Guess the store from the household's stores ("KING SOOPERS #12" → "King Soopers").
      const stores = all<{ id: number; name: string }>(db, 'SELECT id, name FROM stores WHERE household_id = ?', householdId);
      const detected = normalizeName(data.store_name ?? '');
      const store = detected
        ? stores.find((s) => {
            const n = normalizeName(s.name);
            return detected.includes(n) || n.includes(detected);
          })
        : undefined;
      const date = data.purchase_date && /^\d{4}-\d{2}-\d{2}$/.test(data.purchase_date) ? data.purchase_date : null;
      run(
        db,
        "UPDATE receipts SET status = 'ready', error = NULL, store_id = ?, detected_store_name = ?, purchased_at = ?, subtotal = ?, tax = ?, total = ? WHERE id = ?",
        store?.id ?? null,
        data.store_name,
        date,
        data.subtotal,
        data.tax,
        data.total,
        receiptId,
      );
      run(db, 'DELETE FROM receipt_lines WHERE receipt_id = ?', receiptId);

      data.items.forEach((item, position) => {
        // Learned aliases win, then Claude's match against the household catalog, then exact name.
        const alias = get<{ product_id: number }>(db, 'SELECT product_id FROM product_aliases WHERE household_id = ? AND alias_norm = ?', householdId, normalizeName(item.raw_text));
        const byName = (n: string | null) =>
          n ? get<{ id: number }>(db, 'SELECT id FROM products WHERE household_id = ? AND norm = ?', householdId, normalizeName(n)) : undefined;
        const productId = alias?.product_id ?? byName(item.matched_product)?.id ?? byName(item.name)?.id ?? null;
        const quantity = item.quantity > 0 ? item.quantity : 1;
        const unitPrice = item.unit_price ?? (item.line_total > 0 ? roundMoney(item.line_total / quantity) : null);
        run(
          db,
          'INSERT INTO receipt_lines (receipt_id, position, raw_text, name, category, quantity, unit_price, line_total, product_id, include) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          receiptId,
          position,
          item.raw_text,
          item.matched_product ?? item.name,
          item.category,
          quantity,
          unitPrice,
          item.line_total,
          productId,
          item.line_total > 0 ? 1 : 0,
        );
      });
    });
    realtime.emit(householdId, { type: 'receipt', receiptId });
  }

  r.post(
    '/receipts',
    upload.single('photo'),
    handler((req, res) => {
      const { householdId, userId } = authOf(req);
      if (!anthropic) throw new HttpError(400, 'Receipt reading isn’t set up on this server (add ANTHROPIC_API_KEY)', 'RECEIPTS_DISABLED');
      const file = req.file;
      if (!file) throw new HttpError(400, 'Attach a receipt photo', 'VALIDATION_ERROR');
      const mediaType = MEDIA[file.mimetype];
      if (!mediaType) throw new HttpError(400, 'Use a JPEG or PNG photo', 'UNSUPPORTED_IMAGE');

      const { id } = run(db, "INSERT INTO receipts (household_id, user_id, status) VALUES (?, ?, 'processing')", householdId, userId);
      const ext = mediaType.split('/')[1];
      const imagePath = path.join(config.receiptsDir, `${id}.${ext}`);
      fs.writeFileSync(imagePath, file.buffer);
      run(db, 'UPDATE receipts SET image_path = ? WHERE id = ?', imagePath, id);
      void process(householdId, id, imagePath, mediaType);
      res.status(202);
      return load(householdId, id);
    }),
  );

  r.get(
    '/receipts',
    handler((req) => {
      const { householdId } = authOf(req);
      const rows = all<{ id: number }>(db, 'SELECT id FROM receipts WHERE household_id = ? ORDER BY created_at DESC, id DESC LIMIT 20', householdId);
      return rows.map((row) => load(householdId, row.id));
    }),
  );

  r.get('/receipts/:id', handler((req) => load(authOf(req).householdId, intParam(req, 'id'))));

  r.post(
    '/receipts/:id/retry',
    handler((req) => {
      const { householdId } = authOf(req);
      const id = intParam(req, 'id');
      if (!anthropic) throw new HttpError(400, 'Receipt reading isn’t set up on this server', 'RECEIPTS_DISABLED');
      const row = get<ReceiptRow>(db, 'SELECT * FROM receipts WHERE id = ? AND household_id = ?', id, householdId);
      if (!row) throw new HttpError(404, 'Receipt not found', 'NOT_FOUND');
      if (!row.image_path || !fs.existsSync(row.image_path)) throw new HttpError(400, 'The photo for this receipt is gone — scan it again', 'NO_IMAGE');
      run(db, "UPDATE receipts SET status = 'processing', error = NULL WHERE id = ?", id);
      const ext = path.extname(row.image_path).slice(1);
      void process(householdId, id, row.image_path, MEDIA[`image/${ext}`] ?? 'image/jpeg');
      return load(householdId, id);
    }),
  );

  /**
   * Confirms a reviewed receipt: records each included line as a price at the store,
   * learns the receipt abbreviation → product mapping, and optionally checks items off a list.
   */
  r.post(
    '/receipts/:id/save',
    handler((req) => {
      const { householdId, userId } = authOf(req);
      const id = intParam(req, 'id');
      const receipt = load(householdId, id);
      if (receipt.status === 'processing') throw new HttpError(409, 'Still reading this receipt', 'NOT_READY');
      const b = body(req, SaveBody);
      if (!b.storeId && !b.newStoreName) throw new HttpError(400, 'Choose which store this receipt is from', 'VALIDATION_ERROR');

      const result = tx(db, () => {
        const storeId = b.storeId ?? createStore(db, householdId, b.newStoreName!).id;
        if (!get(db, 'SELECT id FROM stores WHERE id = ? AND household_id = ?', storeId, householdId)) throw new HttpError(400, 'Unknown store', 'UNKNOWN_STORE');
        const observedAt = b.purchasedAt ? `${b.purchasedAt.slice(0, 10)}T12:00:00Z` : receipt.purchasedAt ? `${receipt.purchasedAt}T12:00:00Z` : null;
        const linesById = new Map(receipt.lines.map((l) => [l.id, l]));
        const savedProductIds: number[] = [];
        let saved = 0;

        for (const edit of b.lines) {
          const line = linesById.get(edit.id);
          if (!line) continue;
          run(db, 'UPDATE receipt_lines SET name = ?, include = ?, product_id = ?, unit_price = ? WHERE id = ?', edit.name, edit.include ? 1 : 0, edit.productId, edit.unitPrice, edit.id);
          if (!edit.include || edit.unitPrice == null) continue;
          const productId = edit.productId
            ? getProductRow(db, householdId, edit.productId).id
            : findOrCreateProduct(db, householdId, edit.name, { category: line.category !== 'Other' ? line.category : categorize(edit.name) }).id;
          run(db, 'INSERT OR REPLACE INTO product_aliases (household_id, alias_norm, product_id) VALUES (?, ?, ?)', householdId, normalizeName(line.rawText), productId);
          recordPrice(db, { householdId, productId, storeId, price: edit.unitPrice, source: 'receipt', userId, receiptId: id, observedAt });
          markUsed(db, productId);
          savedProductIds.push(productId);
          saved++;
        }

        let checkedOff = 0;
        if (b.checkOffListId && savedProductIds.length) {
          const list = get(db, 'SELECT id FROM lists WHERE id = ? AND household_id = ?', b.checkOffListId, householdId);
          if (list) {
            checkedOff = run(
              db,
              'UPDATE list_items SET checked = 1 WHERE list_id = ? AND checked = 0 AND product_id IN (SELECT value FROM json_each(?))',
              b.checkOffListId,
              JSON.stringify(savedProductIds),
            ).changes;
            run(db, "UPDATE lists SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?", b.checkOffListId);
          }
        }
        run(db, "UPDATE receipts SET status = 'saved', store_id = ?, purchased_at = COALESCE(?, purchased_at) WHERE id = ?", storeId, b.purchasedAt?.slice(0, 10) ?? null, id);
        return { saved, checkedOff, storeId };
      });

      realtime.emit(householdId, { type: 'prices' }, { type: 'lists' }, { type: 'stores' }, { type: 'receipt', receiptId: id });
      if (b.checkOffListId) realtime.emit(householdId, { type: 'list', listId: b.checkOffListId });
      return { ...result, receipt: load(householdId, id) };
    }),
  );

  r.delete(
    '/receipts/:id',
    handler((req) => {
      const { householdId } = authOf(req);
      const id = intParam(req, 'id');
      const row = get<ReceiptRow>(db, 'SELECT * FROM receipts WHERE id = ? AND household_id = ?', id, householdId);
      if (!row) throw new HttpError(404, 'Receipt not found', 'NOT_FOUND');
      run(db, 'DELETE FROM receipts WHERE id = ?', id);
      if (row.image_path) fs.rmSync(row.image_path, { force: true });
      return undefined;
    }),
  );

  return r;
}

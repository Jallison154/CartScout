import { Router } from 'express';
import { z } from 'zod';
import type { ListDetail } from '@cartscout/shared';
import type { Deps } from '../app.js';
import { get, run, tx } from '../db/index.js';
import { authOf } from '../lib/auth.js';
import { body, handler, HttpError, intParam } from '../lib/http.js';
import { parseQuickAdd } from '../lib/text.js';
import { findOrCreateProduct, getProductRow, markUsed } from '../services/catalog.js';
import { compareForList, getListDetail, getListRow, listSummaries } from '../services/lists.js';

const AddItem = z
  .object({
    /** Free text from the add bar, e.g. "2 lb chicken breast". */
    text: z.string().trim().min(1).max(160).optional(),
    productId: z.number().int().positive().optional(),
    quantity: z.number().positive().max(10000).optional(),
    unit: z.string().trim().max(20).nullable().optional(),
  })
  .refine((b) => b.text || b.productId, 'Type an item to add');

const PatchItem = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  quantity: z.number().positive().max(10000).optional(),
  unit: z.string().trim().max(20).nullable().optional(),
  note: z.string().trim().max(200).nullable().optional(),
  checked: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
});

export function listRoutes({ db, realtime }: Deps): Router {
  const r = Router();

  const touch = (listId: number) => run(db, "UPDATE lists SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?", listId);
  const changed = (householdId: number, listId: number) => {
    touch(listId);
    realtime.emit(householdId, { type: 'list', listId }, { type: 'lists' });
  };

  r.get('/lists', handler((req) => listSummaries(db, authOf(req).householdId)));

  r.post(
    '/lists',
    handler((req, res) => {
      const { householdId, userId } = authOf(req);
      const b = body(req, z.object({ name: z.string().trim().min(1, 'Give the list a name').max(60) }));
      const { id } = run(db, 'INSERT INTO lists (household_id, name, created_by) VALUES (?, ?, ?)', householdId, b.name, userId);
      realtime.emit(householdId, { type: 'lists' });
      res.status(201);
      return getListDetail(db, householdId, id);
    }),
  );

  r.get('/lists/:id', handler((req): ListDetail => getListDetail(db, authOf(req).householdId, intParam(req, 'id'))));

  r.patch(
    '/lists/:id',
    handler((req) => {
      const { householdId } = authOf(req);
      const id = intParam(req, 'id');
      getListRow(db, householdId, id);
      const b = body(req, z.object({ name: z.string().trim().min(1).max(60) }));
      run(db, 'UPDATE lists SET name = ? WHERE id = ?', b.name, id);
      changed(householdId, id);
      return getListDetail(db, householdId, id);
    }),
  );

  r.delete(
    '/lists/:id',
    handler((req) => {
      const { householdId } = authOf(req);
      const { changes } = run(db, 'DELETE FROM lists WHERE id = ? AND household_id = ?', intParam(req, 'id'), householdId);
      if (!changes) throw new HttpError(404, 'List not found', 'NOT_FOUND');
      realtime.emit(householdId, { type: 'lists' });
      return undefined;
    }),
  );

  r.get(
    '/lists/:id/compare',
    handler((req) => compareForList(db, authOf(req).householdId, intParam(req, 'id'), { includeChecked: req.query.all === '1' })),
  );

  /**
   * Adds an item. If the product is already on the list it's merged (quantity bumped,
   * un-checked) instead of duplicated.
   */
  r.post(
    '/lists/:id/items',
    handler((req, res) => {
      const { householdId, userId } = authOf(req);
      const listId = intParam(req, 'id');
      getListRow(db, householdId, listId);
      const b = body(req, AddItem);

      const result = tx(db, () => {
        let quantity = b.quantity ?? 1;
        let unit = b.unit ?? null;
        let productId: number;
        if (b.productId) {
          productId = getProductRow(db, householdId, b.productId).id;
        } else {
          const parsed = parseQuickAdd(b.text!);
          quantity = b.quantity ?? parsed.quantity;
          unit = b.unit !== undefined ? b.unit : parsed.unit;
          productId = findOrCreateProduct(db, householdId, parsed.name).id;
        }
        markUsed(db, productId);

        const existing = get<{ id: number; quantity: number; checked: number; unit: string | null }>(
          db,
          'SELECT id, quantity, checked, unit FROM list_items WHERE list_id = ? AND product_id = ? ORDER BY checked ASC LIMIT 1',
          listId,
          productId,
        );
        if (existing) {
          const newQty = existing.checked ? quantity : existing.quantity + quantity;
          run(db, 'UPDATE list_items SET quantity = ?, unit = COALESCE(?, unit), checked = 0 WHERE id = ?', newQty, unit, existing.id);
          return { itemId: existing.id, merged: true };
        }
        const pos = get<{ p: number | null }>(db, 'SELECT MAX(position) AS p FROM list_items WHERE list_id = ?', listId)!.p ?? -1;
        const { id } = run(
          db,
          'INSERT INTO list_items (list_id, product_id, quantity, unit, added_by, position) VALUES (?, ?, ?, ?, ?, ?)',
          listId,
          productId,
          quantity,
          unit,
          userId,
          pos + 1,
        );
        return { itemId: id, merged: false };
      });

      changed(householdId, listId);
      res.status(result.merged ? 200 : 201);
      const detail = getListDetail(db, householdId, listId);
      return { ...result, item: detail.items.find((i) => i.id === result.itemId)!, list: detail };
    }),
  );

  r.patch(
    '/lists/:id/items/:itemId',
    handler((req) => {
      const { householdId } = authOf(req);
      const listId = intParam(req, 'id');
      const itemId = intParam(req, 'itemId');
      getListRow(db, householdId, listId);
      const item = get<{ id: number }>(db, 'SELECT id FROM list_items WHERE id = ? AND list_id = ?', itemId, listId);
      if (!item) throw new HttpError(404, 'Item not found', 'NOT_FOUND');
      const b = body(req, PatchItem);

      tx(db, () => {
        if (b.name !== undefined) {
          // Renaming re-points the item at the right product (new or existing) — prices follow.
          const product = findOrCreateProduct(db, householdId, b.name);
          run(db, 'UPDATE list_items SET product_id = ? WHERE id = ?', product.id, itemId);
        }
        if (b.quantity !== undefined) run(db, 'UPDATE list_items SET quantity = ? WHERE id = ?', b.quantity, itemId);
        if (b.unit !== undefined) run(db, 'UPDATE list_items SET unit = ? WHERE id = ?', b.unit, itemId);
        if (b.note !== undefined) run(db, 'UPDATE list_items SET note = ? WHERE id = ?', b.note || null, itemId);
        if (b.checked !== undefined) run(db, 'UPDATE list_items SET checked = ? WHERE id = ?', b.checked ? 1 : 0, itemId);
        if (b.position !== undefined) run(db, 'UPDATE list_items SET position = ? WHERE id = ?', b.position, itemId);
      });

      changed(householdId, listId);
      const detail = getListDetail(db, householdId, listId);
      return detail.items.find((i) => i.id === itemId)!;
    }),
  );

  r.delete(
    '/lists/:id/items/:itemId',
    handler((req) => {
      const { householdId } = authOf(req);
      const listId = intParam(req, 'id');
      getListRow(db, householdId, listId);
      const { changes } = run(db, 'DELETE FROM list_items WHERE id = ? AND list_id = ?', intParam(req, 'itemId'), listId);
      if (!changes) throw new HttpError(404, 'Item not found', 'NOT_FOUND');
      changed(householdId, listId);
      return undefined;
    }),
  );

  r.post(
    '/lists/:id/clear-checked',
    handler((req) => {
      const { householdId } = authOf(req);
      const listId = intParam(req, 'id');
      getListRow(db, householdId, listId);
      run(db, 'DELETE FROM list_items WHERE list_id = ? AND checked = 1', listId);
      changed(householdId, listId);
      return getListDetail(db, householdId, listId);
    }),
  );

  r.post(
    '/lists/:id/uncheck-all',
    handler((req) => {
      const { householdId } = authOf(req);
      const listId = intParam(req, 'id');
      getListRow(db, householdId, listId);
      run(db, 'UPDATE list_items SET checked = 0 WHERE list_id = ?', listId);
      changed(householdId, listId);
      return getListDetail(db, householdId, listId);
    }),
  );

  return r;
}

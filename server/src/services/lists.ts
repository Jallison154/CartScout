import type { HouseholdSettings, ListComparison, ListDetail, ListItem, ListSummary } from '@cartscout/shared';
import { all, get, type Db } from '../db/index.js';
import { HttpError } from '../lib/http.js';
import { latestPrices, withPrices, type ProductRow } from './catalog.js';
import { compareList, type PriceTable } from './optimizer.js';

type ListRow = { id: number; household_id: number; name: string; updated_at: string };
type ItemRow = {
  id: number;
  list_id: number;
  product_id: number;
  quantity: number;
  unit: string | null;
  note: string | null;
  checked: number;
  position: number;
  added_by_name: string | null;
};

export function getListRow(db: Db, householdId: number, listId: number): ListRow {
  const row = get<ListRow>(db, 'SELECT id, household_id, name, updated_at FROM lists WHERE id = ? AND household_id = ?', listId, householdId);
  if (!row) throw new HttpError(404, 'List not found', 'NOT_FOUND');
  return row;
}

export function getSettings(db: Db, householdId: number): HouseholdSettings {
  const h = get<{ max_stores_per_trip: number; min_split_savings: number }>(
    db,
    'SELECT max_stores_per_trip, min_split_savings FROM households WHERE id = ?',
    householdId,
  );
  return { maxStoresPerTrip: h?.max_stores_per_trip ?? 2, minSplitSavings: h?.min_split_savings ?? 5 };
}

export function storeIdsFor(db: Db, householdId: number): number[] {
  return all<{ id: number }>(db, 'SELECT id FROM stores WHERE household_id = ? ORDER BY id', householdId).map((r) => r.id);
}

export function getListDetail(db: Db, householdId: number, listId: number): ListDetail {
  const list = getListRow(db, householdId, listId);
  const items = all<ItemRow>(
    db,
    `SELECT li.id, li.list_id, li.product_id, li.quantity, li.unit, li.note, li.checked, li.position, u.name AS added_by_name
       FROM list_items li LEFT JOIN users u ON u.id = li.added_by
      WHERE li.list_id = ?
      ORDER BY li.position ASC, li.id ASC`,
    listId,
  );
  const productRows = items.length
    ? all<ProductRow>(db, 'SELECT * FROM products WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(items.map((i) => i.product_id)))
    : [];
  const products = new Map(withPrices(db, householdId, productRows).map((p) => [p.id, p]));
  const outItems: ListItem[] = items.flatMap((i) => {
    const product = products.get(i.product_id);
    if (!product) return [];
    return [{
      id: i.id,
      listId: i.list_id,
      quantity: i.quantity,
      unit: i.unit,
      note: i.note,
      checked: i.checked === 1,
      position: i.position,
      product,
      addedBy: i.added_by_name,
    }];
  });
  return { id: list.id, name: list.name, items: outItems, updatedAt: list.updated_at };
}

function priceTable(db: Db, householdId: number, productIds: number[]): PriceTable {
  const table: PriceTable = new Map();
  for (const [productId, points] of latestPrices(db, householdId, productIds)) {
    table.set(productId, new Map(points.map((p) => [p.storeId, p.price])));
  }
  return table;
}

/** Compares the list's unchecked items (what's still left to buy) across the household's stores. */
export function compareForList(db: Db, householdId: number, listId: number, opts: { includeChecked?: boolean } = {}): ListComparison {
  getListRow(db, householdId, listId);
  const rows = all<{ id: number; product_id: number; quantity: number; name: string }>(
    db,
    `SELECT li.id, li.product_id, li.quantity, p.name
       FROM list_items li JOIN products p ON p.id = li.product_id
      WHERE li.list_id = ? ${opts.includeChecked ? '' : 'AND li.checked = 0'}
      ORDER BY li.position, li.id`,
    listId,
  );
  const items = rows.map((r) => ({ id: r.id, productId: r.product_id, name: r.name, quantity: r.quantity }));
  return compareList({
    listId,
    items,
    storeIds: storeIdsFor(db, householdId),
    prices: priceTable(db, householdId, items.map((i) => i.productId)),
    settings: getSettings(db, householdId),
  });
}

export function listSummaries(db: Db, householdId: number): ListSummary[] {
  const lists = all<{ id: number; name: string; updated_at: string; item_count: number; checked_count: number }>(
    db,
    `SELECT l.id, l.name, l.updated_at,
            COUNT(li.id) AS item_count,
            COALESCE(SUM(li.checked), 0) AS checked_count
       FROM lists l LEFT JOIN list_items li ON li.list_id = l.id
      WHERE l.household_id = ?
      GROUP BY l.id
      ORDER BY l.updated_at DESC, l.id DESC`,
    householdId,
  );
  return lists.map((l) => {
    const cmp = l.item_count > l.checked_count ? compareForList(db, householdId, l.id) : null;
    return {
      id: l.id,
      name: l.name,
      itemCount: l.item_count,
      checkedCount: l.checked_count,
      estimatedTotal: cmp?.recommended?.total ?? null,
      updatedAt: l.updated_at,
    };
  });
}

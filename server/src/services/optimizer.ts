import type { ListComparison, PlanStop, ShoppingPlan, StoreTotal } from '@cartscout/shared';
import { roundMoney } from '../lib/http.js';

export type OptItem = { id: number; productId: number; name: string; quantity: number };
/** prices.get(productId).get(storeId) = latest unit price */
export type PriceTable = Map<number, Map<number, number>>;
export type OptSettings = { maxStoresPerTrip: number; minSplitSavings: number };

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** All subsets of `ids` with size 1..k (store counts are small, so this stays cheap). */
function* subsets(ids: number[], k: number, start = 0, acc: number[] = []): Generator<number[]> {
  for (let i = start; i < ids.length; i++) {
    const next = [...acc, ids[i]!];
    yield next;
    if (next.length < k) yield* subsets(ids, k, i + 1, next);
  }
}

/**
 * Compares a shopping list across stores.
 *
 * - Items with a price somewhere are "priced"; items priced nowhere are reported and left out.
 * - When a store lacks a price for a priced item we fill in the item's median price at other
 *   stores and flag it as estimated, so stores with sparse data aren't unfairly "cheap".
 * - A split trip is only recommended when it beats the best single store by the household's
 *   minimum savings threshold (default $5) — extra stops cost time and gas.
 */
export function compareList(args: {
  listId: number;
  items: OptItem[];
  storeIds: number[];
  prices: PriceTable;
  settings: OptSettings;
}): ListComparison {
  const { listId, items, storeIds, prices, settings } = args;

  const priced: (OptItem & { typical: number })[] = [];
  const unpricedItemIds: number[] = [];
  for (const item of items) {
    const byStore = prices.get(item.productId);
    const known = storeIds.map((s) => byStore?.get(s)).filter((p): p is number => p !== undefined);
    if (known.length === 0) unpricedItemIds.push(item.id);
    else priced.push({ ...item, typical: median(known) });
  }

  const priceAt = (productId: number, storeId: number) => prices.get(productId)?.get(storeId);

  const storeTotals: StoreTotal[] = storeIds
    .map((storeId) => {
      let total = 0;
      let pricedCount = 0;
      let estimatedCount = 0;
      for (const item of priced) {
        const p = priceAt(item.productId, storeId);
        if (p === undefined) {
          estimatedCount++;
          total += item.typical * item.quantity;
        } else {
          pricedCount++;
          total += p * item.quantity;
        }
      }
      return { storeId, total: roundMoney(total), pricedCount, estimatedCount };
    })
    .sort((a, b) => a.total - b.total || b.pricedCount - a.pricedCount || a.storeId - b.storeId);

  if (priced.length === 0 || storeIds.length === 0) {
    return { listId, itemCount: items.length, unpricedItemIds, storeTotals, bestSingle: null, bestSplit: null, recommended: null, savings: 0 };
  }

  // Ranking order doubles as a tie-breaker / home for estimated items in a multi-store plan.
  const rank = new Map(storeTotals.map((t, i) => [t.storeId, i]));

  function planFor(subset: number[]): ShoppingPlan {
    const ordered = [...subset].sort((a, b) => rank.get(a)! - rank.get(b)!);
    const stops = new Map<number, PlanStop>(ordered.map((s) => [s, { storeId: s, subtotal: 0, lines: [] }]));
    let estimatedCount = 0;
    for (const item of priced) {
      let bestStore: number | null = null;
      let bestPrice = Infinity;
      for (const s of ordered) {
        const p = priceAt(item.productId, s);
        if (p !== undefined && p < bestPrice) {
          bestPrice = p;
          bestStore = s;
        }
      }
      const estimated = bestStore === null;
      if (estimated) estimatedCount++;
      const storeId = bestStore ?? ordered[0]!;
      const unitPrice = estimated ? item.typical : bestPrice;
      stops.get(storeId)!.lines.push({
        itemId: item.id,
        name: item.name,
        quantity: item.quantity,
        unitPrice: roundMoney(unitPrice),
        lineTotal: roundMoney(unitPrice * item.quantity),
        estimated,
      });
    }
    const usedStops = [...stops.values()].filter((s) => s.lines.length > 0);
    for (const stop of usedStops) stop.subtotal = roundMoney(stop.lines.reduce((sum, l) => sum + l.lineTotal, 0));
    return {
      storeIds: usedStops.map((s) => s.storeId),
      total: roundMoney(usedStops.reduce((sum, s) => sum + s.subtotal, 0)),
      stops: usedStops,
      estimatedCount,
    };
  }

  const better = (a: ShoppingPlan, b: ShoppingPlan | null) =>
    !b || a.total < b.total - 0.001 || (Math.abs(a.total - b.total) < 0.001 && a.estimatedCount < b.estimatedCount);

  let bestSingle: ShoppingPlan | null = null;
  let bestSplit: ShoppingPlan | null = null;
  const k = Math.max(1, Math.min(settings.maxStoresPerTrip, storeIds.length));
  for (const subset of subsets(storeIds, k)) {
    const plan = planFor(subset);
    if (plan.storeIds.length <= 1) {
      if (better(plan, bestSingle)) bestSingle = plan;
    } else if (better(plan, bestSplit)) {
      bestSplit = plan;
    }
  }

  const splitSavings = bestSingle && bestSplit ? roundMoney(bestSingle.total - bestSplit.total) : 0;
  const useSplit = bestSplit !== null && splitSavings >= settings.minSplitSavings && splitSavings > 0;
  return {
    listId,
    itemCount: items.length,
    unpricedItemIds,
    storeTotals,
    bestSingle,
    bestSplit,
    recommended: useSplit ? bestSplit : bestSingle,
    savings: useSplit ? splitSavings : 0,
  };
}

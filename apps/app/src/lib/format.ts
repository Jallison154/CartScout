import type { PricePoint, Store } from '@cartscout/shared';

const money = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });
export const formatMoney = (n: number) => money.format(n);

export function formatQty(quantity: number, unit: string | null): string | null {
  if (quantity === 1 && !unit) return null;
  const q = Number.isInteger(quantity) ? String(quantity) : quantity.toFixed(2).replace(/0+$/, '');
  return unit ? `${q} ${unit}` : `×${q}`;
}

export function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const day = 86400_000;
  if (diff < 60 * 60_000) return 'just now';
  if (diff < day) return 'today';
  if (diff < 2 * day) return 'yesterday';
  if (diff < 14 * day) return `${Math.floor(diff / day)} days ago`;
  if (diff < 60 * day) return `${Math.floor(diff / (7 * day))} wk ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Prices older than this are flagged as possibly stale. */
export const isStale = (iso: string) => Date.now() - new Date(iso).getTime() > 45 * 86400_000;

export function cheapest(prices: PricePoint[]): PricePoint | null {
  return prices.reduce<PricePoint | null>((best, p) => (!best || p.price < best.price ? p : best), null);
}

export const storeName = (stores: Store[] | undefined, id: number) => stores?.find((s) => s.id === id)?.name ?? 'Store';
export const storeColor = (stores: Store[] | undefined, id: number) => stores?.find((s) => s.id === id)?.color ?? '#7D8A80';

export const SOURCE_LABEL: Record<PricePoint['source'], string> = { manual: 'Entered', receipt: 'Receipt', kroger: 'Kroger live' };

/** Parse "3.49", "$3.49", "3,49" → 3.49 */
export function parsePrice(text: string): number | null {
  const n = Number(text.replace(/[$\s]/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && text.trim() !== '' ? Math.round(n * 100) / 100 : null;
}

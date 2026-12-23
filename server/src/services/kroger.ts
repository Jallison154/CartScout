import type { KrogerLocation } from '@cartscout/shared';
import { HttpError } from '../lib/http.js';

/**
 * Kroger public developer API (https://developer.kroger.com) — client-credentials flow,
 * `product.compact` scope. Works for every Kroger-family banner (Kroger, King Soopers,
 * Fred Meyer, Ralphs, Smith's, Fry's, QFC, Harris Teeter, …).
 */
const BASE = 'https://api.kroger.com/v1';

export type KrogerProduct = {
  productId: string;
  description: string;
  brand: string | null;
  size: string | null;
  price: number | null;
  regularPrice: number | null;
  imageUrl: string | null;
  categories: string[];
};

type RawProduct = {
  productId: string;
  upc?: string;
  brand?: string;
  description?: string;
  categories?: string[];
  images?: { perspective?: string; sizes?: { size?: string; url?: string }[] }[];
  items?: { size?: string; price?: { regular?: number; promo?: number } }[];
};

export class KrogerClient {
  private token: { value: string; expiresAt: number } | null = null;

  constructor(
    private clientId: string,
    private clientSecret: string,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const res = await this.fetchImpl(`${BASE}/connect/oauth2/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64')}`,
      },
      body: 'grant_type=client_credentials&scope=product.compact',
    });
    if (!res.ok) throw new HttpError(502, 'Could not sign in to Kroger — check KROGER_CLIENT_ID / KROGER_CLIENT_SECRET', 'KROGER_AUTH');
    const json = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
    return json.access_token;
  }

  private async getJson<T>(path: string, params: Record<string, string>): Promise<T> {
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await this.fetchImpl(url, { headers: { Authorization: `Bearer ${await this.accessToken()}`, Accept: 'application/json' } });
    if (res.status === 404) return { data: [] } as T;
    if (!res.ok) throw new HttpError(502, `Kroger request failed (${res.status})`, 'KROGER_ERROR');
    return (await res.json()) as T;
  }

  async locations(zip: string): Promise<KrogerLocation[]> {
    const json = await this.getJson<{
      data: { locationId: string; name: string; chain: string; address?: { addressLine1?: string; city?: string; state?: string; zipCode?: string } }[];
    }>('/locations', { 'filter.zipCode.near': zip, 'filter.limit': '15' });
    return json.data.map((l) => ({
      locationId: l.locationId,
      name: l.name,
      chain: l.chain,
      address: [l.address?.addressLine1, l.address?.city, l.address?.state].filter(Boolean).join(', '),
    }));
  }

  async searchProducts(term: string, locationId: string, limit = 10): Promise<KrogerProduct[]> {
    const json = await this.getJson<{ data: RawProduct[] }>('/products', {
      'filter.term': term.slice(0, 80),
      'filter.locationId': locationId,
      'filter.limit': String(limit),
    });
    return json.data.map(mapProduct);
  }

  async product(productId: string, locationId: string): Promise<KrogerProduct | null> {
    const json = await this.getJson<{ data: RawProduct | RawProduct[] }>(`/products/${encodeURIComponent(productId)}`, {
      'filter.locationId': locationId,
    });
    const raw = Array.isArray(json.data) ? json.data[0] : json.data;
    return raw ? mapProduct(raw) : null;
  }
}

function mapProduct(p: RawProduct): KrogerProduct {
  const item = p.items?.[0];
  const regular = item?.price?.regular && item.price.regular > 0 ? item.price.regular : null;
  const promo = item?.price?.promo && item.price.promo > 0 ? item.price.promo : null;
  const front = p.images?.find((i) => i.perspective === 'front') ?? p.images?.[0];
  const image = front?.sizes?.find((s) => s.size === 'medium') ?? front?.sizes?.[0];
  return {
    productId: p.productId,
    description: p.description ?? 'Kroger product',
    brand: p.brand ?? null,
    size: item?.size ?? null,
    price: promo ?? regular,
    regularPrice: promo && regular ? regular : null,
    imageUrl: image?.url ?? null,
    categories: p.categories ?? [],
  };
}

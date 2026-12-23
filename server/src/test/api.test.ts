import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type Anthropic from '@anthropic-ai/sdk';
import type { AuthResponse, ListComparison, ListDetail, MeResponse, Receipt, Store } from '@cartscout/shared';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { openDatabase } from '../db/index.js';
import { Realtime } from '../lib/realtime.js';
import { KrogerClient } from '../services/kroger.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cartscout-test-'));
const config = loadConfig({ dataDir: tmp, databasePath: ':memory:' });
const db = openDatabase(':memory:');

// Fake Claude: returns a fixed extraction for any receipt.
const fakeAnthropic = {
  beta: {
    messages: {
      parse: async () => ({
        stop_reason: 'end_turn',
        parsed_output: {
          store_name: 'COSTCO WHOLESALE #123',
          purchase_date: '2026-11-20',
          items: [
            { raw_text: 'KS WHOLE MILK 2GAL', name: 'Whole milk (2 gal)', matched_product: 'Milk', category: 'Dairy & Eggs', quantity: 1, unit_price: 6.49, line_total: 6.49 },
            { raw_text: 'ORG BANANAS', name: 'Organic bananas', matched_product: null, category: 'Produce', quantity: 3, unit_price: 0.5, line_total: 1.5 },
          ],
          subtotal: 7.99,
          tax: 0,
          total: 7.99,
        },
      }),
    },
  },
} as unknown as Anthropic;

// Fake network for Open Food Facts + Kroger.
const fakeFetch = (async (input: string | URL) => {
  const url = String(input);
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (url.includes('openfoodfacts')) {
    if (url.includes('/0016000275287')) return json({ status: 1, product: { product_name: 'Cheerios', brands: 'General Mills', quantity: '18 oz', categories_tags: ['en:plant-based-foods', 'en:breakfast-cereals'] } });
    return json({ status: 0 });
  }
  if (url.includes('/connect/oauth2/token')) return json({ access_token: 'tok', expires_in: 1800 });
  if (url.includes('/v1/locations')) return json({ data: [{ locationId: '62000123', name: 'Kroger Main St', chain: 'KROGER', address: { addressLine1: '1 Main', city: 'Town', state: 'CO' } }] });
  if (url.includes('/v1/products')) {
    return json({ data: [{ productId: '0001111041700', description: 'Kroger 2% Milk 1 gal', items: [{ size: '1 gal', price: { regular: 3.79, promo: 3.29 } }] }] });
  }
  return new Response('not found', { status: 404 });
}) as typeof fetch;

const realtime = new Realtime();
const app = createApp({
  db,
  config,
  realtime,
  kroger: new KrogerClient('id', 'secret', fakeFetch),
  anthropic: fakeAnthropic,
  fetchImpl: fakeFetch,
});
let server: http.Server;
let base = '';

before(async () => {
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function call<T>(method: string, url: string, token?: string, body?: unknown): Promise<{ status: number; data: T; error?: { message: string; code?: string } }> {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  return { status: res.status, data: json.data, error: json.error };
}

describe('CartScout API', () => {
  let alice: AuthResponse;
  let bob: AuthResponse;
  let listId: number;
  let stores: Store[];

  it('registers a household with starter stores and list', async () => {
    const r = await call<AuthResponse>('POST', '/api/auth/register', undefined, { name: 'Alice', email: 'Alice@Example.com', password: 'password123' });
    assert.equal(r.status, 201);
    alice = r.data;
    assert.equal(alice.user.email, 'alice@example.com');

    const me = await call<MeResponse>('GET', '/api/me', alice.tokens.accessToken);
    assert.equal(me.data.household.members.length, 1);
    assert.deepEqual(me.data.features, { receipts: true, kroger: true });

    stores = (await call<Store[]>('GET', '/api/stores', alice.tokens.accessToken)).data;
    assert.deepEqual(stores.map((s) => s.name), ['Walmart', 'Costco', 'Kroger', 'Target']);
    const lists = await call<{ id: number; name: string }[]>('GET', '/api/lists', alice.tokens.accessToken);
    assert.equal(lists.data[0]!.name, 'Groceries');
    listId = lists.data[0]!.id;
  });

  it('rejects bad input with friendly messages', async () => {
    const dupe = await call('POST', '/api/auth/register', undefined, { name: 'A', email: 'alice@example.com', password: 'password123' });
    assert.equal(dupe.status, 409);
    const weak = await call('POST', '/api/auth/register', undefined, { name: 'A', email: 'x@y.com', password: 'short' });
    assert.equal(weak.status, 400);
    assert.match(weak.error!.message, /8 characters/);
    const wrong = await call('POST', '/api/auth/login', undefined, { email: 'alice@example.com', password: 'nope-nope' });
    assert.equal(wrong.status, 401);
    const noAuth = await call('GET', '/api/lists');
    assert.equal(noAuth.status, 401);
  });

  it('lets a second person join with the invite code and share lists', async () => {
    const me = await call<MeResponse>('GET', '/api/me', alice.tokens.accessToken);
    const code = me.data.household.inviteCode.toLowerCase().replace('-', ' ');
    const r = await call<AuthResponse>('POST', '/api/auth/register', undefined, { name: 'Bob', email: 'bob@example.com', password: 'password123', inviteCode: code });
    assert.equal(r.status, 201);
    bob = r.data;
    const lists = await call<{ id: number }[]>('GET', '/api/lists', bob.tokens.accessToken);
    assert.equal(lists.data[0]!.id, listId);
  });

  it('adds items from free text, merging duplicates', async () => {
    const t = alice.tokens.accessToken;
    await call('POST', `/api/lists/${listId}/items`, t, { text: '2 milk' });
    await call('POST', `/api/lists/${listId}/items`, t, { text: 'bananas' });
    await call('POST', `/api/lists/${listId}/items`, t, { text: '3 lb chicken breast' });
    const merged = await call<{ merged: boolean; item: { quantity: number } }>('POST', `/api/lists/${listId}/items`, bob.tokens.accessToken, { text: 'Milk' });
    assert.equal(merged.data.merged, true);
    assert.equal(merged.data.item.quantity, 3);

    const list = await call<ListDetail>('GET', `/api/lists/${listId}`, t);
    assert.deepEqual(list.data.items.map((i) => [i.product.name, i.quantity, i.unit, i.product.category]), [
      ['Milk', 3, null, 'Dairy & Eggs'],
      ['Bananas', 1, null, 'Produce'],
      ['Chicken breast', 3, 'lb', 'Meat & Seafood'],
    ]);
  });

  it('suggests household products first, then common items', async () => {
    const r = await call<{ id: number | null; name: string }[]>('GET', '/api/products/suggest?q=ba', alice.tokens.accessToken);
    assert.equal(r.data[0]!.name, 'Bananas');
    assert.ok(r.data[0]!.id);
    assert.ok(r.data.some((s) => s.id === null));
  });

  it('records manual prices and compares stores', async () => {
    const t = alice.tokens.accessToken;
    const list = (await call<ListDetail>('GET', `/api/lists/${listId}`, t)).data;
    const id = (name: string) => list.items.find((i) => i.product.name === name)!.product.id;
    const [walmart, costco] = [stores[0]!.id, stores[1]!.id];
    for (const [product, store, price] of [
      ['Milk', walmart, 3.5],
      ['Milk', costco, 2.5],
      ['Bananas', walmart, 0.25],
      ['Bananas', costco, 1.5],
      ['Chicken breast', walmart, 4],
      ['Chicken breast', costco, 3],
    ] as const) {
      const r = await call('POST', `/api/products/${id(product)}/prices`, t, { storeId: store, price });
      assert.equal(r.status, 201);
    }
    const cmp = (await call<ListComparison>('GET', `/api/lists/${listId}/compare`, t)).data;
    // Costco: 7.5 + 1.5 + 9 = 18 ; Walmart: 10.5 + 0.25 + 12 = 22.75
    assert.equal(cmp.bestSingle?.storeIds[0], costco);
    assert.equal(cmp.bestSingle?.total, 18);
    // Split saves only 1.25 (< $5 default threshold) → stay at one store.
    assert.equal(cmp.recommended?.total, 18);
    assert.equal(cmp.savings, 0);

    const lists = await call<{ estimatedTotal: number | null }[]>('GET', '/api/lists', t);
    assert.equal(lists.data[0]!.estimatedTotal, 18);
  });

  it('checks items off and clears them', async () => {
    const t = alice.tokens.accessToken;
    const list = (await call<ListDetail>('GET', `/api/lists/${listId}`, t)).data;
    const bananas = list.items.find((i) => i.product.name === 'Bananas')!;
    const r = await call<{ checked: boolean }>('PATCH', `/api/lists/${listId}/items/${bananas.id}`, t, { checked: true });
    assert.equal(r.data.checked, true);
    const cleared = await call<ListDetail>('POST', `/api/lists/${listId}/clear-checked`, t);
    assert.equal(cleared.data.items.length, 2);
  });

  it('looks up barcodes through Open Food Facts', async () => {
    const t = alice.tokens.accessToken;
    const r = await call<{ product: { name: string; size: string }; created: boolean }>('GET', '/api/products/barcode/0016000275287', t);
    assert.equal(r.data.product.name, 'General Mills Cheerios');
    assert.equal((r.data.product as unknown as { category: string }).category, 'Pantry');
    assert.equal(r.data.created, true);
    const again = await call<{ created: boolean }>('GET', '/api/products/barcode/0016000275287', t);
    assert.equal(again.data.created, false);
    const unknown = await call('GET', '/api/products/barcode/123456789', t);
    assert.equal(unknown.status, 404);
  });

  it('pulls Kroger prices for a linked store', async () => {
    const t = alice.tokens.accessToken;
    const kroger = stores.find((s) => s.name === 'Kroger')!;
    const locs = await call<{ locationId: string }[]>('GET', '/api/kroger/locations?zip=80202', t);
    await call('PATCH', `/api/stores/${kroger.id}`, t, { krogerLocationId: locs.data[0]!.locationId });
    const r = await call<{ updated: number }>('POST', '/api/kroger/refresh', t, { listId });
    assert.equal(r.data.updated, 2);
    const list = (await call<ListDetail>('GET', `/api/lists/${listId}`, t)).data;
    const milk = list.items.find((i) => i.product.name === 'Milk')!;
    const kp = milk.product.prices.find((p) => p.storeId === kroger.id)!;
    assert.equal(kp.price, 3.29);
    assert.equal(kp.regularPrice, 3.79);
    assert.equal(kp.source, 'kroger');
  });

  it('reads a receipt, then saves its prices and learns aliases', async () => {
    const t = alice.tokens.accessToken;
    const form = new FormData();
    form.append('photo', new Blob([Buffer.from('fake-jpeg')], { type: 'image/jpeg' }), 'r.jpg');
    const up = await fetch(`${base}/api/receipts`, { method: 'POST', headers: { Authorization: `Bearer ${t}` }, body: form });
    assert.equal(up.status, 202);
    const { data: created } = (await up.json()) as { data: Receipt };

    let receipt = created;
    for (let i = 0; i < 20 && receipt.status === 'processing'; i++) {
      await new Promise((r) => setTimeout(r, 20));
      receipt = (await call<Receipt>('GET', `/api/receipts/${created.id}`, t)).data;
    }
    assert.equal(receipt.status, 'ready');
    const costco = stores.find((s) => s.name === 'Costco')!;
    assert.equal(receipt.storeId, costco.id, 'store guessed from the printed name');
    assert.equal(receipt.lines[0]!.name, 'Milk');
    assert.ok(receipt.lines[0]!.productId, 'matched to the existing Milk product');
    assert.equal(receipt.lines[1]!.productId, null);

    const saved = await call<{ saved: number; checkedOff: number }>('POST', `/api/receipts/${receipt.id}/save`, t, {
      storeId: costco.id,
      lines: receipt.lines.map((l) => ({ id: l.id, name: l.name, include: true, productId: l.productId, unitPrice: l.unitPrice })),
      checkOffListId: listId,
    });
    assert.equal(saved.data.saved, 2);
    assert.equal(saved.data.checkedOff, 1, 'milk was on the list');

    const products = await call<{ name: string; prices: { storeId: number; price: number; source: string }[] }[]>('GET', '/api/products?q=organic', t);
    assert.equal(products.data[0]!.prices[0]!.price, 0.5);
    assert.equal(products.data[0]!.prices[0]!.source, 'receipt');
  });

  it('refreshes tokens with rotation', async () => {
    const r = await call<AuthResponse>('POST', '/api/auth/refresh', undefined, { refreshToken: alice.tokens.refreshToken });
    assert.equal(r.status, 200);
    const reuse = await call('POST', '/api/auth/refresh', undefined, { refreshToken: alice.tokens.refreshToken });
    assert.equal(reuse.status, 401);
  });

  it('keeps households isolated', async () => {
    const eve = (await call<AuthResponse>('POST', '/api/auth/register', undefined, { name: 'Eve', email: 'eve@example.com', password: 'password123' })).data;
    const r = await call('GET', `/api/lists/${listId}`, eve.tokens.accessToken);
    assert.equal(r.status, 404);
  });
});

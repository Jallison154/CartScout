import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { categorize, commonSuggestions, normalizeName, parseQuickAdd } from '../lib/text.js';
import { compareList, type PriceTable } from '../services/optimizer.js';

describe('parseQuickAdd', () => {
  const cases: [string, { name: string; quantity: number; unit: string | null }][] = [
    ['milk', { name: 'Milk', quantity: 1, unit: null }],
    ['2 milk', { name: 'Milk', quantity: 2, unit: null }],
    ['milk x3', { name: 'Milk', quantity: 3, unit: null }],
    ['eggs (2)', { name: 'Eggs', quantity: 2, unit: null }],
    ['3 lb chicken breast', { name: 'Chicken breast', quantity: 3, unit: 'lb' }],
    ['1.5 lbs grapes', { name: 'Grapes', quantity: 1.5, unit: 'lb' }],
    ['2 red apples', { name: 'Red apples', quantity: 2, unit: null }],
    ['dozen eggs', { name: 'Eggs', quantity: 1, unit: 'dozen' }],
    ['  paper   towels ', { name: 'Paper towels', quantity: 1, unit: null }],
    ['BBQ sauce', { name: 'BBQ sauce', quantity: 1, unit: null }],
    ['7up', { name: '7up', quantity: 1, unit: null }],
  ];
  for (const [input, expected] of cases) {
    it(JSON.stringify(input), () => assert.deepEqual(parseQuickAdd(input), expected));
  }
});

describe('normalizeName', () => {
  it('treats plurals, case and punctuation as the same product', () => {
    assert.equal(normalizeName('Tomatoes'), normalizeName('tomato'));
    assert.equal(normalizeName('Strawberries!'), normalizeName('strawberry'));
    assert.equal(normalizeName('Paper Towels'), normalizeName('paper towel'));
    assert.equal(normalizeName('Half & Half'), 'half and half');
  });
  it('leaves words that only look plural alone', () => {
    assert.equal(normalizeName('Hummus'), 'hummus');
    assert.equal(normalizeName('Swiss cheese'), 'swiss cheese');
  });
});

describe('categorize', () => {
  it('prefers the longest matching phrase', () => {
    assert.equal(categorize('Peanut butter'), 'Pantry');
    assert.equal(categorize('Butter'), 'Dairy & Eggs');
    assert.equal(categorize('Vanilla ice cream'), 'Frozen');
    assert.equal(categorize('Bananas'), 'Produce');
    assert.equal(categorize('Paper towels'), 'Household');
    assert.equal(categorize('Mystery item'), 'Other');
  });
  it('suggests common items by prefix', () => {
    const s = commonSuggestions('ban', 5).map((x) => x.name);
    assert.ok(s.includes('Bananas'));
  });
});

describe('compareList', () => {
  // stores: 1 = Cheapmart, 2 = Bulkco, 3 = Corner
  const prices: PriceTable = new Map([
    [10, new Map([[1, 3.0], [2, 2.0], [3, 4.0]])], // milk
    [11, new Map([[1, 5.0], [2, 9.0]])], // eggs (no price at 3)
    [12, new Map([[1, 1.0], [2, 4.0], [3, 1.5]])], // bread
    // product 13 has no prices anywhere
  ]);
  const items = [
    { id: 1, productId: 10, name: 'Milk', quantity: 2 },
    { id: 2, productId: 11, name: 'Eggs', quantity: 1 },
    { id: 3, productId: 12, name: 'Bread', quantity: 1 },
    { id: 4, productId: 13, name: 'Saffron', quantity: 1 },
  ];

  it('totals each store, estimating missing prices from the median elsewhere', () => {
    const r = compareList({ listId: 1, items, storeIds: [1, 2, 3], prices, settings: { maxStoresPerTrip: 2, minSplitSavings: 0 } });
    assert.deepEqual(r.unpricedItemIds, [4]);
    const byStore = Object.fromEntries(r.storeTotals.map((t) => [t.storeId, t]));
    assert.equal(byStore[1]!.total, 12); // 6 + 5 + 1
    assert.equal(byStore[2]!.total, 17); // 4 + 9 + 4
    assert.equal(byStore[3]!.total, 16.5); // 8 + 7 (median of 5,9) + 1.5
    assert.equal(byStore[3]!.estimatedCount, 1);
    assert.equal(r.bestSingle?.storeIds[0], 1);
  });

  it('recommends a split only when it clears the savings threshold', () => {
    const loose = compareList({ listId: 1, items, storeIds: [1, 2, 3], prices, settings: { maxStoresPerTrip: 2, minSplitSavings: 1 } });
    // Milk at Bulkco (4), eggs + bread at Cheapmart (6) = 10 vs 12 single → saves 2.
    assert.equal(loose.bestSplit?.total, 10);
    assert.equal(loose.recommended?.total, 10);
    assert.equal(loose.savings, 2);

    const strict = compareList({ listId: 1, items, storeIds: [1, 2, 3], prices, settings: { maxStoresPerTrip: 2, minSplitSavings: 5 } });
    assert.equal(strict.recommended?.total, 12);
    assert.equal(strict.savings, 0);
  });

  it('never splits when the household allows one store per trip', () => {
    const r = compareList({ listId: 1, items, storeIds: [1, 2, 3], prices, settings: { maxStoresPerTrip: 1, minSplitSavings: 0 } });
    assert.equal(r.bestSplit, null);
    assert.equal(r.recommended?.storeIds.length, 1);
  });

  it('handles empty data', () => {
    const r = compareList({ listId: 1, items: [], storeIds: [1], prices: new Map(), settings: { maxStoresPerTrip: 2, minSplitSavings: 5 } });
    assert.equal(r.recommended, null);
  });
});

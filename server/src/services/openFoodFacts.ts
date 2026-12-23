/**
 * Barcode → product name via Open Food Facts (free, no key). Returns null when unknown.
 * https://openfoodfacts.github.io/openfoodfacts-server/api/
 */
import type { Category } from '@cartscout/shared';

export type BarcodeProduct = { name: string; brand: string | null; size: string | null; imageUrl: string | null; category: Category | null };

/** Open Food Facts category tags → CartScout aisles (most specific first). */
const OFF_CATEGORIES: [RegExp, Category][] = [
  [/frozen/, 'Frozen'],
  [/ice-creams?|sorbets/, 'Frozen'],
  [/fresh-vegetables|fresh-fruits|^en:vegetables$|^en:fruits$|salads/, 'Produce'],
  [/meats?$|poultr|seafood|fishes|sausages|hams?$/, 'Meat & Seafood'],
  [/cheeses|yogurts|milks|dairies|eggs|butters/, 'Dairy & Eggs'],
  [/breads|pastries|bakery|cakes|viennoiseries/, 'Bakery'],
  [/beverages|drinks|waters|juices|sodas|coffees|teas|wines|beers/, 'Beverages'],
  [/snacks|chips|crisps|biscuits|cookies|confectioner|chocolates|candies|crackers/, 'Snacks'],
  [/baby-foods|pet-foods|dog-foods|cat-foods/, 'Baby & Pet'],
  [/spreads|cereals|pastas|rices|sauces|condiments|canned|oils|flours|sugars|spices|soups|legumes|breakfasts|groceries|plant-based-foods/, 'Pantry'],
];

function mapCategory(tags: string[] | undefined): Category | null {
  for (const [re, cat] of OFF_CATEGORIES) if (tags?.some((t) => re.test(t))) return cat;
  return null;
}

export async function lookupBarcode(code: string, fetchImpl: typeof fetch = fetch): Promise<BarcodeProduct | null> {
  if (!/^\d{6,14}$/.test(code)) return null;
  const url = `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,generic_name,brands,quantity,image_front_small_url,categories_tags`;
  try {
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': 'CartScout/2.0 (self-hosted grocery list app)' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      status?: number;
      product?: { product_name?: string; generic_name?: string; brands?: string; quantity?: string; image_front_small_url?: string; categories_tags?: string[] };
    };
    const p = json.product;
    const name = (p?.product_name || p?.generic_name || '').trim();
    if (json.status !== 1 || !p || !name) return null;
    const brand = p.brands?.split(',')[0]?.trim() || null;
    return {
      // "Cheerios" from "General Mills" reads better as "General Mills Cheerios" unless the name already has it.
      name: brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${name}` : name,
      brand,
      size: p.quantity?.trim() || null,
      imageUrl: p.image_front_small_url ?? null,
      category: mapCategory(p.categories_tags),
    };
  } catch {
    return null;
  }
}

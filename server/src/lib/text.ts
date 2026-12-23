import type { Category } from '@cartscout/shared';

export const CATEGORY_LIST = [
  'Produce',
  'Meat & Seafood',
  'Dairy & Eggs',
  'Bakery',
  'Deli',
  'Pantry',
  'Frozen',
  'Beverages',
  'Snacks',
  'Household',
  'Personal Care',
  'Baby & Pet',
  'Other',
] as const satisfies readonly Category[];

export function isCategory(v: unknown): v is Category {
  return typeof v === 'string' && (CATEGORY_LIST as readonly string[]).includes(v);
}

const KEEP_S = new Set(['hummus', 'asparagus', 'swiss', 'couscous', 'molasses', 'grass', 'glass', 'citrus', 'octopus', 'lemongrass', 'brussels', 'chips', 'oats', 'grits', 'greens', 'jeans', 'peas', 'bus']);

function singular(word: string): string {
  if (word.length <= 3 || KEEP_S.has(word)) return word;
  if (word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (/(oes|ches|shes|xes|sses)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

/** Canonical key used to de-duplicate products: lowercase, no punctuation, singular words. */
export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9%. ]+/g, ' ')
    .replace(/\.(?!\d)/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(singular)
    .join(' ');
}

/** "paper towels" → "Paper towels"; leaves deliberate capitalisation ("BBQ sauce") alone. */
export function tidyName(name: string): string {
  const t = name.trim().replace(/\s+/g, ' ');
  if (!t) return t;
  return t[0]!.toUpperCase() + t.slice(1);
}

const UNITS: Record<string, string> = {
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
  kg: 'kg', g: 'g', gram: 'g', grams: 'g',
  gal: 'gal', gallon: 'gal', gallons: 'gal',
  l: 'L', liter: 'L', liters: 'L', litre: 'L',
  ct: 'ct', count: 'ct',
  pk: 'pack', pack: 'pack', packs: 'pack',
  bag: 'bag', bags: 'bag', box: 'box', boxes: 'box',
  can: 'can', cans: 'can', jar: 'jar', jars: 'jar',
  bottle: 'bottle', bottles: 'bottle', bunch: 'bunch', bunches: 'bunch',
  dozen: 'dozen', doz: 'dozen',
};

function parseNumber(s: string): number | null {
  if (/^\d+\/\d+$/.test(s)) {
    const [a, b] = s.split('/').map(Number);
    return b ? a! / b : null;
  }
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export type QuickAdd = { name: string; quantity: number; unit: string | null };

/**
 * Parses what someone types into the add bar:
 *   "milk" · "2 milk" · "milk x2" · "3 lb chicken breast" · "1.5 lbs grapes" · "eggs (2)"
 */
export function parseQuickAdd(input: string): QuickAdd {
  let text = input.trim().replace(/\s+/g, ' ');
  let quantity = 1;
  let unit: string | null = null;

  const trailing = text.match(/^(.*?)\s*(?:[x×*]\s*(\d+(?:\.\d+)?)|\((\d+(?:\.\d+)?)\))$/i);
  if (trailing && trailing[1]) {
    const n = parseNumber(trailing[2] ?? trailing[3] ?? '');
    if (n) {
      quantity = n;
      text = trailing[1];
    }
  }

  const leading = text.match(/^(\d+(?:\.\d+)?|\d+\/\d+)\s*([a-z]+)?\.?\s+(.+)$/i);
  if (leading) {
    const n = parseNumber(leading[1]!);
    const maybeUnit = leading[2]?.toLowerCase();
    if (n) {
      if (maybeUnit && UNITS[maybeUnit]) {
        quantity = n;
        unit = UNITS[maybeUnit]!;
        text = leading[3]!;
      } else if (!maybeUnit) {
        quantity = n;
        text = leading[3]!;
      } else {
        // "2 apples" style — the second token is part of the name.
        quantity = n;
        text = `${leading[2]} ${leading[3]}`;
      }
    }
  } else {
    const dozen = text.match(/^(?:a\s+)?dozen\s+(.+)$/i);
    if (dozen) {
      quantity = 1;
      unit = 'dozen';
      text = dozen[1]!;
    }
  }

  return { name: tidyName(text), quantity: Math.round(quantity * 100) / 100, unit };
}

/**
 * Keyword dictionary used both to categorise new products and to suggest common items
 * before a household has built up its own history.
 */
const CATALOG: Record<Exclude<Category, 'Other'>, string[]> = {
  Produce: ['apples', 'bananas', 'oranges', 'lemons', 'limes', 'grapes', 'strawberries', 'blueberries', 'raspberries', 'avocados', 'tomatoes', 'potatoes', 'sweet potatoes', 'onions', 'garlic', 'carrots', 'celery', 'cucumbers', 'bell peppers', 'jalapenos', 'lettuce', 'romaine', 'spinach', 'kale', 'broccoli', 'cauliflower', 'zucchini', 'mushrooms', 'corn', 'green beans', 'cilantro', 'parsley', 'basil', 'ginger', 'peaches', 'pears', 'watermelon', 'cantaloupe', 'pineapple', 'mangoes', 'cabbage', 'asparagus', 'salad', 'berries', 'fruit', 'vegetables', 'herbs', 'scallions', 'green onions', 'squash'],
  'Meat & Seafood': ['chicken', 'chicken breast', 'chicken thighs', 'ground beef', 'beef', 'steak', 'pork', 'pork chops', 'bacon', 'sausage', 'ham', 'turkey', 'ground turkey', 'salmon', 'shrimp', 'tilapia', 'tuna steak', 'fish', 'lamb', 'hot dogs', 'meatballs', 'ribs', 'brisket', 'cod'],
  'Dairy & Eggs': ['milk', 'eggs', 'butter', 'cheese', 'cheddar', 'mozzarella', 'parmesan', 'cream cheese', 'sour cream', 'yogurt', 'greek yogurt', 'cottage cheese', 'heavy cream', 'half and half', 'creamer', 'whipped cream', 'almond milk', 'oat milk', 'string cheese'],
  Bakery: ['bread', 'bagels', 'tortillas', 'buns', 'rolls', 'english muffins', 'muffins', 'croissants', 'pita', 'naan', 'cake', 'donut', 'cookie dough', 'baguette'],
  Deli: ['deli turkey', 'sliced turkey', 'salami', 'pepperoni', 'rotisserie chicken', 'hummus', 'deli meat', 'lunch meat', 'prosciutto'],
  Pantry: ['rice', 'pasta', 'spaghetti', 'noodles', 'flour', 'sugar', 'brown sugar', 'salt', 'pepper', 'olive oil', 'vegetable oil', 'oil', 'vinegar', 'cereal', 'oatmeal', 'oats', 'peanut butter', 'jelly', 'jam', 'honey', 'syrup', 'maple syrup', 'ketchup', 'mustard', 'mayo', 'mayonnaise', 'salsa', 'soy sauce', 'hot sauce', 'bbq sauce', 'pasta sauce', 'marinara', 'canned tomatoes', 'tomato sauce', 'beans', 'black beans', 'chickpeas', 'soup', 'broth', 'stock', 'tuna', 'baking soda', 'baking powder', 'vanilla', 'spices', 'cinnamon', 'quinoa', 'lentils', 'dressing', 'ranch', 'taco seasoning', 'coffee', 'tea', 'nuts', 'almonds', 'walnuts', 'mac and cheese'],
  Frozen: ['ice cream', 'frozen pizza', 'pizza', 'frozen vegetables', 'frozen fruit', 'frozen', 'waffles', 'fries', 'tater tots', 'popsicles', 'ice', 'frozen dinner', 'nuggets'],
  Beverages: ['water', 'sparkling water', 'soda', 'juice', 'orange juice', 'apple juice', 'lemonade', 'beer', 'wine', 'kombucha', 'sports drink', 'energy drink', 'coke', 'pepsi', 'la croix'],
  Snacks: ['chips', 'tortilla chips', 'crackers', 'pretzels', 'popcorn', 'granola bars', 'granola', 'cookies', 'candy', 'chocolate', 'trail mix', 'fruit snacks', 'goldfish', 'jerky', 'snack'],
  Household: ['paper towels', 'toilet paper', 'napkins', 'trash bags', 'garbage bags', 'dish soap', 'dishwasher detergent', 'dishwasher pods', 'laundry detergent', 'dryer sheets', 'sponges', 'aluminum foil', 'foil', 'plastic wrap', 'ziploc', 'zip bags', 'sandwich bags', 'cleaner', 'bleach', 'disinfecting wipes', 'light bulbs', 'batteries', 'tissues', 'kleenex'],
  'Personal Care': ['shampoo', 'conditioner', 'body wash', 'soap', 'hand soap', 'toothpaste', 'toothbrush', 'floss', 'mouthwash', 'deodorant', 'razors', 'shaving cream', 'lotion', 'sunscreen', 'vitamins', 'ibuprofen', 'tylenol', 'band aids', 'cotton swabs', 'q tip', 'tampon', 'pad'],
  'Baby & Pet': ['diapers', 'wipes', 'baby wipes', 'formula', 'baby food', 'dog food', 'cat food', 'cat litter', 'litter', 'dog treats', 'pet food'],
};

type Keyword = { norm: string; category: Category; display: string };
const KEYWORDS: Keyword[] = Object.entries(CATALOG)
  .flatMap(([category, words]) =>
    words.map((w) => ({ norm: normalizeName(w), category: category as Category, display: tidyName(w) })),
  )
  // Longest phrase first so "ice cream" beats "cream" and "peanut butter" beats "butter".
  .sort((a, b) => b.norm.length - a.norm.length);

export function categorize(name: string): Category {
  const norm = ` ${normalizeName(name)} `;
  for (const k of KEYWORDS) {
    if (norm.includes(` ${k.norm} `)) return k.category;
  }
  return 'Other';
}

/** Common items to suggest for a query, used when the household catalog has few matches. */
export function commonSuggestions(query: string, limit: number): { name: string; category: Category }[] {
  const q = normalizeName(query);
  if (!q) return [];
  const seen = new Set<string>();
  const starts: Keyword[] = [];
  const contains: Keyword[] = [];
  for (const k of KEYWORDS) {
    if (seen.has(k.norm)) continue;
    if (k.norm.startsWith(q)) starts.push(k);
    else if (k.norm.includes(` ${q}`) || (q.length >= 3 && k.norm.includes(q))) contains.push(k);
    else continue;
    seen.add(k.norm);
  }
  const byLength = (a: Keyword, b: Keyword) => a.norm.length - b.norm.length;
  return [...starts.sort(byLength), ...contains.sort(byLength)]
    .slice(0, limit)
    .map((k) => ({ name: k.display, category: k.category }));
}

/**
 * Shared API contract between the CartScout server and app.
 * Every response is `{ data: T }` on success or `{ error: ApiErrorBody }` on failure.
 */

export const CATEGORIES = [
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
] as const;
export type Category = (typeof CATEGORIES)[number];

export type PriceSource = 'manual' | 'receipt' | 'kroger';

export type ApiErrorBody = {
  message: string;
  code?: string;
  details?: unknown;
};

// ---------- auth / household ----------

export type User = {
  id: number;
  email: string;
  name: string;
};

export type AuthTokens = {
  accessToken: string;
  refreshToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
};

export type AuthResponse = {
  user: User;
  tokens: AuthTokens;
};

export type HouseholdSettings = {
  /** Most stores the optimizer may split one trip across. */
  maxStoresPerTrip: number;
  /** Only recommend a split trip when it saves at least this many dollars. */
  minSplitSavings: number;
};

export type Household = {
  id: number;
  name: string;
  inviteCode: string;
  settings: HouseholdSettings;
  members: User[];
};

export type ServerFeatures = {
  /** AI receipt reading is configured (ANTHROPIC_API_KEY set). */
  receipts: boolean;
  /** Kroger live prices are configured (KROGER_CLIENT_ID/SECRET set). */
  kroger: boolean;
};

export type MeResponse = {
  user: User;
  household: Household;
  features: ServerFeatures;
};

// ---------- stores ----------

export type Store = {
  id: number;
  name: string;
  /** Hex color used for chips/badges. */
  color: string;
  krogerLocationId: string | null;
  address: string | null;
};

export type KrogerLocation = {
  locationId: string;
  name: string;
  chain: string;
  address: string;
};

// ---------- products & prices ----------

export type Product = {
  id: number;
  name: string;
  category: Category;
  size: string | null;
  barcode: string | null;
  imageUrl: string | null;
  krogerProductId: string | null;
  krogerDescription: string | null;
};

export type PricePoint = {
  id: number;
  storeId: number;
  price: number;
  regularPrice: number | null;
  source: PriceSource;
  observedAt: string;
};

/** Latest known price per store for a product. */
export type ProductWithPrices = Product & {
  prices: PricePoint[];
};

export type ProductSuggestion = {
  /** null = a common grocery item the household hasn't used yet. */
  id: number | null;
  name: string;
  category: Category;
};

// ---------- lists ----------

export type ListSummary = {
  id: number;
  name: string;
  itemCount: number;
  checkedCount: number;
  /** Cheapest-plan estimate for the unchecked items (null when nothing is priced). */
  estimatedTotal: number | null;
  updatedAt: string;
};

export type ListItem = {
  id: number;
  listId: number;
  quantity: number;
  unit: string | null;
  note: string | null;
  checked: boolean;
  position: number;
  product: ProductWithPrices;
  addedBy: string | null;
};

export type ListDetail = {
  id: number;
  name: string;
  items: ListItem[];
  updatedAt: string;
};

// ---------- optimizer ----------

export type PlanLine = {
  itemId: number;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  /** True when this store has no price for the item and we used the typical price elsewhere. */
  estimated: boolean;
};

export type PlanStop = {
  storeId: number;
  subtotal: number;
  lines: PlanLine[];
};

export type ShoppingPlan = {
  storeIds: number[];
  total: number;
  stops: PlanStop[];
  estimatedCount: number;
};

export type StoreTotal = {
  storeId: number;
  total: number;
  /** Items this store has a real price for. */
  pricedCount: number;
  /** Items filled in with a typical price from other stores. */
  estimatedCount: number;
};

export type ListComparison = {
  listId: number;
  itemCount: number;
  /** Items with no price at any store — excluded from totals. */
  unpricedItemIds: number[];
  storeTotals: StoreTotal[];
  bestSingle: ShoppingPlan | null;
  bestSplit: ShoppingPlan | null;
  /** The plan we recommend after applying the household's split threshold. */
  recommended: ShoppingPlan | null;
  /** bestSingle.total - recommended.total when a split is recommended, else 0. */
  savings: number;
};

// ---------- receipts ----------

export type ReceiptStatus = 'processing' | 'ready' | 'failed' | 'saved';

export type ReceiptLine = {
  id: number;
  rawText: string;
  name: string;
  category: Category;
  quantity: number;
  unitPrice: number | null;
  lineTotal: number;
  productId: number | null;
  /** Whether this line will be saved as a price. */
  include: boolean;
};

export type Receipt = {
  id: number;
  status: ReceiptStatus;
  error: string | null;
  storeId: number | null;
  detectedStoreName: string | null;
  purchasedAt: string | null;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  lines: ReceiptLine[];
  createdAt: string;
};

export type ReceiptSaveBody = {
  storeId?: number;
  newStoreName?: string;
  purchasedAt?: string | null;
  lines: { id: number; name: string; include: boolean; productId: number | null; unitPrice: number | null }[];
  /** Check off matching unchecked items on this list. */
  checkOffListId?: number | null;
};

// ---------- realtime ----------

export type RealtimeEvent =
  | { type: 'lists' }
  | { type: 'list'; listId: number }
  | { type: 'prices' }
  | { type: 'stores' }
  | { type: 'household' }
  | { type: 'receipt'; receiptId: number };

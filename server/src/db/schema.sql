-- CartScout v2 schema. Applied on every start; statements must be idempotent.

CREATE TABLE IF NOT EXISTS households (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  invite_code TEXT NOT NULL UNIQUE,
  max_stores_per_trip INTEGER NOT NULL DEFAULT 2,
  min_split_savings REAL NOT NULL DEFAULT 5,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  household_id INTEGER NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_users_household ON users (household_id);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens (user_id);

CREATE TABLE IF NOT EXISTS stores (
  id INTEGER PRIMARY KEY,
  household_id INTEGER NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  kroger_location_id TEXT,
  address TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_stores_household ON stores (household_id);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  household_id INTEGER NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  norm TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Other',
  size TEXT,
  barcode TEXT,
  image_url TEXT,
  kroger_product_id TEXT,
  kroger_description TEXT,
  use_count INTEGER NOT NULL DEFAULT 0,
  last_used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (household_id, norm)
);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products (household_id, barcode);

-- Receipt abbreviations ("ORG ROMAINE") learned to map to a product.
CREATE TABLE IF NOT EXISTS product_aliases (
  household_id INTEGER NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  alias_norm TEXT NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  PRIMARY KEY (household_id, alias_norm)
);

-- Price history. The optimizer uses the newest observation per product+store.
CREATE TABLE IF NOT EXISTS prices (
  id INTEGER PRIMARY KEY,
  household_id INTEGER NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  store_id INTEGER NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  price REAL NOT NULL,
  regular_price REAL,
  source TEXT NOT NULL CHECK (source IN ('manual', 'receipt', 'kroger')),
  user_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  receipt_id INTEGER REFERENCES receipts (id) ON DELETE SET NULL,
  observed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_prices_lookup ON prices (product_id, store_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS idx_prices_household ON prices (household_id);

CREATE TABLE IF NOT EXISTS lists (
  id INTEGER PRIMARY KEY,
  household_id INTEGER NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_lists_household ON lists (household_id);

CREATE TABLE IF NOT EXISTS list_items (
  id INTEGER PRIMARY KEY,
  list_id INTEGER NOT NULL REFERENCES lists (id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  quantity REAL NOT NULL DEFAULT 1,
  unit TEXT,
  note TEXT,
  checked INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  added_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_list_items_list ON list_items (list_id);

CREATE TABLE IF NOT EXISTS receipts (
  id INTEGER PRIMARY KEY,
  household_id INTEGER NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('processing', 'ready', 'failed', 'saved')),
  error TEXT,
  store_id INTEGER REFERENCES stores (id) ON DELETE SET NULL,
  detected_store_name TEXT,
  purchased_at TEXT,
  subtotal REAL,
  tax REAL,
  total REAL,
  image_path TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_receipts_household ON receipts (household_id, created_at DESC);

CREATE TABLE IF NOT EXISTS receipt_lines (
  id INTEGER PRIMARY KEY,
  receipt_id INTEGER NOT NULL REFERENCES receipts (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  raw_text TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Other',
  quantity REAL NOT NULL DEFAULT 1,
  unit_price REAL,
  line_total REAL NOT NULL,
  product_id INTEGER REFERENCES products (id) ON DELETE SET NULL,
  include INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_receipt_lines_receipt ON receipt_lines (receipt_id);

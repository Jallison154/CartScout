# CartScout

The smart grocery list for your household. Everyone shares the same lists in real time, and CartScout works out where to shop — one store, or a split trip when a second stop is actually worth it.

**Repository:** https://github.com/Jallison154/CartScout

## What it does

- **Shared household lists.** Sign up, share the invite code, and everyone's phone stays in sync instantly over WebSockets.
- **Type naturally.** “2 lb chicken”, “milk x3”, “dozen eggs” — quantities and units are parsed, items are filed by aisle automatically, and suggestions come from what your household buys most.
- **Every item can be priced.** Typed items become products in your household's price book, so “paper towels” gets compared just like a scanned item.
- **Best plan per list.** Totals for every store (missing prices are estimated from your other stores so totals stay fair), the cheapest single store, and the cheapest split across up to N stores — recommended only when it saves more than your threshold (default $5).
- **Four ways to get prices:**
  1. **Receipts (AI):** snap a receipt; Claude reads the store, date, items and prices. Review, fix anything, save — prices are recorded and items on your list get checked off. CartScout learns receipt abbreviations for next time.
  2. **In the store:** pick “Shopping at Costco” and tap any item to enter the shelf price.
  3. **Kroger live prices:** link a Kroger-family store (Kroger, King Soopers, Fred Meyer, Ralphs, Smith's, Fry's, QFC…) and pull current prices, including sale prices.
  4. **Barcodes:** scan a product to identify it (Open Food Facts), see its prices, add it to a list, or log a price.

## Layout

| Path | What |
|------|------|
| `apps/app` | The app — Expo (SDK 58) + Expo Router. One codebase for **iPhone and web**. |
| `server` | API + realtime server — Node 22+, Express 5, SQLite (`node:sqlite`), WebSockets. Also serves the web app. |
| `packages/shared` | API types shared by both. |
| `scripts/ubuntu-install.sh` | Installs/updates the server on an Ubuntu VM with PM2. |

## Run it locally

Requires **Node.js 22.5+**.

```bash
npm install
npm run server          # API on http://localhost:4000
npm run web             # web app on http://localhost:8081 (in another terminal)
npm run app             # Expo dev server for iPhone (Expo Go / dev build)
```

For the web dev server, set `EXPO_PUBLIC_API_URL=http://localhost:4000` (or create `apps/app/.env`). On an iPhone, the app asks for your server address on the welcome screen — use your computer's LAN IP, e.g. `192.168.1.20` (port 4000 is added automatically).

Run the server tests:

```bash
npm test
```

### Optional features (server environment)

Copy `server/.env.example` to `server/.env`:

| Variable | Enables |
|----------|---------|
| `ANTHROPIC_API_KEY` | AI receipt reading (Claude Opus 5.5 by default; override with `CLAUDE_MODEL`). Roughly a few cents per receipt. |
| `KROGER_CLIENT_ID`, `KROGER_CLIENT_SECRET` | Kroger live prices. Free app at https://developer.kroger.com (scope `product.compact`). |
| `JWT_SECRET` | Optional — a random secret is generated and stored in the data folder if unset. |
| `DATA_DIR` | Where the SQLite DB, receipt photos and secret live (default `server/data`). |

The app's Household tab shows which features the server has turned on.

## Deploy on your home server (Ubuntu / Proxmox)

```bash
git clone https://github.com/Jallison154/CartScout.git /opt/cartscout
cd /opt/cartscout && ./scripts/ubuntu-install.sh install
```

The installer sets up Node 22 and PM2, builds the server **and the web app**, and starts `cartscout-api`. Then:

- Open `http://<server-ip>:4000` in any browser for the web app (add it to your home screen).
- In the iPhone app, enter `<server-ip>` as the server.
- Add API keys to `/opt/cartscout/cartscout.env`, then `pm2 restart cartscout-api`.
- Update later with `./scripts/ubuntu-install.sh update`.

## iPhone builds

The app uses camera and secure storage, which work in Expo Go for development. For TestFlight, build with EAS from `apps/app`:

```bash
cd apps/app && npx eas-cli@latest build --platform ios --profile production
```

## Upgrading from v1

v2 is a rewrite with a new database schema (households, price history). It uses a fresh database file; v1 data (which was mostly sample data) isn't migrated.

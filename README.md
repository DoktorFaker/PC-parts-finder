# LT PC Deals

Finds the cheapest **used** PC parts in Lithuania (GPUs, CPUs, RAM, SSDs, hard drives, power supplies,
motherboards, cases, cooling) and compares them with **new** shop prices.
For every card it estimates FPS in 22 popular games at 1080p / 1440p / 4K, and it advises which
CPUs, GPUs, motherboards and power supplies fit together. English and Polish, prices in EUR.
Works in any browser and can be installed on Android and iPhone ("Add to Home Screen").

## Sources

| Site | What | How |
|---|---|---|
| [skelbiu.lt](https://www.skelbiu.lt) | Used offers, only from [Kompiuterių komponentai → Stacionariems kompiuteriams](https://www.skelbiu.lt/skelbimai/kompiuterija/kompiuteriu-komponentai/stacionariems-kompiuteriams/) | Mobile search pages (up to 2 pages per part), HTML |
| [skelbiu.lt consoles](https://www.skelbiu.lt/skelbimai/kompiuterija/kompiuteriai/zaidimu-kompiuteriai/) | Used consoles | Category pages, newest first |
| [kaina24.lt](https://www.kaina24.lt) | New prices (cheapest shop) | Search pages: `.product-item`, shop category tag |
| [kainos.lt](https://www.kainos.lt) | New prices (many shops) | Search pages: JSON-LD ItemList |

Not used: **varle.lt** and **skytech.lt** answer HTTP 403 to requests from Cloudflare Workers (their parsers are kept in
`src/scrapers/`), **pigu.lt** (Cloudflare bot check), **Facebook Marketplace** (needs login).
kaina24.lt and kainos.lt are also behind Cloudflare; kaina24 showed a "Just a moment" check after ~10 quick searches
from a normal browser, so if they block Workers too, `/api/status` shows it in `lastRun.errors`.

- **Deep crawl**: besides keyword searches, every run reads 8 more pages of the whole skelbiu category,
  walking through all ~123 pages about every 4 hours, so listings with odd titles ("Parduodu", "3060ti") are found too.
  When a title doesn't name the model, the description snippet is used. Searches also try joined/split spellings
  ("rtx3060ti" and "rtx 3060 ti"), and the search box looks in descriptions as well as titles.
- **Home page = Latest**: a big search box, then the newest offers. Opening the site and the Refresh button
  read skelbiu's newest listings right away (limited to once a minute). Besides that,
  every 15 minutes the newest 2 pages of the skelbiu category (sorted newest first, `orderBy=0`) are read,
  and each listing is sorted into a type by its title (`src/lib/categorize.ts`).
- **Offers open inside the site**: photos, full description, condition, city, views, price compared with the typical
  used and cheapest new price, and the cheapest similar offers. A button still opens the original on skelbiu.lt.
- **Latest filters**: part type, words, min/max price, city, newest/cheapest, and "group by part type".
- **Prices**: GPUs and CPUs by model; RAM, SSDs and HDDs grouped by type and size (`src/data/storage.ts`), compared per GB.
- **Search** (also the box in the header): first shows matching offers already collected, then searches the three sites live.

### How listings are cleaned

Each title is matched to a known part (`src/lib/match.ts`): "RTX3060TI" → RTX 3060 Ti, "i5-12400F" → Core i5-12400F.
Listings are hidden from prices and deals (still visible with "Show hidden offers") when they are:
buying/swap posts ("Perku", "Ieškau", "Keičiu", "Supirkimas"), whole PCs/laptops, several parts in one post,
the wrong category, or priced far from the typical used price (under 40% or over 250% of the median).

## Performance data: estimates

There is no free API with game FPS. The numbers here come from built-in tables you can edit:

- `src/data/gpus.ts`: GPU performance index (RTX 3060 = 100), VRAM, power
- `src/data/cpus.ts`: CPU gaming index (Ryzen 5 5600X = 100), socket, memory type
- `src/data/games.ts`: per-game FPS reference points

They're rounded from public review averages, and the site labels them as estimates.
A paid source like the HowManyFPS API could replace them later.

## Stack

- One **Cloudflare Worker** (`src/index.ts`): serves the website from `public/` (Static Assets) plus a JSON API under `/api/*`
- **D1** (SQLite) database for listings (`schema.sql`)
- **Cron trigger** every 15 minutes reads the newest listings and scrapes the next 7 tracked parts, so all ~145 refresh about every 5 hours
  and each run stays under the free plan's 50 outgoing requests
- Frontend: plain HTML/CSS/JS, no build step, installable PWA

### API

| Endpoint | |
|---|---|
| `GET /api/deals?cat=gpu\|cpu&max=300&city=Vilnius&sort=value\|price\|discount\|newest` | Cheapest clean used offers |
| `GET /api/parts?cat=gpu\|cpu\|ram\|ssd\|hdd` | Every part with used/new min price, saving, value |
| `GET /api/part/:id?cpu=r5-5600&preset=high` | Offers, FPS table and pairing advice for one part |
| `GET /api/build?cpu=..&gpu=..&preset=..` | Compatibility, bottleneck, PSU, FPS |
| `GET /api/latest?type=psu&q=750w&max=100&sort=price` | Newest (or cheapest) used listings of any type |
| `POST /api/refresh` | Read the newest skelbiu listings now (at most once a minute for everyone) |
| `GET /api/offer?id=skelbiu:88521898` | One skelbiu offer with photos, full description, condition, views (read live, cached 30 min) |
| `GET /api/live?q=ddr4+16gb` | Live search on all sources (cached 30 min) |
| `GET /api/status` | Last scrape run, counts, whether email alerts are on |
| `POST /api/alerts` `{email, type, partId, q, min, max, city, lang}` | Save an email alert (new addresses get a confirmation email) |
| `GET /api/alerts/confirm?token=` | Confirmation link from the email |
| `GET /api/alerts?token=` / `DELETE /api/alerts?token=&id=` | List / delete the alerts of that address |
| `POST /api/admin/scrape?size=10` | Run a scrape batch now (`Authorization: Bearer <ADMIN_TOKEN>`) |

## Run locally

```bash
npm install
npm run db:init:local
npx tsx scripts/make-demo-seed.ts   # FAKE demo listings, only for trying the UI
npm run db:seed:local
npm run dev                          # http://localhost:8787
npm test
```

## Deploy to Cloudflare

```bash
npx wrangler login
npx wrangler d1 create lt-pc-deals          # copy the database_id into wrangler.toml
npx wrangler secret put ADMIN_TOKEN         # any long random string
npm run deploy
# fill the database right away instead of waiting for the cron:
curl -X POST -H "Authorization: Bearer <ADMIN_TOKEN>" "https://<your-worker>.workers.dev/api/admin/scrape?size=10"
```

The Worker creates its tables on first use. Don't load the demo seed into the remote database.

## Crawling from GitHub Actions

skelbiu.lt, kaina24.lt and kainos.lt answer HTTP 403 to requests from Cloudflare Workers. So
`SCRAPE_FROM_WORKER = "0"` and a GitHub Actions job (`.github/workflows/crawl.yml`, every 30 min)
runs `scripts/crawl.ts` instead. Each run reads:

- the newest 3 pages plus the next 25 pages of the skelbiu PC parts category;
- the newest 3 pages plus the next 20 pages of the skelbiu consoles section;
- kaina24/kainos prices for the next 20 parts.

It pauses ~1 s between pages and posts each page to `POST /api/admin/ingest`
(`Authorization: Bearer <ADMIN_TOKEN>`). Classification stays in the Worker. Cursors are stored in the
site's database (`GET /api/admin/state`). The Worker cron still checks email alerts and prunes old offers.

Setup: put the same random string in the Worker secret `ADMIN_TOKEN` and in the GitHub repository
secret `ADMIN_TOKEN`. Optionally set the repository variable `SITE_URL` if the Worker URL changes.

## Consoles and offer age

Besides PC parts, the cron also reads skelbiu's consoles section
(`/skelbimai/kompiuterija/kompiuteriai/zaidimu-kompiuteriai/`, ~2,600 ads, roughly a week of ads):
page 1 every run plus `CONSOLE_PAGES_PER_RUN` deeper pages. Listings are sorted by model
(PS5, PS4, Xbox Series, Switch, Steam Deck, retro, accessories). skelbiu's "prieš 2 val." /
"gruodžio 09 d." is stored as `posted_at`, so the Latest feed sorts by real posting time and
can be limited to today / 3 days / 1 week (default) / 1 month / any time (`/api/latest?days=7&type=console&model=ps5`).

## Import offers from a file

The Latest page has an **Import file** button, and you can also drop files onto that page. It reads files you saved yourself:

- a skelbiu results page saved with Ctrl+S (`.html`);
- page text you copied, or your own list with one offer per line, as `title | 120 € | Kaunas | link` (`.txt`);
- a list of offers with `title`, `price`, `city` and `url` fields (`.json`).

Everything happens in the browser (`public/import.js`: FileReader + DOMParser, which never runs the page's scripts or loads its pictures). Nothing is fetched and nothing is uploaded. The offers are kept in this device's localStorage and are mixed into the Latest list, using the same filters. **Remove imported** deletes them.

### Synced offers for every device (KV)

Your desktop app can store its offers on the site, so a phone or tablet sees them even when the PC is off.

- `POST /api/offers` with `Authorization: Bearer <SYNC_SECRET>` and a JSON array of `{ id, source, title, price, city, url }` replaces the list in the KV namespace `OFFERS_KV` (key `latest_offers`). It answers `{ "ok": true, "count": n }`. Each offer is cleaned on the way in: text is trimmed, prices are made numbers, and non-http links are dropped. Up to 5,000 offers.
- `GET /api/offers` returns that array, or `[]` if there is none.
- Every page load fetches `/api/offers` and shows the offers on Latest with a "☁ synced" tag and the price comparison. When the list hasn't changed since the last visit, the stored copy is used.
- Setup: the namespace already exists, and its id is in `wrangler.toml`. Set the secret once with `npx wrangler secret put SYNC_SECRET`, or in Dashboard → Worker → Settings → Variables and Secrets.

Example: `curl -X POST https://<site>/api/offers -H "Authorization: Bearer $SYNC_SECRET" -H "content-type: application/json" --data @offers.json`

### Desktop Search Bridge

**🗂 Search My Categories** sits next to the search boxes: in the header, on Latest and on the Search page. It calls `http://localhost:8765/search?q=…` on your own computer and waits as long as needed, since a deep search takes 30–90 s. While it waits, a panel shows a spinner, a seconds counter and a Cancel button. The bridge returns `{ id, source, title, price, city, url }` items, which are merged like any import. Latest then opens filtered to the same words, at any age.

### Sync offers from your computer

The header has **Load Last Sync**, which reads `http://localhost:8765/offers.json`: an array of `{ id, source, title, price, city, url }`. Next to it is **Upload offers.json**, which picks the same file by hand. Both add the offers the same way as Import file.

- **Running the helper:** `python scripts/serve-offers.py <folder with offers.json>` serves the folder with the headers a browser needs to let the site read it. Chrome may ask once whether the site may reach your local network: answer Allow.
- **Price comparison:** after an import the site sends only the titles and prices to its own `/api/compare`, which matches them to known parts and returns "vs new" / "vs typical used". The offers themselves stay in the browser.
- **The Posted filter:** imported offers are hidden by it only when you pick an age yourself.

## Email alerts

People can save an alert (part type, model, words, price range, city) on `#/alerts`, from the
"Email me new matches" button in the Latest filters, or from any part page. A separate cron
(`5,20,35,50 * * * *`, 5 minutes after each scrape) emails each confirmed alert one digest with
the used offers first seen since its last check. New addresses must click a confirmation link
first; every email links to a page where the alerts can be deleted.

Alerts stay off until email sending is set up. The easiest way is a free [Resend](https://resend.com)
account (100 emails/day):

```bash
npx wrangler secret put RESEND_API_KEY      # paste the API key from resend.com
```

Without your own domain, Resend's test sender `onboarding@resend.dev` only delivers to the email
address of the Resend account itself. That is fine for personal use. To email anyone, verify a
domain in Resend and set `ALERT_FROM = "LT PC Deals <alerts@your-domain>"` under `[vars]`.
Alternatively use a Cloudflare `[[send_email]]` binding named `EMAIL` (see wrangler.toml).

## Known limits / next steps

- Shops sometimes block requests from Cloudflare's servers. `GET /api/status` shows per-source errors.
  If a source is blocked, run the scrapers from a GitHub Action instead and write to D1 through the Cloudflare API.
- Prices still group memory variants. The RTX 3060, 4060 Ti and 5060 Ti pages show both
  capacities and identify the one used for FPS estimates. Before comparing two offers,
  ask for the full model number on the card. For example, in the
  [Lithuanian catalogue results for `GV-N506TWF2OC`](https://priceinfo.lt/search?q=GV-N506TWF2OC),
  `-8GD` and `-16GD` identify 8 GB and 16 GB versions of the same RTX 5060 Ti series.
- More used sources could be added (alio.lt, Vinted for some parts).
- Parsers depend on each site's HTML; tests in `test/` use saved snippets of each site's markup.

import { GPUS, GPU_BY_ID, gpuQuery } from "./data/gpus";
import { CPUS, CPU_BY_ID, cpuQuery } from "./data/cpus";
import { commonFlags, isWholeSystem, matchTitle, normalize, type AnyCategory } from "./lib/match";
import { detectType, type PartType } from "./lib/categorize";
import { SPEC_BY_ID, SPEC_PARTS, matchSpec } from "./data/storage";
import type { RawListing } from "./scrapers/common";
import { VINTED_PAGES, fetchVintedPage } from "./scrapers/vinted";
import { CONSOLE_CATEGORY, PAGE_SIZE, fetchLatestPage, parsePostedAge, searchSkelbiu } from "./scrapers/skelbiu";
import { CONSOLE_BY_ID, classifyConsole } from "./data/consoles";
import { searchVarle } from "./scrapers/varle";
import { searchSkytech } from "./scrapers/skytech";
import { searchKaina24 } from "./scrapers/kaina24";
import { searchKainos } from "./scrapers/kainos";
import { ALERT_SCHEMA } from "./alerts";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  SCRAPE_BATCH_SIZE?: string;
  DEEP_PAGES_PER_RUN?: string;
  CONSOLE_PAGES_PER_RUN?: string;
  /** "0": the Worker doesn't read skelbiu / shops itself (they block Cloudflare); a GitHub job sends offers instead. */
  SCRAPE_FROM_WORKER?: string;
  ADMIN_TOKEN?: string;
  /** Offers synced from the desktop bridge (POST /api/offers with Bearer SYNC_SECRET). */
  OFFERS_KV?: KVNamespace;
  SYNC_SECRET?: string;
  /** Email alerts: a Resend API key (secret), or a Cloudflare send_email binding. */
  RESEND_API_KEY?: string;
  ALERT_FROM?: string;
  EMAIL?: { send(m: { from: string; to: string; subject: string; html: string }): Promise<unknown> };
}

export interface Job {
  category: AnyCategory;
  partId: string;
  query: string;
}

export function allJobs(): Job[] {
  return [
    ...GPUS.map((g) => ({ category: "gpu" as const, partId: g.id, query: gpuQuery(g) })),
    ...CPUS.map((c) => ({ category: "cpu" as const, partId: c.id, query: cpuQuery(c) })),
    ...SPEC_PARTS.map((p) => ({ category: p.category, partId: p.id, query: p.query })),
  ];
}

export interface Classified extends RawListing {
  category: PartType;
  partId: string | null;
  flags: string[];
}

/** Match a raw listing to a part and decide whether it is clean enough for stats. */
/** varle.lt URL path that holds each kind of part. */
const VARLE_PATH: Record<AnyCategory, string> = {
  gpu: "/vaizdo-plokstes/",
  cpu: "/procesoriai/",
  ram: "/atmintys-ram/",
  ssd: "/kietieji-diskai/",
  hdd: "/kietieji-diskai/",
};

/** kaina24 tag / kainos path words for each kind of part. */
const SHOP_CATEGORY: Record<AnyCategory, RegExp> = {
  gpu: /vaizdo plokst/,
  cpu: /procesori/,
  ram: /ram atmint|operatyv/,
  ssd: /^(?!.*isorin).*(m 2 laikmen|m\.2 laikmen|ssd|kietieji diskai|vidines)/,
  hdd: /^(?!.*isorin).*(kietieji diskai|hdd|vidines)/,
};
const ACCESSORY_FOR_PART = /\b(ausintuv\w*|ventiliator\w*|vandens blok\w*|water ?block|cooler|fan|fans|backplate|laikikl\w*|kabel\w*|stovas)\b/;

export function classify(raw: RawListing, category: AnyCategory): Classified {
  const m = category === "gpu" || category === "cpu" ? matchTitle(raw.title, category) : matchSpec(raw.title, category);
  const flags = [...new Set([...m.flags, ...commonFlags(raw.title)])];
  if (raw.price === null) flags.push("no-price");
  if (!flags.includes("system") && isWholeSystem(raw.title, raw.url)) flags.push("system");
  // varle.lt URLs carry the shop category; skip PCs/laptops/coolers that mention the part.
  if (raw.source === "varle" && !flags.includes("other-category")) {
    if (!raw.url.includes(VARLE_PATH[category])) flags.push("other-category");
  }
  // Price-comparison sites: trust their shop category when they give one.
  if (raw.shopCategory !== undefined && !flags.includes("other-category") && !SHOP_CATEGORY[category].test(normalize(raw.shopCategory)))
    flags.push("other-category");
  // Coolers / water blocks / fans "for RTX 3070" are not the card.
  if (raw.kind === "new" && (category === "gpu" || category === "cpu") && ACCESSORY_FOR_PART.test(normalize(raw.title)) && !flags.includes("other-category"))
    flags.push("other-category");
  return { ...raw, category, partId: m.part?.id ?? null, flags };
}

const SOURCES: Array<{ name: RawListing["source"]; run: (q: string) => Promise<RawListing[]> }> = [
  // skelbiu is not searched per part any more: the category crawl reads every page anyway,
  // and fewer requests keep skelbiu from blocking us (it answered HTTP 403 after heavy use).
  // varle.lt and skytech.lt answer HTTP 403 to Cloudflare Workers, so new prices come
  // from two price-comparison sites instead (they list varle, skytech and many more shops).
  { name: "kaina24", run: searchKaina24 },
  { name: "kainos", run: searchKainos },
];
/** Kept for reference / local use; blocked from Cloudflare (HTTP 403). */
export const BLOCKED_SOURCES = { varle: searchVarle, skytech: searchSkytech };

export async function scrapeJob(job: Job) {
  const errors: string[] = [];
  const results = await Promise.all(
    SOURCES.map(async (s) => {
      try {
        return { source: s.name, ok: true, items: await s.run(job.query) };
      } catch (e) {
        errors.push(`${s.name}: ${(e as Error).message}`);
        return { source: s.name, ok: false, items: [] as RawListing[] };
      }
    }),
  );
  const listings = results
    .flatMap((r) => r.items)
    .map((r) => classify(r, job.category))
    // Keep only listings about the part we searched for.
    .filter((l) => l.partId === job.partId);
  const okSources = results.filter((r) => r.ok).map((r) => r.source);
  return { listings, okSources, errors };
}

export async function saveJob(db: D1Database, job: Job, listings: Classified[], okSources: string[], now: number) {
  const stmts: D1PreparedStatement[] = [];
  const upsert = db.prepare(
    `INSERT INTO listings (id, source, kind, category, part_id, title, price, city, url, image, posted, in_stock, flags, first_seen, last_seen, details, posted_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14, ?15, ?16)
     ON CONFLICT(id) DO UPDATE SET kind=?3, category=?4, part_id=?5, title=?6, price=?7, city=?8, url=?9, image=?10,
       posted=?11, in_stock=?12, flags=?13, last_seen=?14, details=COALESCE(?15, details),
       posted_at=COALESCE(?16, posted_at)`,
  );
  for (const l of listings) {
    if (l.price === null) continue;
    stmts.push(
      upsert.bind(
        `${l.source}:${l.sourceId}`, l.source, l.kind, l.category, l.partId, l.title, l.price,
        l.city ?? null, l.url, l.image ?? null, l.posted ?? null, l.inStock === false ? 0 : 1,
        l.flags.join(","), now, l.details ?? null, parsePostedAge(l.posted, now),
      ),
    );
  }
  // Shop listings for this part that a working shop no longer shows are gone.
  // skelbiu listings are kept: the full-category crawl revisits them and old ones expire.
  for (const src of okSources.filter((x) => x !== "skelbiu")) {
    stmts.push(
      db.prepare(`DELETE FROM listings WHERE part_id = ?1 AND source = ?2 AND last_seen < ?3`).bind(job.partId, src, now),
    );
  }
  if (stmts.length) await db.batch(stmts);
  await flagOutliers(db, job.partId);
}

/**
 * Mark used prices far from the median as outliers: a 40 EUR "RTX 3060"
 * is almost always a different card, a broken one, or a typo.
 */
export async function flagOutliers(db: D1Database, partId: string) {
  const { results } = await db
    .prepare(`SELECT id, price, flags FROM listings WHERE part_id = ?1 AND kind = 'used'`)
    .bind(partId)
    .all<{ id: string; price: number; flags: string }>();
  const clean = results.filter((r) => !r.flags.split(",").some((f) => f && f !== "outlier"));
  if (clean.length < 3) return;
  const med = median(clean.map((r) => r.price));
  const stmts = clean.map((r) => {
    const out = r.price < med * 0.4 || r.price > med * 2.5;
    const others = r.flags.split(",").filter((f) => f && f !== "outlier");
    const flags = out ? [...others, "outlier"] : others;
    return db.prepare(`UPDATE listings SET flags = ?1 WHERE id = ?2`).bind(flags.join(","), r.id);
  });
  await db.batch(stmts);
}

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Tables are created on first use, so a fresh D1 database needs no manual setup.
// Keep in sync with schema.sql.
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS listings (id TEXT PRIMARY KEY, source TEXT NOT NULL, kind TEXT NOT NULL, category TEXT NOT NULL,
    part_id TEXT, title TEXT NOT NULL, price REAL NOT NULL, city TEXT, url TEXT NOT NULL, image TEXT, posted TEXT,
    in_stock INTEGER NOT NULL DEFAULT 1, flags TEXT NOT NULL DEFAULT '', first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL,
    details TEXT, posted_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS idx_listings_part ON listings(part_id, kind, price)`,
  `CREATE INDEX IF NOT EXISTS idx_listings_seen ON listings(last_seen)`,
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  ...ALERT_SCHEMA,
];
let schemaReady: Promise<unknown> | null = null;
export function ensureSchema(db: D1Database) {
  schemaReady ??= db
    .batch(SCHEMA.map((q) => db.prepare(q)))
    // Databases created before the "details" column existed: add it (fails harmlessly if present).
    .then(() => db.prepare(`ALTER TABLE listings ADD COLUMN details TEXT`).run().catch(() => null))
    .then(() => db.prepare(`ALTER TABLE listings ADD COLUMN posted_at INTEGER`).run().catch(() => null))
    .then(() => db.prepare(`CREATE INDEX IF NOT EXISTS idx_listings_posted ON listings(category, posted_at)`).run().catch(() => null))
    .catch((e) => {
    schemaReady = null;
    throw e;
  });
  return schemaReady;
}

async function getMeta(db: D1Database, key: string): Promise<string | null> {
  const row = await db.prepare(`SELECT value FROM meta WHERE key = ?1`).bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

export async function setMeta(db: D1Database, key: string, value: string) {
  await db
    .prepare(`INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2`)
    .bind(key, value)
    .run();
}

const TRACKED = new Set<PartType>(["gpu", "cpu", "ram", "ssd", "hdd"]);

/** Classify a listing whose type we don't know yet (from the "latest" crawl). */
export function classifyAny(raw: RawListing): Classified {
  const type = detectType(raw.title);
  // The title names the type but not the model ("Parduodu vaizdo plokštę"): look in the description.
  const withDetails = (cat: AnyCategory): Classified => {
    const c = classify({ ...raw, title: `${raw.title} ${raw.details}` }, cat);
    // A description often lists other parts; only trust a single clear match.
    const partId = c.flags.includes("multi") ? null : c.partId;
    return { ...c, title: raw.title, partId, flags: c.flags.filter((f) => f !== "multi") };
  };
  if (TRACKED.has(type)) {
    const c = classify(raw, type as AnyCategory);
    return c.partId || !raw.details ? c : withDetails(type as AnyCategory);
  }
  // Title says nothing useful ("Parduodu", "Vaizdo plokštė"): try the description too.
  if (type === "other" && raw.details) {
    const t2 = detectType(raw.details);
    if (TRACKED.has(t2)) return withDetails(t2 as AnyCategory);
    if (t2 !== "other") {
      const flags = commonFlags(raw.title);
      if (raw.price === null) flags.push("no-price");
      return { ...raw, category: t2, partId: null, flags };
    }
  }
  const flags = commonFlags(raw.title);
  if (raw.price === null) flags.push("no-price");
  return { ...raw, category: type, partId: null, flags };
}

/** Save listings found by crawling the skelbiu category (type detected from the title). */
export async function saveCrawled(db: D1Database, items: Classified[], now: number) {
  const upsert = db.prepare(
    `INSERT INTO listings (id, source, kind, category, part_id, title, price, city, url, image, posted, in_stock, flags, first_seen, last_seen, details, posted_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1, ?12, ?13, ?13, ?14, ?15)
     ON CONFLICT(id) DO UPDATE SET price=?7, title=?6, posted=?11, image=?10, last_seen=?13, details=COALESCE(?14, details),
       posted_at=COALESCE(?15, posted_at),
       category=CASE WHEN part_id IS NULL THEN ?4 ELSE category END,
       part_id=COALESCE(part_id, ?5),
       flags=CASE WHEN part_id IS NULL THEN ?12 ELSE flags END`,
  );
  const stmts = items
    .filter((l) => l.price !== null)
    .map((l) =>
      upsert.bind(`${l.source}:${l.sourceId}`, l.source, l.kind, l.category, l.partId, l.title, l.price, l.city ?? null,
        l.url, l.image ?? null, l.posted ?? null, l.flags.join(","), now, l.details ?? null, l.postedAt ?? parsePostedAge(l.posted, now)),
    );
  // D1 batches are limited in size; 50 rows per batch is safe.
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  return stmts.length;
}

/** Read the newest listings of the whole skelbiu desktop-components category. */
export async function crawlLatest(db: D1Database, pages: number, now: number) {
  const items: Classified[] = [];
  for (let p = 1; p <= pages; p++) items.push(...(await fetchLatestPage(p)).map(classifyAny));
  return saveCrawled(db, items, now);
}

/** First page of the deep crawl: pages before it are read every run by crawlLatest. */
const DEEP_START = 3;
const DEEP_MAX_PAGE = 400;

/**
 * Walk through EVERY page of the skelbiu category, a few pages per run, so
 * listings that keyword search misses ("Parduodu vaizdo plokštę", odd spellings)
 * are found too. A full pass of ~123 pages (8 per run) takes about 4 hours.
 */
export async function crawlDeep(db: D1Database, pages: number, now: number) {
  let page = parseInt((await getMeta(db, "deep_page")) ?? String(DEEP_START), 10) || DEEP_START;
  const items: Classified[] = [];
  let pagesRead = 0;
  for (let i = 0; i < pages; i++) {
    const found = await fetchLatestPage(page);
    pagesRead++;
    items.push(...found.map(classifyAny));
    if (found.length < PAGE_SIZE || page >= DEEP_MAX_PAGE) {
      page = DEEP_START; // reached the last page: start a new pass
      await setMeta(db, "deep_last_pass", String(now));
      break;
    }
    page++;
  }
  await setMeta(db, "deep_page", String(page));
  return { saved: await saveCrawled(db, items, now), pagesRead, nextPage: page };
}

/** A listing from skelbiu's consoles section: always category "console", model from the title. */
export function classifyConsoleListing(raw: RawListing): Classified {
  const c = classifyConsole(raw.title);
  // "su dėže" (with its box) is normal for consoles, so only broken ones count as junk here.
  const broken = /\b(sugedus\w*|neveikian\w*|broken|for parts|dalims|daliai)\b/.test(normalize(raw.title));
  const flags = [...new Set([...commonFlags(raw.title).filter((f) => f === "wanted"), ...c.flags, ...(broken ? ["junk"] : [])])];
  if (raw.price === null) flags.push("no-price");
  // Only real consoles go under "console"; games, controllers and other extras get their own category.
  // A modern console for under €30 is a game, a pad or a manual, not the console.
  const cheap = raw.price !== null && raw.price < 30 && c.partId !== "retro";
  if (c.accessory || cheap) return { ...raw, category: "game", partId: null, flags: flags.filter((f) => f !== "junk") };
  return { ...raw, category: "console", partId: c.partId, flags };
}

/**
 * Once: sort listings already saved as consoles again, so games and accessories
 * move to their own category (bump RECLASS to run it again after a rule change).
 */
const RECLASS = "console-v4";
export async function reclassifyConsoles(db: D1Database) {
  if ((await getMeta(db, "reclass")) === RECLASS) return 0;
  const { results } = await db
    .prepare(`SELECT id, source, title, price, url FROM listings WHERE category IN ('console', 'game')`)
    .all<{ id: string; source: string; title: string; price: number | null; url: string }>();
  const stmts = results.map((r) => {
    const c = classifyConsoleListing({ source: r.source as RawListing["source"], sourceId: "", kind: "used", title: r.title, price: r.price, url: r.url });
    return db.prepare(`UPDATE listings SET category = ?2, part_id = ?3, flags = ?4 WHERE id = ?1`).bind(r.id, c.category, c.partId, c.flags.join(","));
  });
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  await setMeta(db, "reclass", RECLASS);
  return stmts.length;
}

const CONSOLE_DEEP_START = 2;
/**
 * Consoles section (~2,600 ads, about a week of ads): page 1 every run, plus a few
 * deeper pages per run walking through the whole section.
 */
export async function crawlConsoles(db: D1Database, deepPages: number, now: number) {
  const items: Classified[] = (await fetchLatestPage(1, CONSOLE_CATEGORY)).map(classifyConsoleListing);
  let page = parseInt((await getMeta(db, "console_page")) ?? "", 10) || CONSOLE_DEEP_START;
  for (let i = 0; i < deepPages; i++) {
    const found = await fetchLatestPage(page, CONSOLE_CATEGORY);
    items.push(...found.map(classifyConsoleListing));
    if (found.length < PAGE_SIZE || page >= DEEP_MAX_PAGE) {
      page = CONSOLE_DEEP_START;
      break;
    }
    page++;
  }
  await setMeta(db, "console_page", String(page));
  return { saved: await saveCrawled(db, items, now), nextPage: page };
}

/** Second cron: consoles crawl in its own invocation (own request / CPU / D1 budget). */
/**
 * Vinted LT/PL, twice a day (04:00 and 16:00 UTC, i.e. 06:00 and 18:00 in Vilnius in winter),
 * plus once right after this is first deployed so the result shows in /api/status.
 */
/** Vinted is read at most this often, however many times the site is opened. */
export const VINTED_MIN_GAP = 30 * 60;

export async function runVinted(env: Env, now = Math.floor(Date.now() / 1000), onDemand = false) {
  await ensureSchema(env.DB);
  const d = new Date(now * 1000);
  const last = parseInt((await getMeta(env.DB, "vinted_last")) ?? "0", 10) || 0;
  // While the first runs read nothing, try again (at most 3 times, 15 min apart) so a fix can be checked.
  const prev = JSON.parse((await getMeta(env.DB, "vinted_run")) ?? "null") as { found?: number } | null;
  const retries = parseInt((await getMeta(env.DB, "vinted_retries")) ?? "0", 10) || 0;
  const retry = prev?.found === 0 && retries < 3 && now - last >= 600;
  const due = onDemand
    ? now - last >= VINTED_MIN_GAP
    : ([4, 16].includes(d.getUTCHours()) && d.getUTCMinutes() < 15 && now - last >= 3600) || last === 0 || retry;
  if (!due) return null;
  if (retry) await setMeta(env.DB, "vinted_retries", String(retries + 1));
  await setMeta(env.DB, "vinted_last", String(now));
  const errors: string[] = [];
  const items: Classified[] = [];
  const refused = new Set<string>();
  for (const [country, path] of VINTED_PAGES) {
    if (refused.has(country)) continue;
    // A short pause between pages, so the requests don't arrive as a burst.
    if (items.length || errors.length) await new Promise((r) => setTimeout(r, 3000));
    try {
      const raw = (await fetchVintedPage(country, path)).map((r) => ({ ...r, postedAt: now }));
      items.push(...raw.map((r) => (path.includes("3002") ? classifyConsoleListing(r) : classifyAny(r))));
    } catch (e) {
      const msg = (e as Error).message;
      errors.push(msg);
      // Vinted asked us to slow down or refused: leave that country alone until the next run.
      if (/HTTP (403|429)|bot check/.test(msg)) refused.add(country);
    }
  }
  const saved = items.length ? await saveCrawled(env.DB, items, now) : 0;
  const result = { at: now, saved, found: items.length, errors };
  await setMeta(env.DB, "vinted_run", JSON.stringify(result));
  return result;
}

export async function runConsoles(env: Env) {
  await ensureSchema(env.DB);
  await reclassifyConsoles(env.DB);
  if (env.SCRAPE_FROM_WORKER === "0") return { at: Math.floor(Date.now() / 1000), error: "skipped: offers come from the GitHub job" };
  const now = Math.floor(Date.now() / 1000);
  let result: { at: number; saved?: number; nextPage?: number; error?: string };
  const pause = await blockedUntil(env.DB, "skelbiu");
  if (now < pause) result = { at: now, error: `skelbiu paused until ${new Date(pause * 1000).toISOString()}` };
  else
    try {
      const r = await crawlConsoles(env.DB, parseInt(env.CONSOLE_PAGES_PER_RUN ?? "2", 10) || 2, now);
      result = { at: now, saved: r.saved, nextPage: r.nextPage };
    } catch (e) {
      result = { at: now, error: (e as Error).message };
      await noteBlock(env.DB, "skelbiu", now, (e as Error).message);
    }
  await setMeta(env.DB, "console_run", JSON.stringify(result));
  return result;
}

export function consoleById(id: string) {
  return CONSOLE_BY_ID.get(id) ?? null;
}

/** Forget listings nobody has seen for 2 days (sold or removed). */
export async function pruneOld(db: D1Database, now: number) {
  await db.prepare(`DELETE FROM listings WHERE last_seen < ?1`).bind(now - 2 * 86400).run();
}

/** Scrape the next batch of parts (rotating through all of them over several runs). */
/** After skelbiu / the shops answer 403/429, leave them alone for a while. */
const BLOCK_PAUSE = 3600;
export async function blockedUntil(db: D1Database, key: "skelbiu" | "shops"): Promise<number> {
  return parseInt((await getMeta(db, `blocked_${key}`)) ?? "0", 10) || 0;
}
export async function noteBlock(db: D1Database, key: "skelbiu" | "shops", now: number, message: string) {
  if (/HTTP (403|429)|bot check/.test(message)) await setMeta(db, `blocked_${key}`, String(now + BLOCK_PAUSE));
}

export async function runBatch(env: Env, size?: number) {
  await ensureSchema(env.DB);
  if (env.SCRAPE_FROM_WORKER === "0" && size === undefined) {
    await pruneOld(env.DB, Math.floor(Date.now() / 1000));
    return { parts: [] as string[], saved: 0, errors: ["skipped: offers come from the GitHub job"] };
  }
  const jobs = allJobs();
  const n = size ?? Math.max(1, parseInt(env.SCRAPE_BATCH_SIZE ?? "12", 10));
  const cursor = parseInt((await getMeta(env.DB, "cursor")) ?? "0", 10) % jobs.length;
  const batch = Array.from({ length: Math.min(n, jobs.length) }, (_, i) => jobs[(cursor + i) % jobs.length]);
  const now = Math.floor(Date.now() / 1000);
  const errors: string[] = [];
  let saved = 0;
  let deep: Awaited<ReturnType<typeof crawlDeep>> | null = null;
  const skelbiuPause = await blockedUntil(env.DB, "skelbiu");
  if (now < skelbiuPause) errors.push(`skelbiu paused until ${new Date(skelbiuPause * 1000).toISOString()} (it answered 403)`);
  else {
    try {
      saved += await crawlLatest(env.DB, 1, now);
      deep = await crawlDeep(env.DB, parseInt(env.DEEP_PAGES_PER_RUN ?? "3", 10) || 3, now);
      saved += deep.saved;
    } catch (e) {
      errors.push(`skelbiu: ${(e as Error).message}`);
      await noteBlock(env.DB, "skelbiu", now, (e as Error).message);
    }
  }
  const shopsPause = await blockedUntil(env.DB, "shops");
  if (now < shopsPause) errors.push(`shops paused until ${new Date(shopsPause * 1000).toISOString()} (they answered 403)`);
  else
    for (const job of batch) {
      const r = await scrapeJob(job);
      errors.push(...r.errors.map((e) => `${job.partId} ${e}`));
      await saveJob(env.DB, job, r.listings, r.okSources, now);
      saved += r.listings.length;
      // Every shop refused: stop for now instead of hammering them.
      if (!r.okSources.length && r.errors.length) {
        await noteBlock(env.DB, "shops", now, r.errors.join(" "));
        break;
      }
    }
  await pruneOld(env.DB, now);
  await setMeta(env.DB, "cursor", String((cursor + batch.length) % jobs.length));
  await setMeta(env.DB, "last_run", JSON.stringify({ at: now, parts: batch.map((b) => b.partId), deepNextPage: deep?.nextPage, saved, errors: errors.slice(0, 20) }));
  return { parts: batch.map((b) => b.partId), saved, errors };
}

export function partById(id: string) {
  return GPU_BY_ID.get(id) ?? CPU_BY_ID.get(id) ?? SPEC_BY_ID.get(id) ?? null;
}

export { getMeta };

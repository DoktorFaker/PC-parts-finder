import { GPUS, GPU_BY_ID, gpuQuery } from "./data/gpus";
import { CPUS, CPU_BY_ID, cpuQuery } from "./data/cpus";
import { commonFlags, isWholeSystem, matchTitle, type AnyCategory } from "./lib/match";
import { detectType, type PartType } from "./lib/categorize";
import { SPEC_BY_ID, SPEC_PARTS, matchSpec } from "./data/storage";
import type { RawListing } from "./scrapers/common";
import { fetchLatestPage, searchSkelbiu } from "./scrapers/skelbiu";
import { searchVarle } from "./scrapers/varle";
import { searchSkytech } from "./scrapers/skytech";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  SCRAPE_BATCH_SIZE?: string;
  ADMIN_TOKEN?: string;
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

export function classify(raw: RawListing, category: AnyCategory): Classified {
  const m = category === "gpu" || category === "cpu" ? matchTitle(raw.title, category) : matchSpec(raw.title, category);
  const flags = [...new Set([...m.flags, ...commonFlags(raw.title)])];
  if (raw.price === null) flags.push("no-price");
  if (!flags.includes("system") && isWholeSystem(raw.title, raw.url)) flags.push("system");
  // varle.lt URLs carry the shop category; skip PCs/laptops/coolers that mention the part.
  if (raw.source === "varle" && !flags.includes("other-category")) {
    if (!raw.url.includes(VARLE_PATH[category])) flags.push("other-category");
  }
  return { ...raw, category, partId: m.part?.id ?? null, flags };
}

const SOURCES: Array<{ name: RawListing["source"]; run: (q: string) => Promise<RawListing[]> }> = [
  { name: "skelbiu", run: (q) => searchSkelbiu(q) }, // up to 2 pages
  { name: "varle", run: searchVarle },
  { name: "skytech", run: searchSkytech },
];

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
    `INSERT INTO listings (id, source, kind, category, part_id, title, price, city, url, image, posted, in_stock, flags, first_seen, last_seen)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14)
     ON CONFLICT(id) DO UPDATE SET kind=?3, category=?4, part_id=?5, title=?6, price=?7, city=?8, url=?9, image=?10,
       posted=?11, in_stock=?12, flags=?13, last_seen=?14`,
  );
  for (const l of listings) {
    if (l.price === null) continue;
    stmts.push(
      upsert.bind(
        `${l.source}:${l.sourceId}`, l.source, l.kind, l.category, l.partId, l.title, l.price,
        l.city ?? null, l.url, l.image ?? null, l.posted ?? null, l.inStock === false ? 0 : 1,
        l.flags.join(","), now,
      ),
    );
  }
  // Listings for this part that a working source no longer shows are gone (sold / removed).
  for (const src of okSources) {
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
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS listings (id TEXT PRIMARY KEY, source TEXT NOT NULL, kind TEXT NOT NULL, category TEXT NOT NULL,
    part_id TEXT, title TEXT NOT NULL, price REAL NOT NULL, city TEXT, url TEXT NOT NULL, image TEXT, posted TEXT,
    in_stock INTEGER NOT NULL DEFAULT 1, flags TEXT NOT NULL DEFAULT '', first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_listings_part ON listings(part_id, kind, price)`,
  `CREATE INDEX IF NOT EXISTS idx_listings_seen ON listings(last_seen)`,
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
];
let schemaReady: Promise<unknown> | null = null;
export function ensureSchema(db: D1Database) {
  schemaReady ??= db.batch(SCHEMA.map((q) => db.prepare(q))).catch((e) => {
    schemaReady = null;
    throw e;
  });
  return schemaReady;
}

async function getMeta(db: D1Database, key: string): Promise<string | null> {
  const row = await db.prepare(`SELECT value FROM meta WHERE key = ?1`).bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

async function setMeta(db: D1Database, key: string, value: string) {
  await db
    .prepare(`INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2`)
    .bind(key, value)
    .run();
}

const TRACKED = new Set<PartType>(["gpu", "cpu", "ram", "ssd", "hdd"]);

/** Classify a listing whose type we don't know yet (from the "latest" crawl). */
export function classifyAny(raw: RawListing): Classified {
  const type = detectType(raw.title);
  if (TRACKED.has(type)) return classify(raw, type as AnyCategory);
  const flags = commonFlags(raw.title);
  if (raw.price === null) flags.push("no-price");
  return { ...raw, category: type, partId: null, flags };
}

/** Read the newest listings of the whole skelbiu desktop-components category. */
export async function crawlLatest(db: D1Database, pages: number, now: number) {
  const items: Classified[] = [];
  for (let p = 1; p <= pages; p++) items.push(...(await fetchLatestPage(p)).map(classifyAny));
  const upsert = db.prepare(
    `INSERT INTO listings (id, source, kind, category, part_id, title, price, city, url, image, posted, in_stock, flags, first_seen, last_seen)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1, ?12, ?13, ?13)
     ON CONFLICT(id) DO UPDATE SET price=?7, title=?6, posted=?11, image=?10, last_seen=?13`,
  );
  const stmts = items
    .filter((l) => l.price !== null)
    .map((l) =>
      upsert.bind(`${l.source}:${l.sourceId}`, l.source, l.kind, l.category, l.partId, l.title, l.price, l.city ?? null,
        l.url, l.image ?? null, l.posted ?? null, l.flags.join(","), now),
    );
  if (stmts.length) await db.batch(stmts);
  // Forget listings nobody has seen for 4 days (sold, removed, or pushed off the feed).
  await db.prepare(`DELETE FROM listings WHERE last_seen < ?1`).bind(now - 4 * 86400).run();
  return stmts.length;
}

/** Scrape the next batch of parts (rotating through all of them over several runs). */
export async function runBatch(env: Env, size?: number) {
  await ensureSchema(env.DB);
  const jobs = allJobs();
  const n = size ?? Math.max(1, parseInt(env.SCRAPE_BATCH_SIZE ?? "12", 10));
  const cursor = parseInt((await getMeta(env.DB, "cursor")) ?? "0", 10) % jobs.length;
  const batch = Array.from({ length: Math.min(n, jobs.length) }, (_, i) => jobs[(cursor + i) % jobs.length]);
  const now = Math.floor(Date.now() / 1000);
  const errors: string[] = [];
  let saved = 0;
  try {
    saved += await crawlLatest(env.DB, 2, now);
  } catch (e) {
    errors.push(`latest: ${(e as Error).message}`);
  }
  for (const job of batch) {
    const r = await scrapeJob(job);
    errors.push(...r.errors.map((e) => `${job.partId} ${e}`));
    await saveJob(env.DB, job, r.listings, r.okSources, now);
    saved += r.listings.length;
  }
  await setMeta(env.DB, "cursor", String((cursor + batch.length) % jobs.length));
  await setMeta(env.DB, "last_run", JSON.stringify({ at: now, parts: batch.map((b) => b.partId), saved, errors: errors.slice(0, 20) }));
  return { parts: batch.map((b) => b.partId), saved, errors };
}

export function partById(id: string) {
  return GPU_BY_ID.get(id) ?? CPU_BY_ID.get(id) ?? SPEC_BY_ID.get(id) ?? null;
}

export { getMeta };

// Offers sent by the GitHub Actions crawler (scripts/crawl.ts).
// skelbiu.lt, kaina24.lt and kainos.lt answer HTTP 403 to Cloudflare Workers, so the
// pages are read on GitHub's servers and posted here in small chunks (one page per request,
// to stay inside the free plan's per-request database limits). Classification stays here.
import type { RawListing } from "./scrapers/common";
import {
  allJobs, classify, classifyAny, classifyConsoleListing, getMeta, pruneOld, saveCrawled, saveJob, setMeta, type Env,
} from "./scrape";

export interface IngestBody {
  section: "parts" | "consoles" | "job";
  /** For "job": the part searched, and which price sites answered. */
  partId?: string;
  okSources?: string[];
  items: RawListing[];
  /** Crawler cursors to remember for the next run. */
  state?: Record<string, string | number>;
  /** Last chunk of a run: prune old listings and record the run. */
  done?: { errors: string[]; pages: number; requests: number };
}

const SOURCES = new Set(["skelbiu", "kaina24", "kainos", "varle", "skytech"]);
const STATE_KEYS = ["gh_deep_page", "gh_console_page", "gh_job_cursor"];

function cleanItems(items: unknown): RawListing[] {
  if (!Array.isArray(items)) return [];
  return items
    .filter((i): i is RawListing => !!i && typeof i === "object" && SOURCES.has((i as RawListing).source) && typeof (i as RawListing).title === "string" && typeof (i as RawListing).url === "string")
    .slice(0, 60)
    .map((i) => ({
      source: i.source, sourceId: String(i.sourceId).slice(0, 80), kind: i.kind === "new" ? "new" : "used",
      title: i.title.slice(0, 200), details: i.details?.slice(0, 400), price: typeof i.price === "number" && Number.isFinite(i.price) ? i.price : null,
      url: i.url.slice(0, 500), image: i.image?.slice(0, 500), city: i.city?.slice(0, 60), posted: i.posted?.slice(0, 60),
      inStock: i.inStock, shopCategory: i.shopCategory?.slice(0, 80),
    }));
}

export async function ingest(env: Env, body: IngestBody) {
  const now = Math.floor(Date.now() / 1000);
  const items = cleanItems(body.items);
  let saved = 0;
  if (body.section === "parts") saved = await saveCrawled(env.DB, items.map(classifyAny), now);
  else if (body.section === "consoles") saved = await saveCrawled(env.DB, items.map(classifyConsoleListing), now);
  else if (body.section === "job") {
    const job = allJobs().find((j) => j.partId === body.partId);
    if (!job) return { error: "unknown part" };
    const listings = items.map((r) => classify(r, job.category)).filter((l) => l.partId === job.partId);
    await saveJob(env.DB, job, listings, (body.okSources ?? []).filter((s) => SOURCES.has(s)), now);
    saved = listings.length;
  }
  for (const [k, v] of Object.entries(body.state ?? {})) if (STATE_KEYS.includes(k)) await setMeta(env.DB, k, String(v));
  if (body.done) {
    await pruneOld(env.DB, now);
    await setMeta(env.DB, "last_run", JSON.stringify({ at: now, by: "github", pages: body.done.pages, requests: body.done.requests, errors: body.done.errors.slice(0, 20) }));
    await setMeta(env.DB, "last_refresh", String(now));
  }
  return { ok: true, saved };
}

/** Where the crawler continues: cursors and the list of parts to price. */
export async function crawlState(env: Env) {
  const state: Record<string, string | null> = {};
  for (const k of STATE_KEYS) state[k] = await getMeta(env.DB, k);
  return { state, jobs: allJobs().map((j) => ({ partId: j.partId, query: j.query })) };
}


import { GPUS, GPU_BY_ID, type Gpu } from "./data/gpus";
import { CPUS, CPU_BY_ID, type Cpu } from "./data/cpus";
import { GAMES } from "./data/games";
import { SPEC_PARTS, type SpecPart } from "./data/storage";
import { CONSOLE_MODELS } from "./data/consoles";
import { fpsTable, recommendedResolution, type Preset } from "./lib/fps";
import { buildReport } from "./lib/advisor";
import { isWholeSystem, normalize } from "./lib/match";
import { blockedUntil, classify, classifyAny, classifyConsoleListing, consoleById, crawlConsoles, noteBlock, runConsoles, crawlLatest, ensureSchema, getMeta, setMeta, median, partById, runBatch, runVinted, VINTED_MIN_GAP, type Env } from "./scrape";
import { searchSkelbiuDeep } from "./scrapers/skelbiu";
import { fetchSkelbiuItem, skelbiuItemUrl } from "./scrapers/skelbiuItem";
import { searchKaina24 } from "./scrapers/kaina24";
import { searchKainos } from "./scrapers/kainos";
import type { RawListing } from "./scrapers/common";
import { handleOffers } from "./offers";
import { crawlState, ingest, type IngestBody } from "./ingest";
import { checkAlerts, confirmAlert, createAlert, deleteAlert, emailConfigured, listAlerts, type AlertInput } from "./alerts";

interface ListingRow {
  id: string;
  source: string;
  kind: "used" | "new";
  category: string;
  part_id: string | null;
  title: string;
  price: number;
  city: string | null;
  url: string;
  image: string | null;
  posted: string | null;
  in_stock: number;
  flags: string;
  first_seen: number;
  last_seen: number;
  posted_at?: number | null;
  details?: string | null;
}

const json = (data: unknown, init: ResponseInit & { maxAge?: number } = {}) =>
  new Response(JSON.stringify(data), {
    status: init.status ?? 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=${init.maxAge ?? 300}`,
      "access-control-allow-origin": "*",
    },
  });

/** Must match the second cron in wrangler.toml. */
const ALERT_CRON = "5,20,35,50 * * * *";

const isClean = (r: Pick<ListingRow, "flags">) => r.flags === "";

interface PartStats {
  usedMin: number | null;
  usedMedian: number | null;
  usedCount: number;
  newMin: number | null;
  newCount: number;
}

async function statsByPart(db: D1Database): Promise<Map<string, PartStats>> {
  const { results } = await db
    .prepare(`SELECT part_id, kind, price, flags, in_stock FROM listings WHERE part_id IS NOT NULL`)
    .all<Pick<ListingRow, "part_id" | "kind" | "price" | "flags" | "in_stock">>();
  const groups = new Map<string, { used: number[]; fresh: number[] }>();
  for (const r of results) {
    if (!isClean(r)) continue;
    const g = groups.get(r.part_id!) ?? { used: [], fresh: [] };
    if (r.kind === "used") g.used.push(r.price);
    else if (r.in_stock) g.fresh.push(r.price);
    groups.set(r.part_id!, g);
  }
  const out = new Map<string, PartStats>();
  for (const [id, g] of groups) {
    out.set(id, {
      usedMin: g.used.length ? Math.min(...g.used) : null,
      usedMedian: g.used.length ? median(g.used) : null,
      usedCount: g.used.length,
      newMin: g.fresh.length ? Math.min(...g.fresh) : null,
      newCount: g.fresh.length,
    });
  }
  return out;
}

const EMPTY: PartStats = { usedMin: null, usedMedian: null, usedCount: 0, newMin: null, newCount: 0 };

function gpuSummary(g: Gpu, s: PartStats) {
  const price = s.usedMin ?? s.newMin;
  return {
    ...g,
    category: "gpu",
    ...s,
    savingPct: s.usedMin && s.newMin ? Math.round((1 - s.usedMin / s.newMin) * 100) : null,
    // Performance points per 100 EUR, using the cheapest used offer (or new if none).
    value: price ? Math.round((g.score / price) * 1000) / 10 : null,
    goodFor: recommendedResolution(g),
  };
}

function cpuSummary(c: Cpu, s: PartStats) {
  const price = s.usedMin ?? s.newMin;
  return {
    ...c,
    category: "cpu",
    ...s,
    savingPct: s.usedMin && s.newMin ? Math.round((1 - s.usedMin / s.newMin) * 100) : null,
    value: price ? Math.round((c.score / price) * 1000) / 10 : null,
  };
}

function specSummary(p: SpecPart, s: PartStats) {
  const perGb = (n: number | null) => (n ? Math.round((n / p.gb) * 1000) / 1000 : null);
  const price = s.usedMin ?? s.newMin;
  return {
    ...p,
    ...s,
    savingPct: s.usedMin && s.newMin ? Math.round((1 - s.usedMin / s.newMin) * 100) : null,
    usedPerGb: perGb(s.usedMin),
    newPerGb: perGb(s.newMin),
    // GB per euro
    value: price ? Math.round((p.gb / price) * 10) / 10 : null,
  };
}

const SPEC_CATS = ["ram", "ssd", "hdd"];

function summarize(id: string, stats: Map<string, PartStats>) {
  const s = stats.get(id) ?? EMPTY;
  const g = GPU_BY_ID.get(id);
  if (g) return gpuSummary(g, s);
  const c = CPU_BY_ID.get(id);
  if (c) return cpuSummary(c, s);
  const sp = SPEC_PARTS.find((x) => x.id === id);
  return sp ? specSummary(sp, s) : null;
}

async function handleParts(env: Env, url: URL) {
  const cat = url.searchParams.get("cat") ?? "gpu";
  const stats = await statsByPart(env.DB);
  const ids =
    cat === "cpu" ? CPUS.map((c) => c.id) : SPEC_CATS.includes(cat) ? SPEC_PARTS.filter((p) => p.category === cat).map((p) => p.id) : GPUS.map((g) => g.id);
  return json({ parts: ids.map((id) => summarize(id, stats)) });
}

async function handlePart(env: Env, id: string, url: URL) {
  const part = partById(id);
  if (!part) return json({ error: "not found" }, { status: 404 });
  const { results } = await env.DB
    .prepare(`SELECT * FROM listings WHERE part_id = ?1 ORDER BY price ASC LIMIT 300`)
    .bind(id)
    .all<ListingRow>();
  const stats = (await statsByPart(env.DB)).get(id) ?? EMPTY;
  const preset = (url.searchParams.get("preset") as Preset) || "high";
  const cpu = CPU_BY_ID.get(url.searchParams.get("cpu") ?? "") ?? null;
  const isGpu = GPU_BY_ID.has(id);
  const isCpu = CPU_BY_ID.has(id);
  return json({
    part: summarize(id, new Map([[id, stats]])),
    used: results.filter((r) => r.kind === "used").map(publicListing),
    new: results.filter((r) => r.kind === "new").map(publicListing),
    fps: isGpu ? fpsTable(part as Gpu, cpu, preset) : null,
    build: isGpu ? buildReport(cpu, part as Gpu) : isCpu ? buildReport(part as Cpu, null) : null,
  });
}

function publicListing(r: ListingRow) {
  return {
    id: r.id,
    source: r.source,
    kind: r.kind,
    partId: r.part_id,
    title: r.title,
    details: r.details ?? null,
    price: r.price,
    city: r.city,
    url: r.url,
    image: r.image,
    posted: r.posted,
    inStock: !!r.in_stock,
    flags: r.flags ? r.flags.split(",") : [],
    firstSeen: r.first_seen,
    lastSeen: r.last_seen,
  };
}

/** Cheapest clean used offers, with the saving against the cheapest new price of the same part. */
async function handleDeals(env: Env, url: URL) {
  const cat = url.searchParams.get("cat");
  const max = parseFloat(url.searchParams.get("max") ?? "") || 1e9;
  const city = url.searchParams.get("city");
  const stats = await statsByPart(env.DB);
  let sql = `SELECT * FROM listings WHERE kind = 'used' AND flags = '' AND price <= ?1`;
  const binds: unknown[] = [max];
  if (cat && ["gpu", "cpu", ...SPEC_CATS].includes(cat)) {
    sql += ` AND category = ?${binds.length + 1}`;
    binds.push(cat);
  }
  if (city) {
    sql += ` AND city LIKE ?${binds.length + 1}`;
    binds.push(`${city}%`);
  }
  sql += ` ORDER BY last_seen DESC LIMIT 1000`;
  const { results } = await env.DB.prepare(sql).bind(...binds).all<ListingRow>();
  // Value index: performance per euro compared with the average part of the same
  // category (100 = average), so GPUs and CPUs can be ranked in one list.
  const avgValue: Record<string, number> = {};
  for (const c of ["gpu", "cpu", ...SPEC_CATS]) {
    const list: Array<{ id: string; score: number }> = c === "gpu" ? GPUS : c === "cpu" ? CPUS : SPEC_PARTS.filter((p) => p.category === c);
    const vals = list
      .map((p) => {
        const m = stats.get(p.id)?.usedMedian;
        return m ? p.score / m : null;
      })
      .filter((v): v is number => v !== null);
    avgValue[c] = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 1;
  }
  const deals = results.map((r) => {
    const s = stats.get(r.part_id ?? "") ?? EMPTY;
    const part = partById(r.part_id ?? "");
    return {
      ...publicListing(r),
      partName: part?.name ?? null,
      score: part?.score ?? null,
      newMin: s.newMin,
      usedMedian: s.usedMedian,
      vsNewPct: s.newMin ? Math.round((1 - r.price / s.newMin) * 100) : null,
      vsMedianPct: s.usedMedian ? Math.round((1 - r.price / s.usedMedian) * 100) : null,
      value: part ? Math.round((part.score / r.price / avgValue[r.category]) * 100) : null,
    };
  });
  const sort = url.searchParams.get("sort") ?? "value";
  const key: Record<string, (d: (typeof deals)[number]) => number> = {
    price: (d) => d.price,
    value: (d) => -(d.value ?? 0),
    discount: (d) => -(d.vsMedianPct ?? -999),
    newest: (d) => -d.firstSeen,
  };
  deals.sort((a, b) => (key[sort] ?? key.value)(a) - (key[sort] ?? key.value)(b));
  return json({ deals: deals.slice(0, 200) });
}

/** On-demand search for anything (RAM, motherboards, PSUs...). Cached for 30 minutes. */
async function handleLive(url: URL, ctx: ExecutionContext) {
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return json({ error: "query too short" }, { status: 400 });
  const cacheKey = new Request(`https://cache.local/live?q=${encodeURIComponent(q.toLowerCase())}`);
  const cache = caches.default;
  const hit = await cache.match(cacheKey);
  if (hit) return hit;
  const errors: string[] = [];
  const safe = async (name: string, p: Promise<RawListing[]>) => {
    try {
      return await p;
    } catch (e) {
      errors.push(`${name}: ${(e as Error).message}`);
      return [];
    }
  };
  const [used, kaina24, kainos] = await Promise.all([
    safe("skelbiu", searchSkelbiuDeep(q, 3)),
    safe("kaina24", searchKaina24(q)),
    safe("kainos", searchKainos(q)),
  ]);
  const tag = (r: RawListing) => {
    const g = classify(r, "gpu");
    const hit = (["gpu", "cpu", "ram", "ssd", "hdd"] as const).map((cat) => (cat === "gpu" ? g : classify(r, cat))).find((x) => x.partId) ?? null;
    const flags = (hit ?? g).flags.filter((f) => f !== "other-category");
    if (!flags.includes("system") && (isWholeSystem(r.title, r.url) || /stacionar|nesiojam|serveri|planset/.test(normalize(r.shopCategory ?? ""))))
      flags.push("system");
    return { ...r, partId: hit?.partId ?? null, flags };
  };
  // Parts only: complete PCs and laptops are dropped from live results.
  const all = [...used, ...kaina24, ...kainos]
    .filter((r) => r.price !== null)
    .map(tag)
    .filter((r) => !r.flags.includes("system"));
  const res = json(
    {
      query: q,
      used: all.filter((r) => r.kind === "used").sort((a, b) => a.price! - b.price!),
      new: all.filter((r) => r.kind === "new").sort((a, b) => a.price! - b.price!),
      errors,
    },
    { maxAge: 1800 },
  );
  ctx.waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}

/**
 * Newest used listings of any part type, optionally filtered by type and words.
 * This is also the instant "search our listings" used by the search box.
 */
async function handleLatest(env: Env, url: URL) {
  const type = url.searchParams.get("type");
  // "rtx3060ti" -> "rtx 3060 ti", so it also finds "RTX 3060 Ti" (every word must appear somewhere).
  const q = (url.searchParams.get("q") ?? "")
    .trim()
    .toLowerCase()
    .slice(0, 80)
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/(\d)(ti|super|xt|xtx|gb|tb)\b/g, "$1 $2");
  const max = parseFloat(url.searchParams.get("max") ?? "") || 1e9;
  const min = parseFloat(url.searchParams.get("min") ?? "") || 0;
  const city = url.searchParams.get("city");
  const all = url.searchParams.get("all") === "1";
  const model = url.searchParams.get("model");
  // Posted (or renewed) on skelbiu within this many days; 0 / missing = any age.
  const days = Math.min(parseFloat(url.searchParams.get("days") ?? "") || 0, 365);
  const limit = Math.min(parseInt(url.searchParams.get("limit") ?? "60", 10) || 60, 200);
  const offset = parseInt(url.searchParams.get("offset") ?? "0", 10) || 0;
  let sql = `SELECT * FROM listings WHERE kind = 'used' AND price <= ?1 AND price >= ?2`;
  const binds: unknown[] = [max, min];
  if (!all) sql += ` AND flags = ''`;
  if (city) {
    binds.push(`${city}%`);
    sql += ` AND city LIKE ?${binds.length}`;
  }
  if (type) {
    binds.push(type);
    sql += ` AND category = ?${binds.length}`;
  }
  if (model) {
    binds.push(model);
    sql += ` AND part_id = ?${binds.length}`;
  }
  if (days) {
    binds.push(Math.floor(Date.now() / 1000 - days * 86400));
    sql += ` AND COALESCE(posted_at, first_seen) >= ?${binds.length}`;
  }
  for (const tok of q.split(/\s+/).filter(Boolean).slice(0, 6)) {
    binds.push(`%${tok}%`);
    sql += ` AND (lower(title) LIKE ?${binds.length} OR lower(coalesce(details, '')) LIKE ?${binds.length})`;
  }
  binds.push(limit, offset);
  const order = url.searchParams.get("sort") === "price" ? "price ASC" : "COALESCE(posted_at, first_seen) DESC, id DESC";
  sql += ` ORDER BY ${order} LIMIT ?${binds.length - 1} OFFSET ?${binds.length}`;
  const [{ results }, stats] = await Promise.all([env.DB.prepare(sql).bind(...binds).all<ListingRow>(), statsByPart(env.DB)]);
  return json(
    {
      items: results.map((r) => {
        // Typical price makes no sense for a mixed bag (games + controllers, retro consoles).
        const s = r.part_id && r.part_id !== "accessory" && r.part_id !== "retro" ? stats.get(r.part_id) : undefined;
        return {
          ...publicListing(r),
          category: r.category,
          partName: (partById(r.part_id ?? "") ?? consoleById(r.part_id ?? ""))?.name ?? null,
          postedAt: r.posted_at ?? null,
          newMin: s?.newMin ?? null,
          usedMedian: s?.usedMedian ?? null,
          vsNewPct: s?.newMin ? Math.round((1 - r.price / s.newMin) * 100) : null,
          vsMedianPct: s?.usedMedian ? Math.round((1 - r.price / s.usedMedian) * 100) : null,
        };
      }),
    },
    { maxAge: 120 },
  );
}

/**
 * "Refresh" button: read the newest skelbiu listings right now.
 * Shared by all visitors and limited to once a minute so skelbiu isn't hammered.
 */
async function handleRefresh(env: Env) {
  const now = Math.floor(Date.now() / 1000);
  const tried = parseInt((await getMeta(env.DB, "refresh_attempt")) ?? "0", 10);
  if (now - tried < 60) {
    const last = parseInt((await getMeta(env.DB, "last_refresh")) ?? "0", 10);
    return json({ refreshedAt: last, saved: 0, skipped: true }, { maxAge: 0 });
  }
  // No timers run (Piotr's choice): opening the site or pressing "Refresh now" is what reads
  // Vinted (at most every 30 min) and re-sorts saved offers. skelbiu answers 403 to the site,
  // so skelbiu offers come from Piotr's own sync and are reloaded by the page itself.
  if (env.SCRAPE_FROM_WORKER === "0") {
    await setMeta(env.DB, "refresh_attempt", String(now));
    const errors: string[] = [];
    let saved = 0;
    let vinted: Awaited<ReturnType<typeof runVinted>> = null;
    try {
      vinted = await runVinted(env, now, true);
      saved += vinted?.saved ?? 0;
      errors.push(...(vinted?.errors ?? []));
    } catch (e) {
      errors.push((e as Error).message);
    }
    try {
      await runConsoles(env);
      await checkAlerts(env, now);
    } catch (e) {
      errors.push((e as Error).message);
    }
    await setMeta(env.DB, "last_refresh", String(now));
    const lastVinted = parseInt((await getMeta(env.DB, "vinted_last")) ?? "0", 10) || 0;
    return json({ refreshedAt: now, saved, vintedRead: !!vinted, nextVintedAt: lastVinted + VINTED_MIN_GAP, skipped: false, errors }, { maxAge: 0 });
  }
  const pause = await blockedUntil(env.DB, "skelbiu");
  if (now < pause) return json({ refreshedAt: parseInt((await getMeta(env.DB, "last_refresh")) ?? "0", 10), saved: 0, skipped: true, pausedUntil: pause }, { maxAge: 0 });
  await setMeta(env.DB, "refresh_attempt", String(now));
  const errors: string[] = [];
  let saved = 0;
  try {
    saved += await crawlLatest(env.DB, 1, now);
    saved += (await crawlConsoles(env.DB, 0, now)).saved;
  } catch (e) {
    errors.push((e as Error).message);
    await noteBlock(env.DB, "skelbiu", now, (e as Error).message);
  }
  await setMeta(env.DB, "last_refresh", String(now));
  return json({ refreshedAt: now, saved, skipped: false, errors }, { maxAge: 0 });
}

/**
 * One offer shown inside our site: what we stored, plus photos, full description
 * and condition read live from the skelbiu listing page (cached 30 minutes).
 */
async function handleOffer(env: Env, url: URL, ctx: ExecutionContext) {
  const id = url.searchParams.get("id") ?? "";
  const m = id.match(/^skelbiu:(\d+)$/);
  if (!m) return json({ error: "only skelbiu offers can be opened here" }, { status: 400 });
  const cacheKey = new Request(`https://cache.local/offer/${m[1]}`);
  const hit = await caches.default.match(cacheKey);
  if (hit) return hit;

  const row = await env.DB.prepare(`SELECT * FROM listings WHERE id = ?1`).bind(id).first<ListingRow>();
  let item = null;
  let error: string | null = null;
  try {
    item = await fetchSkelbiuItem(row?.url ?? skelbiuItemUrl(m[1]));
  } catch (e) {
    error = (e as Error).message;
  }
  // The full description can name the model when the title doesn't.
  let partId = row?.part_id ?? null;
  let category = row?.category ?? null;
  if (item && !partId) {
    const c = classifyAny({
      source: "skelbiu", sourceId: m[1], kind: "used", title: item.title, details: item.description.slice(0, 600),
      price: item.price, url: item.url,
    });
    partId = c.partId;
    category = c.category;
  }
  const stats = await statsByPart(env.DB);
  const part = partId ? summarize(partId, stats) : null;
  let similar: ReturnType<typeof publicListing>[] = [];
  if (partId) {
    const { results } = await env.DB
      .prepare(`SELECT * FROM listings WHERE part_id = ?1 AND kind = 'used' AND flags = '' AND id != ?2 ORDER BY price ASC LIMIT 6`)
      .bind(partId, id)
      .all<ListingRow>();
    similar = results.map(publicListing);
  }
  const price = item?.price ?? row?.price ?? null;
  const s = partId ? stats.get(partId) : undefined;
  const res = json(
    {
      id,
      listing: row ? { ...publicListing(row), category: row.category } : null,
      item,
      error,
      category,
      part,
      vsNewPct: price && s?.newMin ? Math.round((1 - price / s.newMin) * 100) : null,
      vsMedianPct: price && s?.usedMedian ? Math.round((1 - price / s.usedMedian) * 100) : null,
      similar,
    },
    { maxAge: 600 },
  );
  if (item) ctx.waitUntil(caches.default.put(cacheKey, res.clone()));
  return res;
}

/**
 * Price comparison for offers the person imported on their own device (they stay in the browser):
 * only titles and prices come in, and nothing is stored.
 */
async function handleCompare(req: Request, env: Env): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { offers?: Array<{ title?: unknown; price?: unknown }> } | null;
  const offers = Array.isArray(body?.offers) ? body.offers.slice(0, 500) : [];
  const stats = await statsByPart(env.DB);
  const results = offers.map((o) => {
    const title = String(o?.title ?? "").slice(0, 300);
    const price = typeof o?.price === "number" && o.price > 0 ? o.price : null;
    if (!title) return null;
    const raw: RawListing = { source: "skelbiu", sourceId: "", kind: "used", title, price, url: "" };
    const c = /\b(playstation|ps ?[345]|xbox|nintendo|switch|steam deck)\b/i.test(title) ? classifyConsoleListing(raw) : classifyAny(raw);
    const part = c.partId ? partById(c.partId) ?? consoleById(c.partId) : null;
    const s = c.partId ? stats.get(c.partId) : undefined;
    return {
      category: c.category,
      partId: c.partId,
      partName: part?.name ?? null,
      flags: c.flags,
      newMin: s?.newMin ?? null,
      usedMedian: s?.usedMedian ?? null,
      vsNewPct: price && s?.newMin ? Math.round((1 - price / s.newMin) * 100) : null,
      vsMedianPct: price && s?.usedMedian ? Math.round((1 - price / s.usedMedian) * 100) : null,
    };
  });
  return json({ results }, { maxAge: 0 });
}

function handleBuild(url: URL) {
  const cpu = CPU_BY_ID.get(url.searchParams.get("cpu") ?? "") ?? null;
  const gpu = GPU_BY_ID.get(url.searchParams.get("gpu") ?? "") ?? null;
  const preset = (url.searchParams.get("preset") as Preset) || "high";
  return json({ ...buildReport(cpu, gpu), fps: gpu ? fpsTable(gpu, cpu, preset) : null }, { maxAge: 3600 });
}

async function handleAlerts(req: Request, env: Env, url: URL): Promise<Response> {
  const nc = { maxAge: 0 };
  if (url.pathname === "/api/alerts/confirm") {
    const tok = url.searchParams.get("token") ?? "";
    const ok = tok ? await confirmAlert(env, tok) : false;
    return Response.redirect(`${url.origin}/#/alerts?token=${encodeURIComponent(tok)}&confirmed=${ok ? 1 : 0}`, 302);
  }
  if (req.method === "POST") {
    let body: AlertInput;
    try {
      body = (await req.json()) as AlertInput;
    } catch {
      return json({ error: "bad-json" }, { status: 400, ...nc });
    }
    const r = await createAlert(env, body, url.origin);
    return json(r, { status: "error" in r ? 400 : 200, ...nc });
  }
  const tok = url.searchParams.get("token") ?? "";
  if (!tok) return json({ error: "token-required" }, { status: 400, ...nc });
  if (req.method === "DELETE") {
    const ok = await deleteAlert(env, tok, parseInt(url.searchParams.get("id") ?? "", 10));
    return json({ ok }, { status: ok ? 200 : 404, ...nc });
  }
  const list = await listAlerts(env, tok);
  return list ? json(list, nc) : json({ error: "not-found" }, { status: 404, ...nc });
}

async function handleStatus(env: Env) {
  const last = await getMeta(env.DB, "last_run");
  const counts = await env.DB
    .prepare(`SELECT source, kind, COUNT(*) AS n FROM listings GROUP BY source, kind`)
    .all<{ source: string; kind: string; n: number }>();
  const refreshed = await getMeta(env.DB, "last_refresh");
  const byType = await env.DB
    .prepare(`SELECT category, COUNT(*) AS n, MAX(posted_at) AS newest FROM listings WHERE source = 'skelbiu' GROUP BY category`)
    .all<{ category: string; n: number; newest: number | null }>();
  return json(
    {
      lastRun: last ? JSON.parse(last) : null,
      lastRefresh: refreshed ? parseInt(refreshed, 10) : null,
      consoleRun: JSON.parse((await getMeta(env.DB, "console_run")) ?? "null"),
      vintedRun: JSON.parse((await getMeta(env.DB, "vinted_run")) ?? "null"),
      pausedUntil: { skelbiu: await blockedUntil(env.DB, "skelbiu"), shops: await blockedUntil(env.DB, "shops") },
      counts: counts.results,
      skelbiuByType: byType.results,
      emailEnabled: emailConfigured(env),
    },
    { maxAge: 0 },
  );
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      // Synced offers live in KV, not D1: answer before touching the database.
      if (p === "/api/offers") return await handleOffers(req, env);
      if (p.startsWith("/api/")) await ensureSchema(env.DB);
      if (p === "/api/catalog")
        return json(
          {
            gpus: GPUS.map(({ id, name, brand, score, vram }) => ({ id, name, brand, score, vram })),
            cpus: CPUS.map(({ id, name, brand, score, socket }) => ({ id, name, brand, score, socket })),
            specs: SPEC_PARTS.map(({ id, name, category, type, gb }) => ({ id, name, category, type, gb })),
            games: GAMES.map(({ id, name, genre }) => ({ id, name, genre })),
            consoles: CONSOLE_MODELS.map(({ id, name, brand }) => ({ id, name, brand })),
          },
          { maxAge: 3600 },
        );
      if (p === "/api/parts") return await handleParts(env, url);
      if (p.startsWith("/api/part/")) return await handlePart(env, decodeURIComponent(p.slice(10)), url);
      if (p === "/api/deals") return await handleDeals(env, url);
      if (p === "/api/latest") return await handleLatest(env, url);
      if (p === "/api/offer") return await handleOffer(env, url, ctx);
      if (p === "/api/refresh" && req.method === "POST") return await handleRefresh(env);
      if (p === "/api/live") return await handleLive(url, ctx);
      if (p === "/api/build") return handleBuild(url);
      if (p === "/api/compare" && req.method === "POST") return await handleCompare(req, env);
      if (p === "/api/status") return await handleStatus(env);
      if (p === "/api/alerts" || p === "/api/alerts/confirm") return await handleAlerts(req, env, url);
      if (p === "/api/admin/state" || p === "/api/admin/ingest") {
        if (!env.ADMIN_TOKEN || req.headers.get("authorization") !== `Bearer ${env.ADMIN_TOKEN}`)
          return json({ error: "unauthorized" }, { status: 401, maxAge: 0 });
        if (p === "/api/admin/state") return json(await crawlState(env), { maxAge: 0 });
        if (req.method !== "POST") return json({ error: "POST only" }, { status: 405, maxAge: 0 });
        const r = await ingest(env, (await req.json()) as IngestBody);
        return json(r, { status: "error" in r ? 400 : 200, maxAge: 0 });
      }
      if (p === "/api/admin/scrape" && req.method === "POST") {
        const auth = req.headers.get("authorization");
        if (!env.ADMIN_TOKEN || auth !== `Bearer ${env.ADMIN_TOKEN}`) return json({ error: "unauthorized" }, { status: 401 });
        const size = parseInt(url.searchParams.get("size") ?? "", 10) || undefined;
        return json(await runBatch(env, size), { maxAge: 0 });
      }
      if (p.startsWith("/api/")) return json({ error: "not found" }, { status: 404 });
      return env.ASSETS.fetch(req);
    } catch (e) {
      console.error(e);
      return json({ error: (e as Error).message }, { status: 500, maxAge: 0 });
    }
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    // Consoles + email alerts run on their own cron (a separate invocation with its own request budget).
    if (event.cron === ALERT_CRON) {
      ctx.waitUntil(
        runVinted(env)
          .then((r) => r && console.log("vinted", r))
          .catch((e) => console.log("vinted failed", e))
          .then(() => runConsoles(env))
          .then((r) => console.log("consoles", r))
          .then(() => checkAlerts(env, Math.floor(Date.now() / 1000)))
          .then((r) => console.log(`alerts: checked ${r.checked}, sent ${r.sent}`, r.errors)),
      );
      return;
    }
    ctx.waitUntil(
      runBatch(env).then((r) => console.log(`scraped ${r.parts.length} parts, ${r.saved} listings`, r.errors)),
    );
  },
} satisfies ExportedHandler<Env>;

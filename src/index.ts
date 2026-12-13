import { GPUS, GPU_BY_ID, type Gpu } from "./data/gpus";
import { CPUS, CPU_BY_ID, type Cpu } from "./data/cpus";
import { GAMES } from "./data/games";
import { fpsTable, recommendedResolution, type Preset } from "./lib/fps";
import { buildReport } from "./lib/advisor";
import { isWholeSystem } from "./lib/match";
import { classify, ensureSchema, getMeta, median, partById, runBatch, type Env } from "./scrape";
import { searchSkelbiu } from "./scrapers/skelbiu";
import { searchVarle } from "./scrapers/varle";
import { searchSkytech } from "./scrapers/skytech";
import type { RawListing } from "./scrapers/common";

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

async function handleParts(env: Env, url: URL) {
  const cat = url.searchParams.get("cat") ?? "gpu";
  const stats = await statsByPart(env.DB);
  const parts =
    cat === "cpu"
      ? CPUS.map((c) => cpuSummary(c, stats.get(c.id) ?? EMPTY))
      : GPUS.map((g) => gpuSummary(g, stats.get(g.id) ?? EMPTY));
  return json({ parts });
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
  return json({
    part: isGpu ? gpuSummary(part as Gpu, stats) : cpuSummary(part as Cpu, stats),
    used: results.filter((r) => r.kind === "used").map(publicListing),
    new: results.filter((r) => r.kind === "new").map(publicListing),
    fps: isGpu ? fpsTable(part as Gpu, cpu, preset) : null,
    build: isGpu ? buildReport(cpu, part as Gpu) : buildReport(part as Cpu, null),
  });
}

function publicListing(r: ListingRow) {
  return {
    id: r.id,
    source: r.source,
    kind: r.kind,
    partId: r.part_id,
    title: r.title,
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
  if (cat === "gpu" || cat === "cpu") {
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
  for (const c of ["gpu", "cpu"] as const) {
    const vals = (c === "gpu" ? GPUS : CPUS)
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
  const [used, varle, skytech] = await Promise.all([
    safe("skelbiu", searchSkelbiu(q, true)),
    safe("varle", searchVarle(q)),
    safe("skytech", searchSkytech(q)),
  ]);
  const tag = (r: RawListing) => {
    const g = classify(r, "gpu");
    const c = classify(r, "cpu");
    const hit = g.partId ? g : c.partId ? c : null;
    const flags = (hit ?? g).flags.filter((f) => f !== "other-category");
    if (!flags.includes("system") && isWholeSystem(r.title, r.url)) flags.push("system");
    return { ...r, partId: hit?.partId ?? null, flags };
  };
  // Parts only: complete PCs and laptops are dropped from live results.
  const all = [...used, ...varle, ...skytech]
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

function handleBuild(url: URL) {
  const cpu = CPU_BY_ID.get(url.searchParams.get("cpu") ?? "") ?? null;
  const gpu = GPU_BY_ID.get(url.searchParams.get("gpu") ?? "") ?? null;
  const preset = (url.searchParams.get("preset") as Preset) || "high";
  return json({ ...buildReport(cpu, gpu), fps: gpu ? fpsTable(gpu, cpu, preset) : null }, { maxAge: 3600 });
}

async function handleStatus(env: Env) {
  const last = await getMeta(env.DB, "last_run");
  const counts = await env.DB
    .prepare(`SELECT source, kind, COUNT(*) AS n FROM listings GROUP BY source, kind`)
    .all<{ source: string; kind: string; n: number }>();
  return json({ lastRun: last ? JSON.parse(last) : null, counts: counts.results }, { maxAge: 60 });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      if (p.startsWith("/api/")) await ensureSchema(env.DB);
      if (p === "/api/catalog")
        return json(
          {
            gpus: GPUS.map(({ id, name, brand, score, vram }) => ({ id, name, brand, score, vram })),
            cpus: CPUS.map(({ id, name, brand, score, socket }) => ({ id, name, brand, score, socket })),
            games: GAMES.map(({ id, name, genre }) => ({ id, name, genre })),
          },
          { maxAge: 3600 },
        );
      if (p === "/api/parts") return await handleParts(env, url);
      if (p.startsWith("/api/part/")) return await handlePart(env, decodeURIComponent(p.slice(10)), url);
      if (p === "/api/deals") return await handleDeals(env, url);
      if (p === "/api/live") return await handleLive(url, ctx);
      if (p === "/api/build") return handleBuild(url);
      if (p === "/api/status") return await handleStatus(env);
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

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      runBatch(env).then((r) => console.log(`scraped ${r.parts.length} parts, ${r.saved} listings`, r.errors)),
    );
  },
} satisfies ExportedHandler<Env>;

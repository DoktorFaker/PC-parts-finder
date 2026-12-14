// GitHub Actions crawler (see .github/workflows/crawl.yml).
// skelbiu.lt, kaina24.lt and kainos.lt block requests from Cloudflare Workers (HTTP 403),
// so this runs on GitHub's servers, reads the pages slowly, and posts what it finds
// to the site's /api/admin/ingest, one page at a time.
//
//   SITE_URL=https://pc-parts-finder.<you>.workers.dev ADMIN_TOKEN=... npx tsx scripts/crawl.ts
import { CONSOLE_CATEGORY, PAGE_SIZE, fetchLatestPage } from "../src/scrapers/skelbiu";
import { searchKaina24 } from "../src/scrapers/kaina24";
import { searchKainos } from "../src/scrapers/kainos";
import type { RawListing } from "../src/scrapers/common";

const SITE = (process.env.SITE_URL || "https://pc-parts-finder.22piter1.workers.dev").replace(/\/$/, "");
const TOKEN = process.env.ADMIN_TOKEN;
const NEWEST_PAGES = 3;
const DEEP_PAGES = Number(process.env.DEEP_PAGES || 25);
const CONSOLE_DEEP_PAGES = Number(process.env.CONSOLE_DEEP_PAGES || 20);
const JOBS_PER_RUN = Number(process.env.JOBS_PER_RUN || 20);
const DEEP_START = NEWEST_PAGES + 1;
const PAUSE_MS = 1200; // be polite: about one page a second

if (!TOKEN) {
  console.error(
    "ADMIN_TOKEN is empty. Add it on GitHub: repo Settings > Secrets and variables > Actions > " +
      "'Secrets' tab > 'New repository secret' (not a Variable, not an Environment / Codespaces / Dependabot secret).",
  );
  process.exit(1);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errors: string[] = [];
let requests = 0;
let pages = 0;

async function site(path: string, body?: unknown) {
  const res = await fetch(`${SITE}${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path} answered ${res.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

async function read<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  requests++;
  try {
    const r = await fn();
    await sleep(PAUSE_MS);
    return r;
  } catch (e) {
    errors.push(`${label}: ${(e as Error).message}`);
    console.warn(`! ${label}: ${(e as Error).message}`);
    await sleep(PAUSE_MS);
    return null;
  }
}

/** Newest pages, then a stretch of deeper pages from the saved cursor. Returns the next cursor. */
async function crawlSection(section: "parts" | "consoles", category: string | undefined, cursor: number, deepPages: number) {
  for (let p = 1; p <= NEWEST_PAGES; p++) {
    const items = await read(`${section} p${p}`, () => fetchLatestPage(p, category));
    if (items?.length) {
      pages++;
      await site("/api/admin/ingest", { section, items });
    }
  }
  let page = cursor;
  for (let i = 0; i < deepPages; i++) {
    const items = await read(`${section} p${page}`, () => fetchLatestPage(page, category));
    if (items === null) break; // blocked or down: try again next run
    if (items.length) {
      pages++;
      await site("/api/admin/ingest", { section, items });
    }
    if (items.length < PAGE_SIZE) return DEEP_START; // last page: next run starts a new pass
    page++;
  }
  return page;
}

async function main() {
  const { state, jobs } = await site("/api/admin/state");
  const deepPage = Number(state.gh_deep_page) || DEEP_START;
  const consolePage = Number(state.gh_console_page) || DEEP_START;
  const jobCursor = (Number(state.gh_job_cursor) || 0) % jobs.length;

  const nextDeep = await crawlSection("parts", undefined, deepPage, DEEP_PAGES);
  const nextConsole = await crawlSection("consoles", CONSOLE_CATEGORY, consolePage, CONSOLE_DEEP_PAGES);

  // New prices for a rotating batch of parts.
  let done = 0;
  for (let i = 0; i < Math.min(JOBS_PER_RUN, jobs.length); i++) {
    const job = jobs[(jobCursor + i) % jobs.length] as { partId: string; query: string };
    const okSources: string[] = [];
    const items: RawListing[] = [];
    for (const [name, fn] of [["kaina24", searchKaina24], ["kainos", searchKainos]] as const) {
      const r = await read(`${job.partId} ${name}`, () => fn(job.query));
      if (r) {
        okSources.push(name);
        items.push(...r);
      }
    }
    if (okSources.length) await site("/api/admin/ingest", { section: "job", partId: job.partId, okSources, items: items.slice(0, 60) });
    done++;
  }

  await site("/api/admin/ingest", {
    section: "parts",
    items: [],
    state: { gh_deep_page: nextDeep, gh_console_page: nextConsole, gh_job_cursor: (jobCursor + done) % jobs.length },
    done: { errors, pages, requests },
  });
  console.log(`Done: ${pages} pages with offers, ${requests} requests, ${errors.length} errors. Next: parts p${nextDeep}, consoles p${nextConsole}.`);
  if (pages === 0) {
    console.error("No skelbiu page could be read. First errors:", errors.slice(0, 5));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

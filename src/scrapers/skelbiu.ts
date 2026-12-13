// skelbiu.lt - the largest Lithuanian classifieds site. Used offers.
// We read the mobile site, whose list markup is simple and stable:
//   <a href="/skelbimai/....html" class="js-cfuser-link standard-list-item ..." data-item-id="88767760">
//     <div class="title">..</div> <div class="price">690 €</div>
//     <div class="second-line">Vilnius, prieš 3 val.</div>
//     <img src="https://skelbiu-img.dgn.lt/...jpg"> <div class="param">Būklė: Naudota</div>
import { abs, fetchPage, parsePrice, stripTags, type RawListing } from "./common";

const BASE = "https://m.skelbiu.lt";
const CATEGORY = "/skelbimai/kompiuterija/kompiuteriu-komponentai/stacionariems-kompiuteriams/";
/** Game consoles ("Žaidimų kompiuteriai" on skelbiu). */
export const CONSOLE_CATEGORY = "/skelbimai/kompiuterija/kompiuteriai/zaidimu-kompiuteriai/";

const LT_MONTHS = ["sausio", "vasario", "kovo", "balandzio", "geguzes", "birzelio", "liepos", "rugpjucio", "rugsejo", "spalio", "lapkricio", "gruodzio"];

/**
 * skelbiu shows when an ad was posted / last renewed as "prieš 5 min.", "prieš 2 val.",
 * "prieš 1 d.", "vakar" or "gruodžio 09 d." (older). Turn it into a unix time.
 */
export function parsePostedAge(posted: string | undefined | null, now: number): number | null {
  if (!posted) return null;
  const t = posted.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const ago = t.match(/pries (\d+) ?(sek|min|val|d|sav|men)/);
  if (ago) {
    const n = parseInt(ago[1], 10);
    const unit = { sek: 1, min: 60, val: 3600, d: 86400, sav: 7 * 86400, men: 30 * 86400 }[ago[2] as "min"];
    return now - n * unit;
  }
  if (/\bvakar\b/.test(t)) return now - 86400;
  if (/\bsiandien\b/.test(t)) return now - 3600;
  const date = t.match(/(?:(\d{4}) ?m\.? )?([a-z]+) (\d{1,2}) ?d/);
  if (date) {
    const m = LT_MONTHS.indexOf(date[2]);
    if (m >= 0) {
      const today = new Date(now * 1000);
      let year = date[1] ? parseInt(date[1], 10) : today.getUTCFullYear();
      let ts = Date.UTC(year, m, parseInt(date[3], 10), 12) / 1000;
      if (!date[1] && ts > now + 86400) ts = Date.UTC(--year, m, parseInt(date[3], 10), 12) / 1000;
      return Math.floor(ts);
    }
  }
  return null;
}

export function skelbiuSearchUrl(query: string, page = 1): string {
  const path = page > 1 ? `${CATEGORY}${page}` : CATEGORY;
  return `${BASE}${path}?keywords=${encodeURIComponent(query)}&mobile_version=1`;
}

export function parseSkelbiu(html: string): RawListing[] {
  const out: RawListing[] = [];
  const parts = html.split(/<a\s+(?=[^>]*class="[^"]*standard-list-item)/i).slice(1);
  for (const chunk of parts) {
    const block = chunk.slice(0, 6000);
    const href = block.match(/href="([^"]+)"/)?.[1];
    const id = block.match(/data-item-id="(\d+)"/)?.[1];
    if (!href || !id) continue;
    if (/>\s*Parduota\s*</i.test(block)) continue; // already sold
    const title = stripTags(block.match(/<div class="title">([\s\S]*?)<\/div>/)?.[1] ?? "");
    const price = parsePrice(stripTags(block.match(/<div class="price">([\s\S]*?)<\/div>/)?.[1] ?? ""));
    const second = stripTags(block.match(/<div class="second-line">([\s\S]*?)<\/div>/)?.[1] ?? "");
    const [city, ...rest] = second.split(",");
    const image = block.match(/<img[^>]+src="(https?:\/\/[^"]+)"/)?.[1];
    const details = stripTags(block.match(/<div class="first-dataline">([\s\S]*?)<\/div>/)?.[1] ?? "").slice(0, 400);
    const condition = stripTags(block.match(/<div class="param">([\s\S]*?)<\/div>/)?.[1] ?? "");
    if (!title) continue;
    out.push({
      source: "skelbiu",
      sourceId: id,
      kind: /nauja/i.test(condition) ? "new" : "used",
      title,
      details: details || undefined,
      price,
      url: abs(BASE, href).replace("://m.skelbiu.lt", "://www.skelbiu.lt"),
      image,
      city: city?.trim() || undefined,
      posted: rest.join(",").trim() || undefined,
    });
  }
  return out;
}

/**
 * skelbiu answers a page number past the end by redirecting to page 1.
 * Treat that as "no more pages" instead of reading page 1 again.
 */
async function fetchListPage(url: string, page: number): Promise<RawListing[]> {
  const { html, finalUrl } = await fetchPage(url);
  if (page > 1 && !new URL(finalUrl).pathname.endsWith(`/${page}`)) return [];
  return parseSkelbiu(html);
}

/** A full page has this many items; fewer means it was the last page. */
const PAGE_SIZE = 24;

/**
 * Search the "desktop PC components" category only (never whole computers).
 * Follows up to `maxPages` result pages for popular parts.
 */
export async function searchSkelbiu(query: string, maxPages = 2): Promise<RawListing[]> {
  const out: RawListing[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const items = await fetchListPage(skelbiuSearchUrl(query, page), page);
    out.push(...items);
    if (items.length < PAGE_SIZE) break;
  }
  return out;
}

/**
 * Sellers write the same part many ways: "RTX3060Ti", "rtx 3060 ti", "3060-ti".
 * skelbiu matches whole words, so we also try the joined and split spellings.
 */
export function queryVariants(query: string): string[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ");
  const split = q.replace(/([a-z])(\d)/g, "$1 $2").replace(/(\d)(ti|super|xt|xtx|gb|tb)\b/g, "$1 $2");
  const joined = split.replace(/\b(rtx|gtx|rx|ddr) (\d)/g, "$1$2").replace(/(\d) (ti|super|xt|xtx|gb|tb)\b/g, "$1$2");
  return [...new Set([q, split, joined])];
}

/** Live search: every spelling variant, up to `maxPages` pages each, without duplicates. */
export async function searchSkelbiuDeep(query: string, maxPages = 3): Promise<RawListing[]> {
  const seen = new Set<string>();
  const out: RawListing[] = [];
  for (const v of queryVariants(query)) {
    for (const item of await searchSkelbiu(v, maxPages)) {
      if (seen.has(item.sourceId)) continue;
      seen.add(item.sourceId);
      out.push(item);
    }
  }
  return out;
}

/** Newest listings of the whole category (orderBy=0 = newest first). */
export function skelbiuLatestUrl(page = 1, category = CATEGORY): string {
  const path = page > 1 ? `${category}${page}` : category;
  return `${BASE}${path}?orderBy=0&mobile_version=1`;
}

export async function fetchLatestPage(page = 1, category = CATEGORY): Promise<RawListing[]> {
  return fetchListPage(skelbiuLatestUrl(page, category), page);
}

export { PAGE_SIZE };

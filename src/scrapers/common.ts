export interface RawListing {
  source: "skelbiu" | "varle" | "skytech" | "kaina24" | "kainos" | "vinted";
  sourceId: string;
  kind: "used" | "new";
  title: string;
  /** Short description snippet shown in the list (skelbiu only) */
  details?: string;
  price: number | null;
  url: string;
  image?: string;
  city?: string;
  posted?: string;
  /** Unix time the ad was posted, when the source gives no "prieš 5 min." text (Vinted: first seen on the newest-first page). */
  postedAt?: number;
  inStock?: boolean;
  /** Price-comparison sites: the shop category ("vaizdo plokštės", "kietieji diskai"). */
  shopCategory?: string;
}

export const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "lt-LT,lt;q=0.9,en;q=0.8",
};

export async function fetchHtml(url: string): Promise<string> {
  return (await fetchPage(url)).html;
}

/** Like fetchHtml, but also returns the URL after redirects. */
export async function fetchPage(url: string): Promise<{ html: string; finalUrl: string }> {
  const res = await fetch(url, { headers: BROWSER_HEADERS, redirect: "follow" });
  if (!res.ok) throw new Error(`${new URL(url).host} answered HTTP ${res.status}`);
  const html = await res.text();
  if (/<title>\s*(Just a moment|Attention Required)/i.test(html)) {
    throw new Error(`${new URL(url).host} showed a bot check`);
  }
  return { html, finalUrl: res.url || url };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " ", euro: "€" };

export function decode(s: string): string {
  return s
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
}

export function stripTags(s: string): string {
  return decode(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

/** "1 234,50 €" / "641.90€" / "690 €" -> number. Null when no price ("Kaina sutartinė"). */
export function parsePrice(s: string | undefined | null): number | null {
  if (!s) return null;
  const m = s.replace(/ /g, " ").match(/(\d[\d\s]*(?:[.,]\d{1,2})?)\s*(?:€|eur)/i);
  if (!m) return null;
  const n = parseFloat(m[1].replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function abs(base: string, href: string): string {
  return new URL(decode(href), base).toString();
}

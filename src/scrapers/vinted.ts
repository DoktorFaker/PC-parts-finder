// Vinted LT and PL, read twice a day from the "Computer parts & components" and
// "Video games & consoles" catalogue pages, newest first.
//
// The requests say who they are (no browser disguise). Vinted's robots.txt allows
// ordinary crawlers on the catalogue. If Vinted refuses (403/429/bot check), the
// error is recorded in /api/status and we leave it at that.
import { decode, type RawListing } from "./common";

export const VINTED_UA = "LT-PC-Deals/1.0 (+https://pc-parts-finder.22piter1.workers.dev; twice-daily price check)";
const PLN_PER_EUR = 4.25;

/** Catalogue pages read on each run: [country, path]. */
export const VINTED_PAGES: [string, string][] = [
  ["lt", "/catalog/3582-computer-parts-and-components"],
  ["pl", "/catalog/3582-computer-parts-and-components"],
  ["lt", "/catalog/3002-video-games-and-consoles"],
];

export async function fetchVintedPage(country: string, path: string): Promise<RawListing[]> {
  const url = `https://www.vinted.${country}${path}?order=newest_first`;
  const res = await fetch(url, {
    headers: { "User-Agent": VINTED_UA, Accept: "text/html", "Accept-Language": country === "pl" ? "pl" : "lt,en;q=0.8" },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`vinted.${country} answered HTTP ${res.status}`);
  const html = await res.text();
  if (/<title>\s*(Just a moment|Attention Required)|captcha-delivery|datadome/i.test(html.slice(0, 5000))) {
    throw new Error(`vinted.${country} showed a bot check`);
  }
  const items = parseVintedHtml(html, country);
  if (!items.length) {
    // Show a little of the page around the first item link, so the parser can be fixed.
    const i = html.search(/items\/\d{6,}/);
    const j = html.search(/amount/);
    const near = (k: number) => (k < 0 ? "-" : html.slice(Math.max(0, k - 250), k + 250).replace(/\s+/g, " "));
    throw new Error(`vinted.${country}: page loaded but no items found (${html.length} bytes) LINK[${near(i)}] PRICE[${near(j)}]`);
  }
  return items;
}

/** Items from a catalogue page: the server-rendered links, or the JSON embedded for the app. */
export function parseVintedHtml(html: string, country: string): RawListing[] {
  const out = new Map<string, RawListing>();
  const toEur = (n: number, cur: string) => (/pln|zł/i.test(cur) ? Math.round((n / PLN_PER_EUR) * 100) / 100 : n);

  // 0) <img src="…" alt="RTX 3060, prekių ženklas: MSI, būklė: Gera, 300.00 €, 315.70 €" data-testid="product-item-id-123--image--img">
  for (const m of html.matchAll(/<img\b[^>]*data-testid="product-item-id-(\d+)--image--img"[^>]*>/g)) {
    const tag = m[0];
    const label = decode(tag.match(/\balt="([^"]*)"/)?.[1] ?? "");
    const title = label.split(/,\s*[^,:]{2,30}:\s/)[0].trim();
    const pm = label.match(/(\d[\d\s]*(?:[.,]\d{1,2})?)\s*(€|zł)/);
    if (!title || !pm) continue;
    const price = toEur(parseFloat(pm[1].replace(/\s/g, "").replace(",", ".")), pm[2]);
    const src = decode(tag.match(/\bsrc="(https:\/\/[^"]+)"/)?.[1] ?? "");
    out.set(m[1], item(m[1], title, price, country, /vinted\.net\//.test(src) ? src : null));
  }

  // 1) <a href="/items/123-slug" title="RTX 3060, brand: MSI, condition: Good, 300.00 €, 315.70 €">
  for (const m of html.matchAll(/<a\b[^>]*href="((?:https:\/\/www\.vinted\.\w+)?\/items\/(\d{6,})[^"]*)"[^>]*>/g)) {
    const tag = m[0];
    const label = decode(tag.match(/\btitle="([^"]*)"/)?.[1] ?? tag.match(/aria-label="([^"]*)"/)?.[1] ?? "");
    if (!label) continue;
    const title = label.split(/,\s*[^,:]{2,30}:\s/)[0].trim();
    const pm = label.match(/(\d[\d\s]*(?:[.,]\d{1,2})?)\s*(€|zł)/);
    if (!title || !pm) continue;
    const price = toEur(parseFloat(pm[1].replace(/\s/g, "").replace(",", ".")), pm[2]);
    const id = m[2];
    if (out.has(id)) continue;
    const near = html.slice(Math.max(0, m.index! - 1500), m.index! + 1500);
    const img = near.match(/(https:\/\/images\d*\.vinted\.net\/[^"'\s]+)/)?.[1] ?? null;
    out.set(id, item(id, title, price, country, img ? decode(img) : null));
  }

  // 2) JSON for the app: {"id":123,"title":"…","price":{"amount":"300.0","currency_code":"EUR"},…,"url":"…"}
  const json = html.replace(/\\"/g, '"').replace(/\\\//g, "/");
  for (const m of json.matchAll(/"id":(\d{6,}),"title":"((?:[^"\\]|\\.){2,200})"/g)) {
    const id = m[1];
    if (out.has(id)) continue;
    const after = json.slice(m.index!, m.index! + 2500);
    const pm = after.match(/"price":\{"amount":"([\d.]+)","currency_code":"(\w+)"/);
    if (!pm) continue;
    const img = after.match(/"url":"(https:\/\/images\d*\.vinted\.net\/[^"]+)"/)?.[1] ?? null;
    let title = m[2];
    try {
      title = JSON.parse(`"${title}"`);
    } catch {
      /* keep raw */
    }
    out.set(id, item(id, title, toEur(parseFloat(pm[1]), pm[2]), country, img));
  }
  return [...out.values()];
}

function item(id: string, title: string, price: number, country: string, image: string | null): RawListing {
  return {
    source: "vinted",
    sourceId: id,
    kind: "used",
    title: decode(title).slice(0, 200),
    price: price > 0 ? price : null,
    url: `https://www.vinted.${country}/items/${id}`,
    image: image ?? undefined,
    city: country === "pl" ? "Polska" : "",
  };
}

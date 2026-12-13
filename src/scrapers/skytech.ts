// skytech.lt - Lithuanian computer parts shop. New offers.
// Search results are table rows: <tr class="productListing [nostock] even|odd">
//   <td class="name"><a href="...-p-769852.html">Name</a></td> ... <strong>641.90€</strong>
import { abs, fetchHtml, parsePrice, stripTags, type RawListing } from "./common";

const BASE = "https://www.skytech.lt/";

export function skytechSearchUrl(query: string): string {
  return `${BASE}search.php?keywords=${encodeURIComponent(query)}`;
}

export function parseSkytech(html: string): RawListing[] {
  const out: RawListing[] = [];
  const rows = html.match(/<tr[^>]*class="productListing[^"]*"[\s\S]*?<\/tr>/g) ?? [];
  for (const row of rows) {
    const link = row.match(/<td class="name">\s*<a href="([^"]+)">([\s\S]*?)<\/a>/);
    if (!link) continue;
    const id = link[1].match(/-p-(\d+)\.html/)?.[1] ?? link[1];
    // Remove a "MODELIS: <code><br />" prefix and a leading "[Ribotas kiekis: ...]" note.
    const title = stripTags(link[2].replace(/MODELIS:[^<]*<br\s*\/?>/i, "")).replace(/^\[[^\]]*\]\s*/, "");
    const strongs = [...row.matchAll(/<strong>([^<]*€)/g)].map((m) => m[1]);
    // When discounted, the first <strong> is the current price.
    const price = parsePrice(strongs[0]);
    out.push({
      source: "skytech",
      sourceId: id,
      kind: "new",
      title,
      price,
      url: abs(BASE, link[1]),
      inStock: !/class="productListing[^"]*nostock/.test(row),
    });
  }
  return out;
}

export async function searchSkytech(query: string): Promise<RawListing[]> {
  return parseSkytech(await fetchHtml(skytechSearchUrl(query)));
}

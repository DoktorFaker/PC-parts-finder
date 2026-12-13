// kaina24.lt - Lithuanian price comparison (many shops). New offers, cheapest shop price.
// Search results: <div class="product-item"> with <h2><a href=".." title="Name">, a shop
// category tag (<a class="product-tag">BIOSTAR vaizdo plokštės</a>) and <p class="price">nuo 518.28 €</p>.
import { decode, fetchHtml, parsePrice, stripTags, type RawListing } from "./common";

const BASE = "https://www.kaina24.lt";

export function kaina24SearchUrl(query: string): string {
  return `${BASE}/search?q=${encodeURIComponent(query)}`;
}

export function parseKaina24(html: string): RawListing[] {
  const out: RawListing[] = [];
  const parts = html.split(/<div class="product-item"\s*>/).slice(1);
  for (const chunk of parts) {
    const block = chunk.slice(0, 5000);
    const link = block.match(/<h2>\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    const url = link[1];
    const id = url.match(/\/p\/([^/]+)\/?/)?.[1] ?? url;
    const tag = stripTags(block.match(/class="product-tag">([\s\S]*?)<\/a>/)?.[1] ?? "");
    const priceText = stripTags(block.match(/<p class="price">([\s\S]*?)<\/p>/)?.[1] ?? "");
    const image = block.match(/data-src="(https?:\/\/[^"]+)"/)?.[1];
    out.push({
      source: "kaina24",
      sourceId: id,
      kind: "new",
      title: decode(stripTags(link[2])),
      price: parsePrice(priceText.replace(/^nuo\s*/i, "")),
      url,
      image,
      shopCategory: tag.toLowerCase(),
    });
  }
  return out;
}

export async function searchKaina24(query: string): Promise<RawListing[]> {
  return parseKaina24(await fetchHtml(kaina24SearchUrl(query)));
}

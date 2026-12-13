// varle.lt - large Lithuanian electronics retailer. New offers.
// Search results are <div class="GRID_ITEM" data-ga4-item-id=".." data-ga4-item-name=".." data-ga4-price="899.99">
import { abs, decode, fetchHtml, type RawListing } from "./common";

const BASE = "https://www.varle.lt";

export function varleSearchUrl(query: string): string {
  return `${BASE}/search/?q=${encodeURIComponent(query)}`;
}

export function parseVarle(html: string): RawListing[] {
  const out: RawListing[] = [];
  const parts = html.split(/<div\s+class="GRID_ITEM"/).slice(1);
  for (const chunk of parts) {
    const block = chunk.slice(0, 8000);
    const id = block.match(/data-ga4-item-id="([^"]+)"/)?.[1];
    const name = block.match(/data-ga4-item-name="([^"]+)"/)?.[1];
    const price = parseFloat(block.match(/data-ga4-price="([\d.]+)"/)?.[1] ?? "");
    const href = block.match(/<a\s+href="([^"]+\.html)"/)?.[1];
    const image = block.match(/<img[^>]+class="product-img primary-img"[^>]+src="([^"]+)"/)?.[1];
    if (!id || !name || !href) continue;
    out.push({
      source: "varle",
      sourceId: id,
      kind: "new",
      title: decode(name),
      price: Number.isFinite(price) && price > 0 ? price : null,
      url: abs(BASE, href),
      image: image ? abs(BASE, image) : undefined,
      inStock: !/out-of-stock|nera-prekyboje|Prekės neturime/i.test(block),
    });
  }
  return out;
}

export async function searchVarle(query: string): Promise<RawListing[]> {
  return parseVarle(await fetchHtml(varleSearchUrl(query)));
}

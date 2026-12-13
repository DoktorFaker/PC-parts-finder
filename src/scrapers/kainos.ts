// kainos.lt - Lithuanian price comparison (many shops). New offers.
// The search page carries a JSON-LD ItemList of Products: a product page
// (/vaizdo-plokstes/...-v123, AggregateOffer lowPrice) or a single shop offer
// (/redirect-to-shop?offer_id=.., Offer price + seller).
import { fetchHtml, type RawListing } from "./common";

const BASE = "https://www.kainos.lt";

export function kainosSearchUrl(query: string): string {
  return `${BASE}/paieska?q=${encodeURIComponent(query)}`;
}

interface LdProduct {
  name?: string;
  url?: string;
  image?: string;
  offers?: { lowPrice?: number; price?: number; availability?: string; seller?: { name?: string } };
}

export function parseKainos(html: string): RawListing[] {
  const out: RawListing[] = [];
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    let data: { "@graph"?: Array<{ "@type": string; itemListElement?: Array<{ item: LdProduct }> }> };
    try {
      data = JSON.parse(m[1]);
    } catch {
      continue;
    }
    const list = data["@graph"]?.find((g) => g["@type"] === "ItemList");
    for (const { item } of list?.itemListElement ?? []) {
      if (!item?.name || !item.url) continue;
      const price = Number(item.offers?.lowPrice ?? item.offers?.price);
      const path = new URL(item.url, BASE).pathname;
      const id = item.url.match(/-v(\d+)$/)?.[1] ?? item.url.match(/offer_id=(\d+)/)?.[1] ?? item.url;
      const seller = item.offers?.seller?.name;
      out.push({
        source: "kainos",
        sourceId: id,
        kind: "new",
        title: item.name.trim(),
        // Absurd prices (a 132,000 € graphics card) are listing errors.
        price: Number.isFinite(price) && price > 0 && price < 20000 ? price : null,
        url: item.url,
        image: item.image && !item.image.includes("no_photo") ? item.image : undefined,
        city: seller || undefined,
        // Product pages carry the category in the path; single shop offers don't.
        shopCategory: path.startsWith("/redirect-to-shop") ? undefined : path.split("/")[1].replace(/-/g, " "),
        inStock: !item.offers?.availability || /InStock/.test(item.offers.availability),
      });
    }
    if (list) break;
  }
  return out;
}

export async function searchKainos(query: string): Promise<RawListing[]> {
  return parseKainos(await fetchHtml(kainosSearchUrl(query)));
}

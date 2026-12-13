// One skelbiu.lt listing page, read so the offer can be shown inside our site.
// The page carries a schema.org Product block (JSON-LD) with name, photos,
// full description, price and condition; the rest comes from simple markup:
//   <span class="main-city">Vilnius</span>  <span class="stats-added">Atnaujintas prieš 2 min.</span>
//   <span class="stats-read">166</span>     <div class="dataText">Būklė:</div><div class="dataInfo">Naudota</div>
import { decode, fetchPage, stripTags } from "./common";

export interface SkelbiuItem {
  id: string;
  url: string;
  title: string;
  description: string;
  price: number | null;
  images: string[];
  condition: "used" | "new" | null;
  available: boolean;
  city: string | null;
  updated: string | null;
  views: number | null;
  params: Array<[string, string]>;
}

export function skelbiuItemUrl(id: string): string {
  return `https://m.skelbiu.lt/skelbimai/${encodeURIComponent(id)}.html`;
}

export function parseSkelbiuItem(html: string, url: string): SkelbiuItem | null {
  let ld: Record<string, any> | null = null;
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      if (j["@type"] === "Product") ld = j;
    } catch {
      // ignore broken blocks
    }
  }
  const h1 = html.match(/<h1[^>]*class="item-title"[^>]*>([\s\S]*?)<\/h1>/)?.[1];
  const title = (ld?.name as string) || (h1 ? stripTags(h1) : "");
  if (!title) return null;
  const offer = ld?.offers ?? {};
  const priceText = stripTags(html.match(/<div id="price">([\s\S]*?)<\/div>/)?.[1] ?? "");
  const price =
    typeof offer.price === "number" ? offer.price : parseFloat(priceText.replace(/[^\d,.]/g, "").replace(",", ".")) || null;
  const images = (Array.isArray(ld?.image) ? ld!.image : ld?.image ? [ld.image] : []) as string[];
  const params: Array<[string, string]> = [];
  for (const m of html.matchAll(/<div class="dataText">([\s\S]*?)<\/div>\s*<div class="dataInfo">([\s\S]*?)<\/div>/g)) {
    params.push([stripTags(m[1]).replace(/:$/, ""), stripTags(m[2])]);
  }
  const condText = params.find(([k]) => /būklė/i.test(k))?.[1] ?? "";
  const condition = /UsedCondition/.test(offer.itemCondition ?? "") || /naudot/i.test(condText)
    ? "used"
    : /NewCondition/.test(offer.itemCondition ?? "") || /nauj/i.test(condText)
      ? "new"
      : null;
  const views = parseInt(stripTags(html.match(/<span class="stats-read">([\s\S]*?)<\/span>/)?.[1] ?? ""), 10);
  return {
    id: url.match(/-(\d+)\.html/)?.[1] ?? url,
    url: (offer.url as string) || url.replace("://m.skelbiu.lt", "://www.skelbiu.lt"),
    title: decode(title),
    description: decode(String(ld?.description ?? "")).trim(),
    price,
    images,
    condition,
    available: !/OutOfStock|SoldOut/.test(offer.availability ?? "") && !/>\s*Parduota\s*</.test(html),
    city: stripTags(html.match(/<span class="main-city">([\s\S]*?)<\/span>/)?.[1] ?? "") || null,
    updated: stripTags(html.match(/<span class="stats-added">([\s\S]*?)<\/span>/)?.[1] ?? "") || null,
    views: Number.isFinite(views) ? views : null,
    params,
  };
}

/** Fetch by our stored listing URL (www or m. host). */
export async function fetchSkelbiuItem(listingUrl: string): Promise<SkelbiuItem | null> {
  const url = listingUrl.replace("://www.skelbiu.lt", "://m.skelbiu.lt");
  const { html, finalUrl } = await fetchPage(url);
  // A removed listing redirects to a search or category page.
  if (!/\d+\.html/.test(finalUrl)) return null;
  return parseSkelbiuItem(html, finalUrl);
}

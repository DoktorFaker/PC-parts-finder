import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseKaina24 } from "../src/scrapers/kaina24";
import { parseKainos } from "../src/scrapers/kainos";
import { classify } from "../src/scrape";

const clean = (l: { flags: string[] }) => !l.flags.length;

describe("kaina24.lt", () => {
  const items = parseKaina24(readFileSync(new URL("./fixtures/kaina24.html", import.meta.url), "utf8"));
  it("reads name, cheapest price, image and shop category", () => {
    expect(items).toHaveLength(4);
    expect(items[0]).toMatchObject({
      source: "kaina24", kind: "new", title: "Biostar GeForce RTX 3070 VN3716RM82 8GB DDR6", price: 518.28,
      url: "https://www.kaina24.lt/p/biostar-geforce-rtx-3070-vn3716rm82-8gb-ddr6/", shopCategory: "biostar vaizdo plokštės",
    });
  });
  it("keeps only the real RTX 3070 card", () => {
    const ok = items.map((i) => classify(i, "gpu")).filter((c) => c.partId === "rtx-3070" && clean(c));
    expect(ok.map((c) => c.price)).toEqual([518.28]);
  });
});

// Shape of kainos.lt's JSON-LD (2026-12-13), shortened.
const ld = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebPage", name: "Rtx 3070 kaina" },
    {
      "@type": "ItemList",
      itemListElement: [
        { item: { "@type": "Product", name: "Actina PC AMD Ryzen 7 5800X, 16GB DDR4, 1TB SSD, NVIDIA GeForce RTX 5070, Midi Tower", url: "https://www.kainos.lt/stacionarus-kompiuteriai/actina-pc-v4318024", offers: { "@type": "AggregateOffer", lowPrice: 1914.12 } } },
        { item: { "@type": "Product", name: "Graphics Card|BIOSTAR|NVIDIA|GeForce RTX 3070|1500 MHz|8GB|GDDR6|256 bit|PCI Express x16 4.0|Active|VN3716RM82", url: "https://www.kainos.lt/redirect-to-shop?offer_id=509253342&ts=1&cs=a", image: "https://kainos-img.dgn.lt/x.jpg", offers: { "@type": "Offer", price: 561.68, availability: "https://schema.org/InStock", seller: { name: "bigbox.lt" } } } },
        { item: { "@type": "Product", name: "95 mm T129215SU vaizdo plokštės aušintuvas ASUS ROG STRIX OC GeForce RTX 3060 Ti 3070 3080 3090 Ventiliatorius", url: "https://www.kainos.lt/redirect-to-shop?offer_id=456231224&ts=1&cs=b", image: "https://static.kainos.lt/static/images/no_photo.svg", offers: { "@type": "Offer", price: 45.36, seller: { name: "Jusuprekes.lt" } } } },
        { item: { "@type": "Product", name: "Biostar GeForce RTX 3070, 8GB GDDR6 VN3716RM82", url: "https://www.kainos.lt/vaizdo-plokstes/biostar-geforce-rtx-3070-v3036915", offers: { "@type": "AggregateOffer", lowPrice: 519, highPrice: 600 } } },
        { item: { "@type": "Product", name: "Zotac GAMING GeForce RTX 3070 Ti Trinity OC", url: "https://www.kainos.lt/vaizdo-plokstes/zotac-v2584032", offers: { "@type": "AggregateOffer", lowPrice: 132077.61 } } },
      ],
    },
  ],
};
const kainosHtml = `<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body></body></html>`;

describe("kainos.lt", () => {
  const items = parseKainos(kainosHtml);
  it("reads products and single shop offers from JSON-LD", () => {
    expect(items).toHaveLength(5);
    expect(items[1]).toMatchObject({ source: "kainos", sourceId: "509253342", price: 561.68, city: "bigbox.lt", shopCategory: undefined, inStock: true });
    expect(items[2].image).toBeUndefined();
    expect(items[3]).toMatchObject({ sourceId: "3036915", price: 519, shopCategory: "vaizdo plokstes" });
    expect(items[4].price).toBeNull(); // 132,077 € is a listing error
  });
  it("keeps the cards, drops the PC and the fan", () => {
    const ok = items.map((i) => classify(i, "gpu")).filter((c) => c.partId === "rtx-3070" && clean(c) && c.price);
    expect(ok.map((c) => c.price)).toEqual([561.68, 519]);
  });
});

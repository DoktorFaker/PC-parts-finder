import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseSkelbiuItem } from "../src/scrapers/skelbiuItem";

describe("skelbiu listing page", () => {
  it("reads title, photos, description, price, condition, city, views", () => {
    const html = readFileSync(new URL("./fixtures/skelbiu-item.html", import.meta.url), "utf8");
    const it = parseSkelbiuItem(html, "https://m.skelbiu.lt/skelbimai/found-edition-rtx-3070-88521898.html")!;
    expect(it).toMatchObject({
      id: "88521898",
      url: "https://www.skelbiu.lt/skelbimai/found-edition-rtx-3070-88521898.html",
      title: "Found edition Rtx 3070",
      description: "Viskas kuo puikiausiai veikia viena iš retesnių versijų & dėžutė yra",
      price: 400,
      condition: "used",
      available: true,
      city: "Vilnius",
      updated: "Atnaujintas prieš 2 min.",
      views: 166,
      params: [["Būklė", "Naudota"]],
    });
    expect(it.images).toHaveLength(2);
  });
});

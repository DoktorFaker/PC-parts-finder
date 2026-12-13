import { describe, expect, it } from "vitest";
import { classifyConsole } from "../src/data/consoles";
import { parsePostedAge } from "../src/scrapers/skelbiu";
import { classifyConsoleListing } from "../src/scrape";

// Titles seen in skelbiu's consoles section on 2026-12-13.
describe("consoles", () => {
  const cases: Array<[string, string | null, string[]]> = [
    ["Nauja ps5 slim su garantija", "ps5", []],
    ["Playstation 5 Slim Disc 1tb + Gta V + Gt7", "ps5", []],
    ["Ps5 Pro 2TB", "ps5-pro", []],
    ["Playstation 4 pro versija", "ps4-pro", []],
    ["Sony Playstation 4 Slim", "ps4", []],
    ["Xbox One konsolė -100€", "xbox-one", []],
    ["Xbox Series S 512GB", "xbox-series-s", []],
    ["Nintendo Switch OLED", "switch-oled", []],
    ["Steam Deck 512", "steam-deck", []],
    ["Retro žaidimų konsolės! Platus pasirinkimas!", "retro", []],
    ["PS5 su 2 pulteliais", "ps5", []],
    ["Ps5 + žaidimai", "ps5", []],
    ["PS5 pultelis su krovikliu", "accessory", []],
    ["FIFA 24 PS4 žaidimas", "accessory", []],
    ["Sony Playstation 4/5 konsolių/žaidimų parduotuvė", "ps4", ["shop"]],
    ["Keisčiau savo ps5 į Jūsų ps4 pro, slim, fat, xbox", "ps5", ["wanted"]],
  ];
  for (const [title, id, flags] of cases)
    it(title, () => {
      const c = classifyConsole(title);
      expect(c.partId).toBe(id);
      expect(c.flags).toEqual(flags);
    });

  it("keeps 'with box' offers and hides broken / wanted ones", () => {
    const base = { source: "skelbiu" as const, sourceId: "1", kind: "used" as const, price: 300, url: "u" };
    expect(classifyConsoleListing({ ...base, title: "PS5 su dėže" })).toMatchObject({ category: "console", partId: "ps5", flags: [] });
    expect(classifyConsoleListing({ ...base, title: "Neveikiantis PS4" }).flags).toContain("junk");
    expect(classifyConsoleListing({ ...base, title: "Perku PS5" }).flags).toContain("wanted");
  });
});

describe("posted age", () => {
  const now = Date.UTC(2026, 11, 13, 15) / 1000;
  it("reads skelbiu's relative and dated times", () => {
    expect(parsePostedAge("prieš 5 min.", now)).toBe(now - 300);
    expect(parsePostedAge("prieš 2 val.", now)).toBe(now - 7200);
    expect(parsePostedAge("prieš 1 d.", now)).toBe(now - 86400);
    expect(parsePostedAge("gruodžio 09 d.", now)).toBe(Date.UTC(2026, 11, 9, 12) / 1000);
    // A date "later this year" is last year.
    expect(parsePostedAge("gruodžio 20 d.", now)).toBe(Date.UTC(2025, 11, 20, 12) / 1000);
    expect(parsePostedAge(undefined, now)).toBeNull();
    expect(parsePostedAge("something else", now)).toBeNull();
  });
});

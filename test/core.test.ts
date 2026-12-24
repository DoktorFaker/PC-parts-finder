import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { isWholeSystem, matchTitle } from "../src/lib/match";
import { parseSkelbiu } from "../src/scrapers/skelbiu";
import { parseVarle } from "../src/scrapers/varle";
import { parseSkytech } from "../src/scrapers/skytech";
import { parsePrice } from "../src/scrapers/common";
import { estimateFps, fpsTable, recommendedResolution } from "../src/lib/fps";
import { bottleneck, buildReport, psuWatts } from "../src/lib/advisor";
import { GPU_BY_ID } from "../src/data/gpus";
import { CPU_BY_ID } from "../src/data/cpus";
import { GAMES } from "../src/data/games";
import { classify } from "../src/scrape";

describe("GPU memory variants", () => {
  it("keeps the FPS reference capacity in each group and leaves sibling models alone", () => {
    for (const [id, gb, options] of [
      ["rtx-3060", 12, [8, 12]],
      ["rtx-4060-ti", 8, [8, 16]],
      ["rtx-5060-ti", 16, [8, 16]],
    ] as const) {
      const gpu = GPU_BY_ID.get(id)!;
      expect(gpu.vram).toBe(gb);
      expect(gpu.vramOptions).toEqual(options);
      expect(gpu.vramOptions).toContain(gpu.vram);
    }
    for (const id of ["rtx-3060-ti", "rtx-4060", "rtx-5060"]) {
      expect(GPU_BY_ID.get(id)!.vramOptions).toBeUndefined();
    }
  });
});

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

describe("matchTitle - GPUs", () => {
  const cases: Array<[string, string | null]> = [
    ["Msi Rtx 3060 12gb", "rtx-3060"],
    ["Rtx 3060 Ti", "rtx-3060-ti"],
    ["Gigabyte RTX3060TI Eagle", "rtx-3060-ti"],
    ["Vaizdo plokštė ASUS Dual GeForce RTX5060Ti 16GB GDDR7", "rtx-5060-ti"],
    ["MSI GeForce RTX 4070 Ti SUPER 16G", "rtx-4070-ti-super"],
    ["RTX 4070 Super Founders", "rtx-4070-super"],
    ["Asus TUF RTX 4070 Ti", "rtx-4070-ti"],
    ["Sapphire Pulse RX 6600", "rx-6600"],
    ["Sapphire Nitro+ RX 6600 XT", "rx-6600-xt"],
    ["RX 7900 XTX Nitro", "rx-7900-xtx"],
    ["RX 7900 XT", "rx-7900-xt"],
    ["Sapphire RX580 8GB", "rx-580"],
    ["Intel Arc B580 Limited", "arc-b580"],
    ["GTX 1660 Super", "gtx-1660-super"],
    ["Asus X570 motinine", null],
    ["Corsair 16GB DDR4 3600", null],
  ];
  it.each(cases)("%s -> %s", (title, id) => {
    expect(matchTitle(title, "gpu").part?.id ?? null).toBe(id);
  });

  it("flags wanted, swap, multi-item and full PC listings", () => {
    expect(matchTitle("Nupirkčiau Rtx 4060 arba 3060/3060ti/3070", "gpu").flags).toContain("wanted");
    expect(matchTitle("Keičiu Rx 6650 XT į Rtx 3060", "gpu").flags).toContain("wanted");
    expect(matchTitle("Gtx 970 4gb, Rtx 3060 12gb", "gpu").flags).toEqual([]); // 970 is not tracked
    expect(matchTitle("RTX 3060 + RTX 3070", "gpu").flags).toContain("multi");
    expect(matchTitle("Ryzen 5 5600g kompiuteris su Rtx 3060 Ti", "gpu").flags).toContain("system");
    expect(matchTitle("Ryzen 5 7600 procesorius", "gpu").flags).toContain("other-category");
  });
});

describe("matchTitle - CPUs", () => {
  const cases: Array<[string, string | null]> = [
    ["AMD Ryzen 5 5600X BOX", "r5-5600x"],
    ["Ryzen 5 5600", "r5-5600"],
    ["Ryzen 5 5600G su aušintuvu", "r5-5600g"],
    ["AMD Ryzen 7 5800X3D", "r7-5800x3d"],
    ["Ryzen 7 7800X3D", "r7-7800x3d"],
    ["Intel Core i5-12400F", "i5-12400f"],
    ["i5 12400", "i5-12400f"],
    ["Intel i7-13700KF", "i7-13700k"],
    ["Intel Core Ultra 7 265K", "cu7-265k"],
    ["i5-14600K", "i5-14600k"],
  ];
  it.each(cases)("%s -> %s", (title, id) => {
    expect(matchTitle(title, "cpu").part?.id ?? null).toBe(id);
  });
  it("rejects GPU listings in CPU searches", () => {
    expect(matchTitle("Radeon RX 7600", "cpu").flags).toContain("other-category");
  });
});

describe("parsers", () => {
  it("parses skelbiu list", () => {
    const items = parseSkelbiu(fx("skelbiu.html"));
    expect(items.map((i) => i.sourceId)).toEqual(["88760001", "88760002", "88760003", "88760005"]);
    expect(items[0]).toMatchObject({
      title: "Msi Rtx 3060 12gb",
      price: 350,
      city: "Kaunas",
      posted: "prieš 1 d.",
      kind: "used",
      url: "https://www.skelbiu.lt/skelbimai/msi-rtx-3060-12gb-88760001.html",
      image: "https://skelbiu-img.dgn.lt/1_23_1/msi-rtx-3060.jpg",
    });
    expect(items[1]).toMatchObject({ price: 1350.5, kind: "new" });
    expect(items[3].price).toBeNull();
  });

  it("parses varle list", () => {
    const items = parseVarle(fx("varle.html"));
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ sourceId: "44623312", price: 899.99, kind: "new" });
    expect(items[1].title).toBe("Gigabyte GeForce RTX 5060 WINDFORCE OC 8 GB & DLSS4");
    expect(items[1].image).toBe("https://www.varle.lt/static/uploads/products/x.webp");
  });

  it("parses skytech list", () => {
    const items = parseSkytech(fx("skytech.html"));
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      sourceId: "769852",
      title: "MSI GEFORCE RTX 5060 Ti 8GB VENTUS 2X OC PLUS",
      price: 641.9,
      inStock: true,
    });
    expect(items[1]).toMatchObject({ price: 644, inStock: false });
  });

  it("parses prices", () => {
    expect(parsePrice("690 €")).toBe(690);
    expect(parsePrice("1 234,50 €")).toBe(1234.5);
    expect(parsePrice("641.90€")).toBe(641.9);
    expect(parsePrice("Kaina sutartinė")).toBeNull();
  });

  it("classifies scraped listings to the searched part", () => {
    const [a, b] = parseSkelbiu(fx("skelbiu.html")).map((r) => classify(r, "gpu"));
    expect(a.partId).toBe("rtx-3060");
    expect(a.flags).toEqual([]);
    expect(b.partId).toBe("rtx-3060-ti");
  });
});

describe("fps + advisor", () => {
  const g3060 = GPU_BY_ID.get("rtx-3060")!;
  const g4090 = GPU_BY_ID.get("rtx-4090")!;
  const r5600x = CPU_BY_ID.get("r5-5600x")!;
  const r9800 = CPU_BY_ID.get("r7-9800x3d")!;
  const cs2 = GAMES.find((g) => g.id === "cs2")!;
  const elden = GAMES.find((g) => g.id === "eldenring")!;

  it("reproduces the reference point", () => {
    const cyber = GAMES.find((g) => g.id === "cyberpunk")!;
    expect(estimateFps(cyber, g3060, 100, "1080p").fps).toBe(60);
  });
  it("is CPU limited in esports titles with a fast GPU", () => {
    expect(estimateFps(cs2, g4090, r5600x.score, "1080p").limitedBy).toBe("cpu");
  });
  it("respects engine caps", () => {
    expect(estimateFps(elden, g4090, r9800.score, "1080p")).toMatchObject({ fps: 60, limitedBy: "cap" });
  });
  it("lowers FPS with resolution", () => {
    const t = fpsTable(g3060, r5600x);
    const row = t.find((r) => r.gameId === "cyberpunk")!;
    expect(row.results[0].fps).toBeGreaterThan(row.results[1].fps);
    expect(row.results[1].fps).toBeGreaterThan(row.results[2].fps);
  });
  it("recommends sensible resolutions", () => {
    expect(recommendedResolution(GPU_BY_ID.get("gtx-1050-ti")!)).toBeNull();
    expect(recommendedResolution(g4090)).toBe("4k");
  });
  it("detects a weak CPU for a top GPU", () => {
    expect(bottleneck(CPU_BY_ID.get("i3-10100f")!, g4090).rating).toBe("cpu-weak");
    expect(bottleneck(r5600x, g3060).rating).toBe("balanced");
  });
  it("sizes the PSU", () => {
    expect(psuWatts(r5600x, g3060)).toBe(550);
    expect(psuWatts(r9800, g4090)).toBeGreaterThanOrEqual(1000);
  });
  it("suggests CPUs for every GPU", () => {
    for (const id of ["rtx-3060", "rtx-4090", "rtx-5090", "gtx-1050-ti"]) {
      const r = buildReport(null, GPU_BY_ID.get(id)!);
      expect((r.cpuSuggestions as string[]).length, id).toBeGreaterThan(0);
    }
  });
});

describe("live-page regressions", () => {
  it("decodes &euro; prices from raw skelbiu HTML", () => {
    expect(parsePrice("70 €")).toBe(70);
    const html = `<a href="/skelbimai/x-1.html" class="js-cfuser-link standard-list-item mobile" data-item-id="1"><div class="title">Ryzen 5 5600</div><div class="price">95 &euro;</div><div class="second-line">Vilnius, prieš 2 d.</div></a>`;
    expect(parseSkelbiu(html)[0].price).toBe(95);
  });
  it("keeps Ryzen CPUs that mention Radeon graphics", () => {
    const r = matchTitle("Procesorius CPU AMD Ryzen 7 7800X3D 4200 MHz Socket SAM5 120 Watts GPU Radeon OEM", "cpu");
    expect(r.part?.id).toBe("r7-7800x3d");
    expect(r.flags).toEqual([]);
  });
  it("flags varle listings outside the part's shop category", () => {
    const pc = classify(
      { source: "varle", sourceId: "1", kind: "new", price: 2499, title: "Žaidimų kompiuteris Ryzen 7 7800X3D + RX 9070XT", url: "https://www.varle.lt/stacionarus-kompiuteriai/x--1.html" },
      "cpu",
    );
    expect(pc.flags.length).toBeGreaterThan(0);
    const cpu = classify(
      { source: "varle", sourceId: "2", kind: "new", price: 299.7, title: "Procesorius AMD AM5 Ryzen 7 7800X3D", url: "https://www.varle.lt/procesoriai/x--2.html" },
      "cpu",
    );
    expect(cpu.flags).toEqual([]);
  });
});

describe("skytech model prefix", () => {
  it("drops the MODELIS prefix", () => {
    const html = `<tr class="productListing nostock odd"><td class="name"><a href="x-p-694751.html">MODELIS: VCG4070S12DFXPB1-O<br />PNY GEFORCE RTX 4070 SUPER 12GB VERTO</a></td><td><strong>864.00€</strong></td></tr>`;
    expect(parseSkytech(html)[0]).toMatchObject({ title: "PNY GEFORCE RTX 4070 SUPER 12GB VERTO", price: 864, inStock: false });
  });
});

describe("good-for labels", () => {
  it("calls an RTX 3060 a 1080p card", () => {
    expect(recommendedResolution(GPU_BY_ID.get("rtx-3060")!)).toBe("1080p");
  });
});

describe("parts only, never whole PCs", () => {
  const sys: string[] = [
    "Žaidimų kompiuteris Ryzen 5 5600, RTX 3060",
    "Kompiuteris i5-12400F RTX 4060",
    "Stacionarus kompiuteris | RPC Gaming | AMD Ryzen 7 7800X3D | RX 7600",
    "Gaming PC RTX 3070 Ti",
    "Asus TUF Dash F15 laptop RTX 3060",
    "Nešiojamas kompiuteris Lenovo Legion RTX 4060",
  ];
  it.each(sys)("%s is a whole system", (t) => expect(isWholeSystem(t)).toBe(true));
  const parts: string[] = [
    "Vaizdo plokštė kompiuteriui MSI RTX 3060 12GB",
    "Procesorius AMD Ryzen 7 7800X3D",
    "Kingston 16GB DDR4 3200 nešiojamam kompiuteriui",
    "PC dalys: RTX 3060",
    "Corsair RM750e 750W maitinimo blokas",
  ];
  it.each(parts)("%s is a part", (t) => expect(isWholeSystem(t)).toBe(false));
  it("flags shop listings from computer categories", () => {
    expect(isWholeSystem("Varlė Gaming Ryzen 7", "https://www.varle.lt/stacionarus-kompiuteriai/x--1.html")).toBe(true);
    expect(isWholeSystem("Asus RTX 5060", "https://www.varle.lt/vaizdo-plokstes/x--2.html")).toBe(false);
  });
});

describe("junk listings", () => {
  it("hides boxes, broken cards and bulk buyers", () => {
    expect(matchTitle("Dezutes nuo Rtx3060ti. Rtx3070. Rtx3080.", "gpu").flags).toContain("junk");
    expect(matchTitle("Superku sugedusias vaizdo kortas (Gpu)", "gpu").flags).toContain("wanted");
    expect(matchTitle("Zotac Geforce Rtx 3070 Ti 8gb", "gpu").flags).toEqual([]);
  });
});

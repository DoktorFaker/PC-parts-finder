import { describe, expect, it } from "vitest";
import { detectType } from "../src/lib/categorize";
import { matchSpec } from "../src/data/storage";
import { classifyAny } from "../src/scrape";

// Real titles from skelbiu.lt "Stacionariems kompiuteriams" (2026-12-13).
const TYPES: Array<[string, string]> = [
  ["Geforce Rtx 3050 Windforce Oc V2", "gpu"],
  ["Rx 9060 XT 16gb Swift – nauja, 2 metų garantija", "gpu"],
  ["Samsung 990 EVO Plus 1tb Nvme M.2 SSD", "ssd"],
  ["Gigabyte Geforce Rtx 5090 Gaming Oc 32gb Ddr7", "gpu"],
  ["Naujas ryzen 5 3600", "cpu"],
  ["Asrock B650m Lizdas Am5 Ryzen 7xxx, 8xxx, 9xxx", "motherboard"],
  ["2tb Lexar Nq790 Pcie SSD + garantija", "ssd"],
  ["Arctic fan 140 mm", "cooling"],
  ["HDD wd 14tb", "hdd"],
  ["Corsair Hx 1200", "psu"],
  ["Corsair Sf850l - Sfx 850w", "psu"],
  ["Xpg Lancer Blade Rgb 32gb Ddr5 6000", "ram"],
  ["Motininė plokštė su procesoriumi.", "motherboard"],
  ["Intel Core i7-13700kf su LT garantija", "cpu"],
  ["Ventiliatorius Noctua Nf-a20 Pwm", "cooling"],
  ["Procesorius Amd Ryzen 9 3900x", "cpu"],
  ["Lian Li Q58 mitx korpusas", "case"],
  ["Ddr 4, 16 GB (2x8), 2400 cl17", "ram"],
  ["Corsair Vengeance Rgb Pro 32gb (2x16gb) Ddr4 3200m", "ram"],
  ["Seagate Barracuda 2tb HDD kietasis diskas", "hdd"],
  ["Ryzen 5 5600 su aušintuvu", "cpu"],
  ["Amd Wraith Stealth Cpu aušintuvas – Am4 / Am5", "cooling"],
  ["Asus Rog Strix B550-F Gaming", "motherboard"],
  ["Corsair RM750e 750W maitinimo blokas", "psu"],
  ["My Cloud Ex2 Ultra", "other"],
];

describe("detectType", () => {
  it.each(TYPES)("%s -> %s", (title, type) => expect(detectType(title)).toBe(type));
});

describe("matchSpec", () => {
  const ok: Array<[string, "ram" | "ssd" | "hdd", string | null]> = [
    ["Corsair Vengeance Lpx 16gb Ddr4 RAM", "ram", "ddr4-16gb"],
    ["16gb (2x8) ddr4 2666mhz Patriot", "ram", "ddr4-16gb"],
    ["Corsair Vengeance Ddr4 16gb RAM (8x2)", "ram", "ddr4-16gb"],
    ["Corsair Vengeance Rgb Pro 32gb (2x16gb) Ddr4 3200m", "ram", "ddr4-32gb"],
    ["Adata Xpg Lancer Rgb Ddr5 6000mhz 2x32gb 64gb Cl30", "ram", "ddr5-64gb"],
    ["Ddr 4, 16 GB (2x8), 2400 cl17", "ram", "ddr4-16gb"],
    ["Samsung 990 EVO Plus 1tb Nvme M.2 SSD", "ssd", "nvme-1tb"],
    ["2tb Lexar Nq790 Pcie SSD + garantija", "ssd", "nvme-2tb"],
    ["Samsung 870 EVO 500GB SATA SSD", "ssd", "sata-500gb"],
    ["Kingston A400 480gb SSD", "ssd", "sata-500gb"],
    ["Seagate Barracuda 2tb HDD kietasis diskas", "hdd", "hdd-2tb"],
    ["Kietasis diskas Toshiba S300 Surveillance 2TB, 3.5\", SATA III, 5400 aps/min", "hdd", "hdd-2tb"],
  ];
  it.each(ok)("%s -> %s", (title, cat, id) => expect(matchSpec(title, cat).part?.id ?? null).toBe(id));

  it("hides multi-size, server and external listings", () => {
    expect(matchSpec("Naudoti Ddr4 RAM 4gb 8gb 16gb 32gb 3200 2666 2133", "ram").flags).toContain("multi");
    expect(matchSpec("16gb 32gb RAM Ddr4 3200mhz 4x8gb Xmp", "ram").flags).toContain("multi");
    expect(matchSpec("SSD M.2 Nvme 256gb–1tb – Lexar, Kingston, Samsung", "ssd").flags).toContain("multi");
    expect(matchSpec("2tb Sas Dell ir Hp diskai serveriams", "hdd").flags).toContain("server");
    expect(matchSpec("Western Digital Kietasis išorinis diskas WD Elements Portable HDD 2TB USB3", "hdd").flags).toContain("external");
    expect(matchSpec("Gigabyte Geforce Rtx 5090 Gaming Oc 32gb Ddr7", "ram").part).toBeNull();
  });
});

describe("classifyAny", () => {
  const base = { source: "skelbiu" as const, sourceId: "1", kind: "used" as const, url: "https://www.skelbiu.lt/x.html" };
  it("matches tracked types to parts and keeps others by type", () => {
    expect(classifyAny({ ...base, title: "Xfx Rx 7800 XT", price: 380 })).toMatchObject({ category: "gpu", partId: "rx-7800-xt", flags: [] });
    expect(classifyAny({ ...base, title: "Corsair Hx 1200", price: 120 })).toMatchObject({ category: "psu", partId: null, flags: [] });
    expect(classifyAny({ ...base, title: "Perku serverinę RAM šimtais", price: 1 }).flags).toContain("wanted");
  });
});

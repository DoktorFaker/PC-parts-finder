import { describe, expect, it, vi, afterEach } from "vitest";
import { parseSkelbiu, queryVariants } from "../src/scrapers/skelbiu";
import { classifyAny, crawlDeep } from "../src/scrape";

const item = (id: number, title: string, details = "") =>
  `<a href="/skelbimai/x-${id}.html" class="js-cfuser-link standard-list-item mobile" data-item-id="${id}">
   <div class="title">${title}</div><div class="price">100 &euro;</div><div class="second-line">Vilnius, prieš 1 val.</div>
   <div class="content-block"><div class="title">${title}</div><div class="first-dataline">${details}</div></div></a>`;
const page = (n: number, start: number) => `<html>${Array.from({ length: n }, (_, i) => item(start + i, `Rtx 3060 #${start + i}`)).join("")}</html>`;

describe("query variants", () => {
  it("tries joined and split spellings", () => {
    expect(queryVariants("RTX3060Ti")).toEqual(expect.arrayContaining(["rtx3060ti", "rtx 3060 ti"]));
    expect(queryVariants("rtx 3060 ti")).toEqual(expect.arrayContaining(["rtx 3060 ti", "rtx3060ti"]));
    expect(queryVariants("ddr4 16gb")).toEqual(expect.arrayContaining(["ddr4 16gb", "ddr 4 16 gb"]));
  });
});

describe("descriptions", () => {
  it("reads the description snippet", () => {
    const [l] = parseSkelbiu(item(1, "Parduodu", "Gigabyte <em>RTX 3060</em> 12GB, mažai naudota"));
    expect(l.details).toBe("Gigabyte RTX 3060 12GB, mažai naudota");
  });
  it("uses the description when the title says nothing", () => {
    const [l] = parseSkelbiu(item(1, "Parduodu vaizdo plokštę", "Gigabyte RTX 3060 12GB, mažai naudota"));
    expect(classifyAny(l)).toMatchObject({ category: "gpu", partId: "rtx-3060", title: "Parduodu vaizdo plokštę" });
    const [m] = parseSkelbiu(item(2, "Parduodu", "Asus TUF B550-Plus, AM4"));
    expect(classifyAny(m).category).toBe("motherboard");
  });
  it("does not trust a description listing several parts", () => {
    const [l] = parseSkelbiu(item(3, "Parduodu", "RTX 3060 ir RTX 3070"));
    expect(classifyAny(l).partId).toBeNull();
  });
});

/** Minimal in-memory stand-in for D1: meta table + count of saved listings. */
function fakeDb() {
  const meta = new Map<string, string>();
  const saved: unknown[][] = [];
  const stmt = (sql: string) => ({
    bind: (...args: unknown[]) => ({
      sql,
      args,
      first: async () => (sql.includes("FROM meta") && meta.has(args[0] as string) ? { value: meta.get(args[0] as string) } : null),
      run: async () => {
        if (sql.includes("INTO meta")) meta.set(args[0] as string, args[1] as string);
        return {};
      },
    }),
  });
  const db = {
    prepare: stmt,
    batch: async (stmts: Array<{ sql: string; args: unknown[] }>) => {
      for (const s of stmts) if (s.sql.includes("INTO listings")) saved.push(s.args);
      return [];
    },
  };
  return { db: db as unknown as D1Database, meta, saved };
}

describe("deep crawl", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("walks the category page by page and starts over after the last page", async () => {
    const pagesAsked: number[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      const n = parseInt(new URL(u).pathname.match(/\/(\d+)$/)?.[1] ?? "1", 10);
      pagesAsked.push(n);
      return new Response(page(n < 6 ? 24 : 10, n * 100));
    });
    const { db, meta, saved } = fakeDb();
    const r1 = await crawlDeep(db, 2, 1000);
    expect(pagesAsked).toEqual([3, 4]);
    expect(r1.nextPage).toBe(5);
    expect(saved.length).toBe(48);
    const r2 = await crawlDeep(db, 6, 2000);
    expect(pagesAsked.slice(2)).toEqual([5, 6]); // page 6 is short = last page
    expect(r2.nextPage).toBe(3);
    expect(meta.get("deep_last_pass")).toBe("2000");
    expect(saved.length).toBe(48 + 24 + 10);
  });

  it("stops when skelbiu redirects a page past the end back to page 1", async () => {
    vi.stubGlobal("fetch", async (u: string) => {
      const n = parseInt(new URL(u).pathname.match(/\/(\d+)$/)?.[1] ?? "1", 10);
      const res = new Response(page(24, n > 4 ? 1 : n * 100));
      if (n > 4) Object.defineProperty(res, "url", { value: "https://m.skelbiu.lt/skelbimai/kompiuterija/kompiuteriu-komponentai/stacionariems-kompiuteriams/" });
      else Object.defineProperty(res, "url", { value: u });
      return res;
    });
    const { db, saved } = fakeDb();
    const r = await crawlDeep(db, 6, 1000);
    expect(r.nextPage).toBe(3);
    expect(r.pagesRead).toBe(3); // pages 3, 4, then 5 redirected
    expect(saved.length).toBe(48);
  });
});

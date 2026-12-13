import { describe, expect, it, vi, beforeEach } from "vitest";
import { createRequire } from "node:module";
// vite can't resolve node:sqlite as an import yet, so load it with require.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string) => any };
type DatabaseSync = any;
import { SCHEMA } from "../src/scrape";
import { checkAlerts, confirmAlert, createAlert, deleteAlert, describeAlert, listAlerts, matchQuery, searchTokens } from "../src/alerts";

/** Minimal D1 on top of node:sqlite, enough for the alert code. */
function d1(db: DatabaseSync) {
  const stmt = (sql: string, binds: unknown[] = []) => {
    // D1 uses ?1 ?2 numbered params; node:sqlite accepts the same.
    const s = {
      bind: (...b: unknown[]) => stmt(sql, b),
      all: async () => ({ results: db.prepare(sql).all(...(binds as never[])) }),
      first: async () => db.prepare(sql).get(...(binds as never[])) ?? null,
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...(binds as never[])).changes) } }),
    };
    return s;
  };
  return {
    prepare: (sql: string) => stmt(sql),
    batch: async (list: ReturnType<typeof stmt>[]) => Promise.all(list.map((s) => s.run())),
  } as unknown as D1Database;
}

let db: DatabaseSync;
let env: any;
const sent: { to: string; subject: string; html: string }[] = [];

beforeEach(() => {
  db = new DatabaseSync(":memory:");
  for (const q of SCHEMA) db.exec(q);
  sent.length = 0;
  env = { DB: d1(db), EMAIL: { send: async (m: any) => void sent.push(m) } };
});

function listing(id: string, title: string, price: number, first_seen: number, extra: Record<string, unknown> = {}) {
  const row = { id, source: "skelbiu", kind: "used", category: "gpu", part_id: null, title, price, city: "Vilnius",
    url: `https://www.skelbiu.lt/skelbimai/${id}.html`, image: null, posted: null, in_stock: 1, flags: "",
    first_seen, last_seen: first_seen, details: null, ...extra };
  db.prepare(`INSERT INTO listings (${Object.keys(row).join(",")}) VALUES (${Object.keys(row).map(() => "?").join(",")})`).run(
    ...(Object.values(row) as never[]),
  );
}

describe("alert helpers", () => {
  it("splits search words like the site search", () => {
    expect(searchTokens("RTX3060Ti 12GB")).toEqual(["rtx", "3060", "ti", "12", "gb"]);
  });
  it("describes an alert", () => {
    expect(describeAlert({ q: "aorus", type: null, part_id: "rtx-3070", min_price: null, max_price: 300, city: "Kaunas", lang: "en" }))
      .toBe('GeForce RTX 3070, "aorus", ≤ 300 €, Kaunas');
    expect(describeAlert({ q: null, type: null, part_id: null, min_price: 50, max_price: 100, city: null, lang: "pl" }))
      .toBe("dowolna część, 50–100 €");
  });
  it("builds numbered SQL binds", () => {
    const { sql, binds } = matchQuery({ q: "3070", type: "gpu", part_id: null, min_price: 100, max_price: 300, city: null, last_checked: 5 });
    expect(binds).toEqual([5, "gpu", 100, 300, "%3070%"]);
    expect(sql).toContain("?5");
  });
});

describe("alerts end to end", () => {
  it("double opt-in, matches only new offers in the price range, then manage/delete", async () => {
    const r = await createAlert(env, { email: "Me@Example.com", q: "3070", type: "gpu", max: 300, lang: "en" }, "https://x.dev");
    expect(r).toEqual({ ok: true, confirmed: false });
    expect(sent[0].to).toBe("me@example.com");
    const tok = /token=([a-f0-9]+)/.exec(sent[0].html)![1];
    // Not confirmed yet: nothing is sent.
    listing("skelbiu:1", "RTX 3070 Gaming", 280, Math.floor(Date.now() / 1000) - 10); // seen before confirming
    expect((await checkAlerts(env, Math.floor(Date.now() / 1000))).sent).toBe(0);

    expect(await confirmAlert(env, tok)).toBe(true);
    const now = Math.floor(Date.now() / 1000);
    listing("skelbiu:2", "RTX 3070 Ti", 290, now + 100);
    listing("skelbiu:3", "RTX 3070", 350, now + 100); // too expensive
    listing("skelbiu:4", "RTX 3060", 200, now + 100); // other model
    listing("skelbiu:5", "Perku RTX 3070", 100, now + 100, { flags: "wanted" }); // hidden
    sent.length = 0;
    const res = await checkAlerts(env, now + 200);
    expect(res.sent).toBe(1);
    expect(sent[0].subject).toBe('1 new offer: GPU, "3070", ≤ 300 €');
    expect(sent[0].html).toContain("https://x.dev/#/offer/skelbiu%3A2");
    expect(sent[0].html).not.toContain("skelbiu:3.html");
    // The same offers are not sent twice.
    sent.length = 0;
    expect((await checkAlerts(env, now + 300)).sent).toBe(0);

    // A second alert from a confirmed address needs no confirmation.
    const r2 = await createAlert(env, { email: "me@example.com", type: "ram", lang: "pl" }, "https://x.dev");
    expect(r2).toMatchObject({ ok: true, confirmed: true });
    const list = await listAlerts(env, tok);
    expect(list!.alerts).toHaveLength(2);
    expect(await deleteAlert(env, tok, list!.alerts.find((a) => a.token !== tok)!.id)).toBe(true);
    expect((await listAlerts(env, tok))!.alerts).toHaveLength(1);
    expect(await deleteAlert(env, "nope", 1)).toBe(false);
  });

  it("refuses bad emails, unconfigured email and repeated confirmation mails", async () => {
    expect(await createAlert(env, { email: "not-an-email" }, "https://x.dev")).toEqual({ error: "invalid-email" });
    expect(await createAlert({ DB: env.DB } as any, { email: "a@b.lt" }, "https://x.dev")).toEqual({ error: "email-not-configured" });
    expect(await createAlert(env, { email: "a@b.lt" }, "https://x.dev")).toMatchObject({ ok: true });
    expect(await createAlert(env, { email: "a@b.lt" }, "https://x.dev")).toEqual({ error: "wait" });
  });

  it("keeps offers for the next run when sending fails", async () => {
    await createAlert(env, { email: "a@b.lt", type: "gpu" }, "https://x.dev");
    const tok = /token=([a-f0-9]+)/.exec(sent[0].html)![1];
    await confirmAlert(env, tok);
    const now = Math.floor(Date.now() / 1000);
    listing("skelbiu:9", "RX 6600", 150, now + 100);
    env.EMAIL.send = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue(undefined);
    expect((await checkAlerts(env, now + 200)).errors).toHaveLength(1);
    expect((await checkAlerts(env, now + 300)).sent).toBe(1);
  });
});

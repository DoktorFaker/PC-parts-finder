// Offers synced from Piotr's desktop bridge, kept in KV so every device sees them even when the PC is off.
//   GET  /api/offers  -> the JSON array stored under "latest_offers" (or [])
//   POST /api/offers  -> Authorization: Bearer <SYNC_SECRET>; body = JSON array; replaces the stored list
import type { Env } from "./scrape";

export const OFFERS_KEY = "latest_offers";
const MAX_OFFERS = 5000;
const MAX_BODY = 8 * 1024 * 1024;

export interface SyncedOffer {
  id: string;
  source: string;
  title: string;
  price: number | null;
  city: string;
  url: string;
  [extra: string]: unknown;
}

const headers = (extra: Record<string, string> = {}) => ({
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "access-control-allow-origin": "*",
  ...extra,
});
const reply = (data: unknown, status = 200, extra?: Record<string, string>) => new Response(JSON.stringify(data), { status, headers: headers(extra) });

/** Constant-time string compare, so the secret can't be guessed one character at a time. */
function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v : v == null ? "" : String(v)).replace(/\s+/g, " ").trim().slice(0, max);

/** Keep the fields the site uses, with sane types; drop anything without a title. */
export function cleanOffers(input: unknown): SyncedOffer[] {
  if (!Array.isArray(input)) return [];
  const out: SyncedOffer[] = [];
  for (const r of input.slice(0, MAX_OFFERS)) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const title = str(o.title, 300);
    if (!title) continue;
    const p = typeof o.price === "number" ? o.price : parseFloat(str(o.price, 30).replace(/[^\d.,]/g, "").replace(",", "."));
    const url = str(o.url, 500);
    const offer: SyncedOffer = {
      id: str(o.id, 100),
      source: str(o.source, 40),
      title,
      price: Number.isFinite(p) && p > 0 && p < 100000 ? p : null,
      city: str(o.city, 60),
      url: /^https?:\/\//i.test(url) ? url : "",
    };
    for (const k of ["posted", "postedAt", "category", "image"] as const) if (o[k] != null) offer[k] = typeof o[k] === "number" ? o[k] : str(o[k], 300);
    out.push(offer);
  }
  return out;
}

export async function handleOffers(req: Request, env: Env): Promise<Response> {
  if (req.method === "OPTIONS")
    return new Response(null, {
      status: 204,
      headers: headers({ "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "authorization, content-type", "access-control-max-age": "86400" }),
    });

  if (req.method === "GET") {
    if (!env.OFFERS_KV) return reply([]);
    const { value, metadata } = await env.OFFERS_KV.getWithMetadata<{ savedAt?: number }>(OFFERS_KEY, "text");
    let list: unknown = [];
    try {
      list = value ? JSON.parse(value) : [];
    } catch {
      list = [];
    }
    return reply(Array.isArray(list) ? list : [], 200, { "x-saved-at": String(metadata?.savedAt ?? 0), "access-control-expose-headers": "x-saved-at" });
  }

  if (req.method === "POST") {
    if (!env.SYNC_SECRET) return reply({ error: "SYNC_SECRET is not set on the Worker" }, 503);
    const auth = req.headers.get("authorization") ?? "";
    if (!sameSecret(auth, `Bearer ${env.SYNC_SECRET}`)) return reply({ error: "unauthorized" }, 401);
    if (!env.OFFERS_KV) return reply({ error: "OFFERS_KV binding is missing" }, 503);
    const text = await req.text();
    if (text.length > MAX_BODY) return reply({ error: "too large" }, 413);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return reply({ error: "body must be a JSON array" }, 400);
    }
    if (!Array.isArray(body)) return reply({ error: "body must be a JSON array" }, 400);
    const offers = cleanOffers(body);
    const savedAt = Math.floor(Date.now() / 1000);
    await env.OFFERS_KV.put(OFFERS_KEY, JSON.stringify(offers), { metadata: { savedAt, count: offers.length } });
    return reply({ ok: true, count: offers.length, saved: offers.length });
  }

  return reply({ error: "method not allowed" }, 405);
}

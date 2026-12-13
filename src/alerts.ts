// Email alerts: "tell me when a used RTX 3070 under 300 € is posted".
//
// Flow: someone saves an alert -> we email a confirm link (so nobody can
// sign up a stranger's address) -> after confirming, every cron run looks
// for listings first seen since the last check and sends one email with
// the new matches. Every email has a link to manage / delete alerts.
import type { Env } from "./scrape";
import { consoleById, partById } from "./scrape";
const anyPart = (id: string) => partById(id) ?? consoleById(id);

export interface AlertInput {
  email: string;
  q?: string;
  type?: string;
  partId?: string;
  min?: number | null;
  max?: number | null;
  city?: string;
  lang?: string;
}

export interface AlertRow {
  id: number;
  email: string;
  token: string;
  confirmed: number;
  q: string | null;
  type: string | null;
  part_id: string | null;
  min_price: number | null;
  max_price: number | null;
  city: string | null;
  lang: string;
  origin: string;
  created: number;
  last_checked: number;
  last_sent: number | null;
}

interface MatchRow {
  id: string;
  title: string;
  price: number;
  city: string | null;
  url: string;
  image: string | null;
  posted: string | null;
  part_id: string | null;
  category: string;
}

export const ALERT_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, token TEXT NOT NULL UNIQUE,
    confirmed INTEGER NOT NULL DEFAULT 0, q TEXT, type TEXT, part_id TEXT, min_price REAL, max_price REAL, city TEXT,
    lang TEXT NOT NULL DEFAULT 'en', origin TEXT NOT NULL, created INTEGER NOT NULL, last_checked INTEGER NOT NULL, last_sent INTEGER)`,
  `CREATE INDEX IF NOT EXISTS idx_alerts_email ON alerts(email)`,
];

const MAX_ALERTS_PER_EMAIL = 20;
const MAX_CONFIRM_MAILS_PER_DAY = 50;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function emailConfigured(env: Env): boolean {
  return !!(env.RESEND_API_KEY || env.EMAIL);
}

function token(): string {
  const b = new Uint8Array(18);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Same word splitting as the site search: "rtx3060ti" -> "rtx 3060 ti". */
export function searchTokens(q: string): string[] {
  return q
    .toLowerCase()
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/(\d)(ti|super|xt|xtx|gb|tb)\b/g, "$1 $2")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6);
}

/** SQL for new listings that match one alert. */
export function matchQuery(a: Pick<AlertRow, "q" | "type" | "part_id" | "min_price" | "max_price" | "city" | "last_checked">) {
  let sql = `SELECT id, title, price, city, url, image, posted, part_id, category FROM listings
    WHERE kind = 'used' AND flags = '' AND first_seen > ?1`;
  const binds: unknown[] = [a.last_checked];
  const add = (cond: string, v: unknown) => {
    binds.push(v);
    sql += ` AND ${cond.replace("?", `?${binds.length}`)}`;
  };
  if (a.part_id) add("part_id = ?", a.part_id);
  else if (a.type) add("category = ?", a.type);
  if (a.min_price != null) add("price >= ?", a.min_price);
  if (a.max_price != null) add("price <= ?", a.max_price);
  if (a.city) add("city LIKE ?", `${a.city}%`);
  for (const t of searchTokens(a.q ?? "")) {
    binds.push(`%${t}%`);
    sql += ` AND (lower(title) LIKE ?${binds.length} OR lower(coalesce(details, '')) LIKE ?${binds.length})`;
  }
  sql += ` ORDER BY price ASC LIMIT 25`;
  return { sql, binds };
}

// ---------- email ----------

const T = {
  en: {
    confirmSubject: "Confirm your LT PC Deals alert",
    confirmBody: "Click to start getting emails for this alert:",
    confirmBtn: "Confirm alert",
    ignore: "If you didn't ask for this, ignore this email.",
    matchSubject: (n: number, what: string) => `${n} new offer${n > 1 ? "s" : ""}: ${what}`,
    manage: "Manage or delete your alerts",
    any: "any part",
  },
  pl: {
    confirmSubject: "Potwierdź alert LT PC Deals",
    confirmBody: "Kliknij, aby zacząć otrzymywać e-maile dla tego alertu:",
    confirmBtn: "Potwierdź alert",
    ignore: "Jeśli to nie Ty, zignoruj tę wiadomość.",
    matchSubject: (n: number, what: string) => `${n} ${n === 1 ? "nowa oferta" : "nowe oferty"}: ${what}`,
    manage: "Zarządzaj alertami lub je usuń",
    any: "dowolna część",
  },
  lt: {
    confirmSubject: "Patvirtinkite LT PC Deals pranešimą",
    confirmBody: "Paspauskite, kad pradėtumėte gauti laiškus apie šį pranešimą:",
    confirmBtn: "Patvirtinti pranešimą",
    ignore: "Jei to neprašėte, nekreipkite dėmesio į šį laišką.",
    matchSubject: (n: number, what: string) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? "naujas pasiūlymas" : "nauji pasiūlymai"}: ${what}`,
    manage: "Tvarkyti arba ištrinti pranešimus",
    any: "bet kokia dalis",
  },
};
const langOf = (l: string | null | undefined): keyof typeof T => (l === "pl" || l === "lt" ? l : "en");

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function describeAlert(a: Pick<AlertRow, "q" | "type" | "part_id" | "min_price" | "max_price" | "city" | "lang">): string {
  const t = T[langOf(a.lang)];
  const parts: string[] = [];
  const part = a.part_id ? anyPart(a.part_id) : null;
  if (part) parts.push(part.name);
  else if (a.type) parts.push(a.type.toUpperCase());
  if (a.q) parts.push(`"${a.q}"`);
  if (!parts.length) parts.push(t.any);
  if (a.min_price != null && a.max_price != null) parts.push(`${a.min_price}–${a.max_price} €`);
  else if (a.max_price != null) parts.push(`≤ ${a.max_price} €`);
  else if (a.min_price != null) parts.push(`≥ ${a.min_price} €`);
  if (a.city) parts.push(a.city);
  return parts.join(", ");
}

export function matchEmailHtml(a: AlertRow, rows: MatchRow[]): string {
  const t = T[langOf(a.lang)];
  const items = rows
    .map((r) => {
      const offer = r.id.startsWith("skelbiu:") ? `${a.origin}/#/offer/${encodeURIComponent(r.id)}` : r.url;
      return `<tr><td style="padding:8px 0;border-bottom:1px solid #ddd">
        ${r.image ? `<img src="${esc(r.image)}" width="96" style="float:left;margin-right:10px;border-radius:6px">` : ""}
        <a href="${esc(offer)}" style="font-weight:bold;color:#0a7d34">${esc(r.title)}</a><br>
        <span style="font-size:18px;font-weight:bold">${esc(r.price)} €</span>
        <span style="color:#666">${esc(r.city ?? "")}${r.posted ? ` · ${esc(r.posted)}` : ""}</span>
        <br><a href="${esc(r.url)}" style="color:#666;font-size:12px">skelbiu.lt ↗</a></td></tr>`;
    })
    .join("");
  return `<div style="font-family:Arial,sans-serif;max-width:560px">
    <h2 style="margin:0 0 8px">${esc(describeAlert(a))}</h2>
    <table style="width:100%;border-collapse:collapse">${items}</table>
    <p style="font-size:12px;color:#666;margin-top:16px"><a href="${esc(a.origin)}/#/alerts?token=${a.token}">${t.manage}</a></p></div>`;
}

export async function sendEmail(env: Env, to: string, subject: string, html: string) {
  const from = env.ALERT_FROM || "LT PC Deals <onboarding@resend.dev>";
  if (env.RESEND_API_KEY) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, html }),
    });
    if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return;
  }
  if (env.EMAIL) {
    await env.EMAIL.send({ from, to, subject, html });
    return;
  }
  throw new Error("email is not set up (add RESEND_API_KEY)");
}

// ---------- API helpers ----------

export async function createAlert(env: Env, input: AlertInput, origin: string) {
  const email = (input.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 200) return { error: "invalid-email" as const };
  if (!emailConfigured(env)) return { error: "email-not-configured" as const };
  const count = await env.DB.prepare(`SELECT COUNT(*) AS n FROM alerts WHERE email = ?1`).bind(email).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_ALERTS_PER_EMAIL) return { error: "too-many" as const };
  const now = Math.floor(Date.now() / 1000);
  // Anti-abuse: one confirmation email per address per 10 min, and a daily cap overall.
  const known0 = await env.DB.prepare(`SELECT 1 AS ok FROM alerts WHERE email = ?1 AND confirmed = 1 LIMIT 1`).bind(email).first();
  if (!known0) {
    const recent = await env.DB.prepare(`SELECT 1 AS ok FROM alerts WHERE email = ?1 AND confirmed = 0 AND created > ?2 LIMIT 1`)
      .bind(email, now - 600)
      .first();
    if (recent) return { error: "wait" as const };
    const day = new Date(now * 1000).toISOString().slice(0, 10);
    const cnt = await env.DB.prepare(`SELECT value FROM meta WHERE key = 'confirm_mails'`).first<{ value: string }>();
    const [d, n] = (cnt?.value ?? "").split("|");
    const used = d === day ? parseInt(n, 10) || 0 : 0;
    if (used >= MAX_CONFIRM_MAILS_PER_DAY) return { error: "busy" as const };
    await env.DB.prepare(`INSERT INTO meta (key, value) VALUES ('confirm_mails', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
      .bind(`${day}|${used + 1}`)
      .run();
  }
  const tok = token();
  const lang = langOf(input.lang);
  const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  const partId = input.partId && anyPart(input.partId) ? input.partId : null;
  await env.DB.prepare(
    `INSERT INTO alerts (email, token, confirmed, q, type, part_id, min_price, max_price, city, lang, origin, created, last_checked)
     VALUES (?1, ?2, 0, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)`,
  )
    .bind(email, tok, (input.q ?? "").trim().slice(0, 80) || null, input.type || null, partId, num(input.min), num(input.max),
      (input.city ?? "").trim().slice(0, 40) || null, lang, origin, now)
    .run();
  // An address that already confirmed an alert doesn't need to confirm again.
  if (known0) {
    await env.DB.prepare(`UPDATE alerts SET confirmed = 1 WHERE token = ?1`).bind(tok).run();
    return { ok: true, confirmed: true, token: tok };
  }
  const t = T[lang];
  const link = `${origin}/api/alerts/confirm?token=${tok}`;
  await sendEmail(
    env,
    email,
    t.confirmSubject,
    `<div style="font-family:Arial,sans-serif"><p>${t.confirmBody}</p>
     <p><b>${esc(describeAlert({ q: input.q ?? null, type: input.type ?? null, part_id: partId, min_price: num(input.min), max_price: num(input.max), city: input.city ?? null, lang }))}</b></p>
     <p><a href="${link}" style="background:#22c55e;color:#04120a;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">${t.confirmBtn}</a></p>
     <p style="color:#666;font-size:12px">${t.ignore}</p></div>`,
  );
  return { ok: true, confirmed: false };
}

export async function confirmAlert(env: Env, tok: string) {
  const r = await env.DB.prepare(`UPDATE alerts SET confirmed = 1, last_checked = ?2 WHERE token = ?1`)
    .bind(tok, Math.floor(Date.now() / 1000))
    .run();
  return (r.meta?.changes ?? 0) > 0;
}

/** All alerts of the address that owns this token. */
export async function listAlerts(env: Env, tok: string) {
  const owner = await env.DB.prepare(`SELECT email FROM alerts WHERE token = ?1`).bind(tok).first<{ email: string }>();
  if (!owner) return null;
  const { results } = await env.DB.prepare(`SELECT * FROM alerts WHERE email = ?1 ORDER BY created DESC`).bind(owner.email).all<AlertRow>();
  return {
    email: owner.email,
    alerts: results.map((a) => ({
      id: a.id, token: a.token, confirmed: !!a.confirmed, q: a.q, type: a.type, partId: a.part_id,
      min: a.min_price, max: a.max_price, city: a.city, created: a.created, lastSent: a.last_sent, label: describeAlert(a),
    })),
  };
}

/** Delete one alert; any token of the same address may do it. */
export async function deleteAlert(env: Env, tok: string, id: number) {
  const owner = await env.DB.prepare(`SELECT email FROM alerts WHERE token = ?1`).bind(tok).first<{ email: string }>();
  if (!owner) return false;
  const r = await env.DB.prepare(`DELETE FROM alerts WHERE id = ?1 AND email = ?2`).bind(id, owner.email).run();
  return (r.meta?.changes ?? 0) > 0;
}

/**
 * Cron (its own invocation, so it has its own subrequest / D1 budget):
 * email each confirmed alert the listings first seen since its last check.
 * At most MAX_ALERTS_PER_RUN alerts per run, oldest-checked first, so many alerts
 * are simply spread over several runs.
 */
export const MAX_ALERTS_PER_RUN = 20;
export const MAX_SENDS_PER_RUN = 10;
export async function checkAlerts(env: Env, now: number) {
  if (!emailConfigured(env)) return { checked: 0, sent: 0, errors: [] as string[] };
  const { results } = await env.DB.prepare(`SELECT * FROM alerts WHERE confirmed = 1 ORDER BY last_checked ASC LIMIT ?1`)
    .bind(MAX_ALERTS_PER_RUN)
    .all<AlertRow>();
  let sent = 0;
  const errors: string[] = [];
  const updates: D1PreparedStatement[] = [];
  for (const a of results) {
    const { sql, binds } = matchQuery(a);
    const { results: rows } = await env.DB.prepare(sql).bind(...binds).all<MatchRow>();
    if (!rows.length) {
      updates.push(env.DB.prepare(`UPDATE alerts SET last_checked = ?1 WHERE id = ?2`).bind(now, a.id));
      continue;
    }
    if (sent >= MAX_SENDS_PER_RUN) continue; // next run
    try {
      const t = T[langOf(a.lang)];
      await sendEmail(env, a.email, t.matchSubject(rows.length, describeAlert(a)), matchEmailHtml(a, rows));
      sent++;
      updates.push(env.DB.prepare(`UPDATE alerts SET last_checked = ?1, last_sent = ?1 WHERE id = ?2`).bind(now, a.id));
    } catch (e) {
      // Keep last_checked so the same offers are tried again next run.
      errors.push(`alert ${a.id}: ${(e as Error).message}`);
    }
  }
  if (updates.length) await env.DB.batch(updates);
  return { checked: results.length, sent, errors };
}

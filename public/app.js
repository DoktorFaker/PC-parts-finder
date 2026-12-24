import { STRINGS } from "./i18n.js";
import { readFile, parseFileText, parseJson, loadImported, saveImported, clearImported, filterImported, compareImported, refreshCloud, loadAllOffers, fetchDesktopOffers, bridgeSearch, BRIDGE, DESKTOP_URL } from "./import.js";

// ---------- state & helpers ----------
const LANGS = Object.keys(STRINGS);
const navLang = navigator.language?.toLowerCase() || "";
let lang = localStorage.getItem("lang") || (navLang.startsWith("pl") ? "pl" : navLang.startsWith("lt") ? "lt" : "en");
if (!LANGS.includes(lang)) lang = "en";

const t = (k, vars = {}) => {
  let s = STRINGS[lang][k] ?? STRINGS.en[k] ?? k;
  for (const [a, b] of Object.entries(vars)) s = s.replace(`{${a}}`, b);
  return s;
};
const vramLabel = (p) => p.vramOptions?.join(" / ") ?? p.vram;
const locale = () => ({ pl: "pl-PL", lt: "lt-LT" })[lang] || "en-IE";
const eur = (n) =>
  n == null ? "—" : new Intl.NumberFormat(locale(), { style: "currency", currency: "EUR", maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const $ = (sel, root = document) => root.querySelector(sel);
const app = $("#app");

const cache = new Map();
async function api(path) {
  if (cache.has(path)) return cache.get(path);
  const p = fetch(path).then(async (r) => {
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error || r.statusText);
    return body;
  });
  cache.set(path, p);
  p.catch(() => cache.delete(path));
  return p;
}

let catalog = null;
const getCatalog = async () => (catalog ??= await api("/api/catalog"));

const TRACKED = ["gpu", "cpu", "ram", "ssd", "hdd"];
const ALL_TYPES = ["gpu", "cpu", "ram", "ssd", "hdd", "psu", "motherboard", "case", "cooling", "console", "game", "other"];
/** "Posted within" choices for the Latest feed, in days; "0" = any age. */
const AGE_CHOICES = ["1", "3", "7", "30", "0"];
const DEFAULT_DAYS = "7";
const SPEC = ["ram", "ssd", "hdd"];
const CITIES = ["Vilnius", "Kaunas", "Klaipėda", "Šiauliai", "Panevėžys", "Alytus", "Marijampolė", "Utena"];
/** skelbiu offers open inside the site; shop offers go to the shop. */
const offerHref = (l) => (l.imported ? l.url || "#/latest" : l.source === "skelbiu" ? `#/offer/${encodeURIComponent(l.id)}` : l.url);
const SOURCE_NAMES = { skelbiu: "skelbiu.lt", varle: "varle.lt", skytech: "skytech.lt", kaina24: "kaina24.lt", kainos: "kainos.lt", vinted: "Vinted" };
const pct = (n) => (n == null ? "" : n > 0 ? `−${n}%` : n < 0 ? `+${-n}%` : "±0%");

function badge(n, label) {
  if (n == null) return "";
  const cls = n >= 15 ? "good" : n >= 0 ? "ok" : "bad";
  return `<span class="badge ${cls}" title="${esc(label)}">${pct(n)} ${esc(label)}</span>`;
}

function loading() {
  app.innerHTML = `<div class="loading">${t("loading")}</div>`;
}
function showError(e) {
  app.innerHTML = `<div class="error">${t("error")}: ${esc(e.message)}</div>`;
}

function selectHtml(id, options, value) {
  return `<select id="${id}">${options
    .map(([v, label]) => `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(label)}</option>`)
    .join("")}</select>`;
}

// ---------- router ----------
function parseHash() {
  const h = location.hash.slice(1) || "/";
  const [path, qs] = h.split("?");
  return { parts: path.split("/").filter(Boolean), q: new URLSearchParams(qs || "") };
}
function go(path, params) {
  const qs = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v != null)).toString() : "";
  location.hash = `#${path}${qs ? "?" + qs : ""}`;
}

let routeSeq = 0;
async function route() {
  routeSeq++;
  const { parts, q } = parseHash();
  const top = { gpus: "prices", cpus: "prices", part: "prices", offer: "latest" }[parts[0]] || parts[0] || "latest";
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("active", a.dataset.route === top));
  document.body.dataset.page = parts[0] || "latest";
  if ($("#hq") && parts[0] !== "search") $("#hq").value = "";
  window.scrollTo(0, 0);
  try {
    // The home page is the newest offers.
    if (!parts.length || parts[0] === "latest") return await pageLatest(q);
    if (parts[0] === "deals") return await pageDeals(q);
    if (parts[0] === "offer" && parts[1]) return await pageOffer(decodeURIComponent(parts[1]));
    if (parts[0] === "prices") return await pageParts(parts[1] || "gpu", q);
    if (parts[0] === "gpus") return await pageParts("gpu", q);
    if (parts[0] === "cpus") return await pageParts("cpu", q);
    if (parts[0] === "part" && parts[1]) return await pagePart(parts[1], q);
    if (parts[0] === "build") return await pageBuild(q);
    if (parts[0] === "search") return await pageSearch(q);
    if (parts[0] === "alerts") return await pageAlerts(q);
    if (parts[0] === "searches") return pageSearches();
    return await pageLatest(q);
  } catch (e) {
    showError(e);
  }
}

// ---------- pages ----------
async function pageDeals(q) {
  loading();
  const cat = q.get("cat") || "";
  const max = q.get("max") || "";
  const sort = q.get("sort") || "value";
  const city = q.get("city") || "";
  const params = new URLSearchParams({ sort, ...(cat && { cat }), ...(max && { max }), ...(city && { city }) });
  const { deals } = await api(`/api/deals?${params}`);
  const cities = ["Vilnius", "Kaunas", "Klaipėda", "Šiauliai", "Panevėžys", "Alytus"];
  app.innerHTML = `
    <section class="hero"><h1>${t("tagline")}</h1></section>
    <form class="filters" id="f">
      <div class="chips-row">${["", ...TRACKED]
        .map((c) => `<button type="button" data-cat="${c}" class="chip-btn ${c === cat ? "on" : ""}">${c ? t("type_" + c) : t("all")}</button>`)
        .join("")}</div>
      <label>${t("maxPrice")}<input id="max" type="number" inputmode="numeric" min="0" step="10" value="${esc(max)}"></label>
      <label>${t("city")}${selectHtml("city", [["", t("anyCity")], ...cities.map((c) => [c, c])], city)}</label>
      <label>${t("sortBy")}${selectHtml(
        "sort",
        [
          ["value", t("sortValue")],
          ["price", t("sortPrice")],
          ["discount", t("sortDiscount")],
          ["newest", t("sortNewest")],
        ],
        sort,
      )}</label>
    </form>
    <p class="hint">${t("value")}: ${t("valueHelp")}</p>
    <div class="cards">${deals.length ? deals.map(dealCard).join("") : `<p class="empty">${t("noOffers")}</p>`}</div>
    ${await statusLine()}`;
  const update = (patch = {}) =>
    go("/deals", { cat, max: $("#max").value, city: $("#city").value, sort: $("#sort").value, ...patch });
  app.querySelectorAll("[data-cat]").forEach((b) => (b.onclick = () => update({ cat: b.dataset.cat })));
  $("#max").onchange = () => update();
  $("#city").onchange = () => update();
  $("#sort").onchange = () => update();
}

/** Where an offer comes from: portal, country and tag colour. */
function sourceInfo(d) {
  const where = `${d.source || ""} ${d.url || ""}`.toLowerCase();
  if (where.includes("skelbiu")) return { cls: "skelbiu", tag: "Skelbiu LT", portal: "Skelbiu.lt", cc: "lt" };
  if (where.includes("vinted.pl")) return { cls: "vinted-pl", tag: "Vinted PL", portal: "Vinted.pl", cc: "pl" };
  if (where.includes("vinted")) return { cls: "vinted-lt", tag: "Vinted LT", portal: "Vinted.lt", cc: "lt" };
  const name = SOURCE_NAMES[d.source] || d.source || "";
  return { cls: "other", tag: name, portal: name, cc: where.includes(".lt") ? "lt" : "" };
}

/** Big coloured tag on the picture: Skelbiu LT, Vinted LT, Vinted PL… */
function sourceTag(d) {
  const s = sourceInfo(d);
  return s.tag ? `<span class="srctag ${s.cls}">${esc(s.tag)}</span>` : "";
}

/** Big line under the offer: "Skelbiu.lt · 🇱🇹 Lithuania". */
function sourceLine(d) {
  const s = sourceInfo(d);
  if (!s.portal) return "";
  const country = s.cc ? ` · ${s.cc === "pl" ? "🇵🇱" : "🇱🇹"} ${esc(t("country_" + s.cc))}` : "";
  return `<div class="srcline ${s.cls}"><span class="srcdot"></span>${esc(s.portal)}${country}</div>`;
}

function dealCard(d) {
  const label = d.partName || t("type_" + (d.category || "other"));
  const link = !d.partId ? null : d.category === "console" ? `#/latest?type=console&model=${esc(d.partId)}` : `#/part/${esc(d.partId)}`;
  const inTool = d.source === "skelbiu" && !d.imported;
  const href = esc(offerHref(d));
  const ext = inTool ? "" : ` target="_blank" rel="noopener"`;
  return `<article class="card deal">
    <a href="${href}"${ext} class="imglink">${sourceTag(d)}${d.image ? `<img src="${esc(d.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="noimg"></div>`}</a>
    <div class="body">
      ${link ? `<a class="part" href="${link}">${esc(label)}</a>` : `<span class="part muted">${esc(label)}</span>`}
      <h3><a href="${href}"${ext}>${esc(d.title)}</a></h3>
      ${d.details ? `<p class="details">${esc(d.details)}</p>` : ""}
      <div class="price">${d.pricePln ? "≈ " : ""}${eur(d.price)}${d.pricePln ? ` <small class="muted">(${esc(String(d.pricePln))} zł)</small>` : ""}</div>
      <div class="badges">${badge(d.vsNewPct, t("vsNew"))}${badge(d.vsMedianPct, t("vsTypical"))}
        ${d.value ? `<span class="badge value" title="${esc(t("valueHelp"))}">${t("value")} ${d.value}</span>` : ""}</div>
      ${sourceLine(d)}
      <div class="meta">${esc(d.city || "")}${d.posted ? ` · ${esc(d.posted)}` : ""}${d.cloud ? ` · <span class="badge imp">☁ ${t("syncedBadge")}</span>` : d.imported ? ` · <span class="badge imp">📂 ${t("importedBadge")}</span>` : ""}</div>
      <div class="actions">${
        inTool
          ? `<a class="btn" href="${href}">${t("view")}</a><a class="btn ghost" href="${esc(d.url)}" target="_blank" rel="noopener">skelbiu ↗</a>`
          : d.url ? `<a class="btn" href="${esc(d.url)}" target="_blank" rel="noopener">${t("open")} ↗</a>` : ""
      }</div>
    </div></article>`;
}

async function statusLine() {
  try {
    const s = await api("/api/status");
    const at = Math.max(s.lastRefresh || 0, s.lastRun?.at || 0);
    if (!at) return "";
    const mins = Math.max(0, Math.round((Date.now() / 1000 - at) / 60));
    const ago = mins < 60 ? `${mins} min` : `${Math.round(mins / 60)} h`;
    return `<p class="status">${t("lastRefresh")}: ${mins < 1 ? t("justNow") : t("agoFmt", { n: ago })} · ${t("manualOnly")}</p>`;
  } catch {
    return "";
  }
}

async function pageParts(cat, q) {
  loading();
  if (!TRACKED.includes(cat)) cat = "gpu";
  const spec = SPEC.includes(cat);
  const sort = q.get("sort") || (spec ? "price" : "value");
  const { parts } = await api(`/api/parts?cat=${cat}`);
  const key = {
    value: (p) => -(p.value ?? -1),
    price: (p) => p.usedMin ?? p.newMin ?? 1e9,
    score: (p) => -p.score,
    saving: (p) => -(p.savingPct ?? -999),
  }[sort] || ((p) => 0);
  const sorted = [...parts].sort((a, b) => key(a) - key(b));
  const perGb = (n) => (n == null ? "—" : `${n.toLocaleString(locale(), { maximumFractionDigits: 3 })} €`);
  const head = spec
    ? `<th></th><th class="num">${t("usedFrom")}</th><th class="num">${t("perGb")}</th><th class="num">${t("newFrom")}</th><th class="num">${t("saving")}</th>`
    : `<th></th><th class="num">${t("perf")}</th><th class="num">${t("usedFrom")}</th><th class="num">${t("newFrom")}</th><th class="num">${t("saving")}</th><th class="num">${t("value")}</th>`;
  const row = (p) =>
    spec
      ? `<td><a href="#/part/${p.id}">${esc(p.name)}</a><small>${p.usedCount ? `${p.usedCount} ${t("offers")}` : ""}</small></td>
         <td class="num strong">${eur(p.usedMin)}</td><td class="num">${perGb(p.usedPerGb)}</td>
         <td class="num">${eur(p.newMin)}</td>
         <td class="num">${p.savingPct != null ? pct(p.savingPct) : "—"}</td>`
      : `<td><a href="#/part/${p.id}">${esc(p.name)}</a>
          <small>${cat === "gpu" ? `${vramLabel(p)} GB · ${p.goodFor ? `${t("goodFor")} ${p.goodFor}` : t("goodForNone")}` : `${p.socket} · ${p.cores}/${p.threads}`}
          ${p.usedCount ? ` · ${p.usedCount} ${t("offers")}` : ""}</small></td>
         <td class="num"><span class="bar" style="--w:${Math.min(100, (p.score / (cat === "gpu" ? 520 : 172)) * 100)}%"></span>${p.score}</td>
         <td class="num strong">${eur(p.usedMin)}</td><td class="num">${eur(p.newMin)}</td>
         <td class="num">${p.savingPct != null ? pct(p.savingPct) : "—"}</td><td class="num">${p.value ?? "—"}</td>`;
  const sorts = spec
    ? [["price", t("sortPrice")], ["saving", t("sortSaving")]]
    : [["value", t("sortValue")], ["price", t("sortPrice")], ["score", t("sortScore")], ["saving", t("sortSaving")]];
  app.innerHTML = `
    <h1>${t("navPrices")}</h1>
    <div class="chips-row">${TRACKED.map((c) => `<a class="chip-btn ${c === cat ? "on" : ""}" href="#/prices/${c}">${t("type_" + c)}</a>`).join("")}</div>
    <form class="filters"><label>${t("sortBy")}${selectHtml("sort", sorts, sort)}</label></form>
    <p class="hint">${spec ? t("specHelp") : `${t("perf")}: ${t(cat === "gpu" ? "perfHelpGpu" : "perfHelpCpu")} ${t("value")}: ${t("valueHelp")}`}</p>
    <div class="table-wrap"><table class="parts"><thead><tr>${head}</tr></thead>
      <tbody>${sorted.map((p) => `<tr onclick="location.hash='#/part/${p.id}'">${row(p)}</tr>`).join("")}</tbody></table></div>`;
  $("#sort").onchange = () => go(`/prices/${cat}`, { sort: $("#sort").value });
}

async function pageLatest(q) {
  loading();
  const type = q.get("type") || "";
  const text = q.get("q") || "";
  const max = q.get("max") || "";
  const min = q.get("min") || "";
  const city = q.get("city") || "";
  const sort = q.get("sort") || "new";
  const group = q.get("group") === "1" && !type;
  const model = type === "console" ? q.get("model") || "" : "";
  const days = AGE_CHOICES.includes(q.get("days")) ? q.get("days") : DEFAULT_DAYS;
  const limit = group ? 200 : 60;
  const params = new URLSearchParams({
    limit, ...(type && { type }), ...(model && { model }), ...(days !== "0" && { days }), ...(text && { q: text }), ...(max && { max }), ...(min && { min }), ...(city && { city }),
    ...(sort === "price" && { sort: "price" }),
  });
  const seq = routeSeq;
  const [{ items: serverItems }, cat, status] = await Promise.all([
    api(`/api/latest?${params}`),
    type === "console" ? getCatalog() : null,
    statusLine(),
  ]);
  // A newer render started while this one waited (e.g. synced offers arrived): let that one win.
  if (seq !== routeSeq) return;
  // Offers imported from files on this device are mixed in with the site's own.
  const imported = loadAllOffers();
  // The "Posted" filter only hides imported offers when the person picked an age themselves.
  const myImports = model ? [] : filterImported(imported, { type, text, min, max, city, days: q.has("days") ? days : "0" });
  const items = mergeOffers(serverItems, myImports, sort);
  app.innerHTML = `
    <form class="bigsearch" id="bs" role="search">
      <input id="bq" type="search" enterkeyhint="search" placeholder="${esc(t("searchPlaceholder"))}" aria-label="${esc(t("searchBtn"))}">
      <button class="btn">🔎 ${t("searchBtn")}</button>
      <button class="btn ghost bridgebtn" type="button" data-bridge="#bq" title="${esc(t("bridgeHint"))}">🗂 ${t("bridgeSearch")}</button>
    </form>
    <div class="latest-head">
      <div><h1>${t("latestTitle")}</h1><p class="hint">${t("latestIntro")}</p>
        <p class="refreshnote">🔄 ${t("manualRefreshNote")} <strong id="upd"></strong></p></div>
      <div class="head-btns">
        <a class="btn" href="#/searches">⭐ ${t("mySearches")}</a>
        <button class="btn ghost" id="importbtn" type="button" title="${esc(t("importHint"))}">📂 ${t("importFile")}</button>
        <a class="btn ghost" href="#/alerts">🔔 ${t("navAlerts")}</a>
        <button class="btn" id="refresh" type="button">⟳ ${t("refreshNow")}</button>
      </div>
    </div>
    <input id="importfile" type="file" accept=".txt,.html,.htm,.json,text/plain,text/html,application/json" multiple hidden>
    <div class="importbar ${imported.length ? "" : "empty"}" id="importbar">
      <span id="importmsg">${imported.length ? t("importedCount", { n: imported.length, shown: myImports.length }) : t("importHint")}</span>
      ${loadImported().length ? `<button type="button" class="btn ghost small" id="clearimp">${t("removeImported")}</button>` : ""}
    </div>
    <div class="chips-row">${["", ...ALL_TYPES]
      .map((c) => `<button type="button" data-type="${c}" class="chip-btn ${c === type ? "on" : ""}">${c ? t("type_" + c) : t("all")}</button>`)
      .join("")}</div>
    ${cat ? `<div class="chips-row small">${[["", t("allModels")], ...cat.consoles.map((c) => [c.id, c.name])]
      .map(([id, name]) => `<button type="button" data-model="${id}" class="chip-btn ${id === model ? "on" : ""}">${esc(name)}</button>`)
      .join("")}</div>` : ""}
    <div class="chips-row small age"><span class="muted">${t("postedWithin")}:</span>${AGE_CHOICES
      .map((d) => `<button type="button" data-days="${d}" class="chip-btn ${d === days ? "on" : ""}">${t("age_" + d)}</button>`)
      .join("")}</div>
    <section class="filterbox">
      <h2 class="fb-title">${t("filters")}${[text, min, max, city].filter(Boolean).length ? ` (${[text, min, max, city].filter(Boolean).length})` : ""}</h2>
      <form class="filters" id="lf">
        <label>${t("filterWords")}<input id="lq" type="search" value="${esc(text)}" placeholder="${esc(t("searchPlaceholder"))}"></label>
        <label>${t("minPrice")}<input id="min" type="number" inputmode="numeric" min="0" step="10" value="${esc(min)}"></label>
        <label>${t("maxPrice")}<input id="max" type="number" inputmode="numeric" min="0" step="10" value="${esc(max)}"></label>
        <label>${t("city")}${selectHtml("city", [["", t("anyCity")], ...CITIES.map((c) => [c, c])], city)}</label>
        <label>${t("sortBy")}${selectHtml("sort", [["new", t("sortNewest")], ["price", t("sortPrice")]], sort)}</label>
        <label class="check"><input id="group" type="checkbox" ${group ? "checked" : ""} ${type ? "disabled" : ""}> ${t("groupByType")}</label>
        <button type="button" class="btn ghost" id="clear">${t("clearFilters")}</button>
        <button type="button" class="btn" id="alertme">🔔 ${t("alertThis")}</button>
      </form>
    </section>
    ${group ? groupedHtml(items) : `<div class="cards" id="lc">${items.length ? items.map(dealCard).join("") : `<p class="empty">${t("noOffers")}</p>`}</div>`}
    ${!group && serverItems.length === limit ? `<p class="center"><button class="btn ghost" id="more">${t("loadMore")}</button></p>` : ""}
    ${status}`;
  if (text && $("#bq")) $("#bq").value = text;
  $("#bs").onsubmit = (e) => {
    e.preventDefault();
    const v = $("#bq").value.trim();
    if (v) go("/search", { q: v });
  };
  $("#refresh").onclick = () => refreshLatest(true);
  setupImport();
  const done = sessionStorage.getItem("importResult");
  if (done) {
    sessionStorage.removeItem("importResult");
    $("#importmsg").textContent = `${done} ${t("importedCount", { n: imported.length, shown: myImports.length })}`;
    $("#importbar").classList.add("flash");
  }
  showUpdated();
  // Opening the site checks skelbiu for new offers once per visit.
  if (!refreshedThisVisit) refreshLatest(false);
  const update = (patch = {}) =>
    go("/latest", {
      type, q: $("#lq").value.trim(), min: $("#min").value, max: $("#max").value, city: $("#city").value,
      sort: $("#sort").value === "new" ? "" : $("#sort").value, group: $("#group").checked ? "1" : "", model,
      days: days === DEFAULT_DAYS ? "" : days, ...patch,
    });
  app.querySelectorAll("[data-type]").forEach((b) => (b.onclick = () => update({ type: b.dataset.type, model: "" })));
  app.querySelectorAll("[data-model]").forEach((b) => (b.onclick = () => update({ model: b.dataset.model })));
  app.querySelectorAll("[data-days]").forEach((b) => (b.onclick = () => update({ days: b.dataset.days === DEFAULT_DAYS ? "" : b.dataset.days })));
  $("#lf").onsubmit = (e) => (e.preventDefault(), update());
  ["#lq", "#min", "#max", "#city", "#sort", "#group"].forEach((sel) => ($(sel).onchange = () => update()));
  $("#clear").onclick = () => go("/latest", type ? { type } : {});
  $("#alertme").onclick = () =>
    go("/alerts", { type, part: model, q: $("#lq").value.trim(), min: $("#min").value, max: $("#max").value, city: $("#city").value });
  let offset = limit;
  if ($("#more"))
    $("#more").onclick = async () => {
      params.set("offset", offset);
      const r = await api(`/api/latest?${params}`);
      $("#lc").insertAdjacentHTML("beforeend", r.items.map(dealCard).join(""));
      offset += limit;
      if (r.items.length < limit) $("#more").remove();
    };
}

/** The site's offers plus imported ones, without repeats, in the page's sort order. */
function mergeOffers(server, imported, sort) {
  if (!imported.length) return server;
  // A skelbiu ad the site already has ("skelbiu:123") and the same ad imported ("imp-123") show once.
  const serverIds = new Set(server.map((o) => `imp-${String(o.id).split(":").pop()}`));
  const extra = imported.filter((o) => !serverIds.has(o.id));
  const when = (o) => o.postedAt || o.importedAt || o.firstSeen || 0;
  const key = sort === "price" ? (a, b) => (a.price ?? 1e9) - (b.price ?? 1e9) : (a, b) => when(b) - when(a);
  // Server offers keep their own order; imported ones slot in where they belong.
  const out = [...server];
  for (const o of [...extra].sort(key)) {
    const at = out.findIndex((s) => key(o, s) < 0);
    at < 0 ? out.push(o) : out.splice(at, 0, o);
  }
  return out;
}

/** The "Import file" button, and dropping files anywhere on the Latest page. Works offline: nothing is uploaded. */
function setupImport() {
  const input = $("#importfile");
  $("#importbtn").onclick = () => input.click();
  input.onchange = () => importFiles([...input.files]);
  if ($("#clearimp"))
    $("#clearimp").onclick = () => {
      if (!confirm(t("removeImportedAsk"))) return;
      clearImported();
      route();
    };
  if (!setupImport.dropReady) {
    setupImport.dropReady = true;
    const onLatest = () => ["", "latest"].includes(parseHash().parts[0] || "");
    document.addEventListener("dragover", (e) => {
      if (!onLatest() || !e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
      document.body.classList.add("dropping");
    });
    document.addEventListener("dragleave", (e) => {
      if (!e.relatedTarget) document.body.classList.remove("dropping");
    });
    document.addEventListener("drop", (e) => {
      document.body.classList.remove("dropping");
      if (!onLatest() || !e.dataTransfer?.files?.length) return;
      e.preventDefault();
      importFiles([...e.dataTransfer.files]);
    });
  }
}

async function importFiles(files) {
  const msg = $("#importmsg");
  let offers = [];
  const failed = [];
  for (const f of files) {
    if (f.size > 15 * 1024 * 1024) {
      failed.push(f.name);
      continue;
    }
    try {
      offers = offers.concat(parseFileText(f.name, await readFile(f)));
    } catch {
      failed.push(f.name);
    }
  }
  if (!offers.length) {
    if (msg) msg.textContent = t("importNone") + (failed.length ? ` (${failed.join(", ")})` : "");
    $("#importbar")?.classList.remove("empty");
    return;
  }
  await finishImport(offers);
}

/** Save imported offers, get their price comparison, and show them on Latest. */
async function finishImport(offers) {
  const r = saveImported(offers);
  try {
    await compareImported();
  } catch {
    // Offline: they still show, just without the comparison badges until the next import.
  }
  sessionStorage.setItem("importResult", t("importDone", { n: r.added, u: r.updated }));
  const after = JSON.parse(sessionStorage.getItem("afterImport") || "null");
  sessionStorage.removeItem("afterImport");
  if (after?.q) {
    const target = `#/latest?${new URLSearchParams({ q: after.q, days: "0" })}`;
    if (location.hash === target) await route();
    else location.hash = target;
  } else if (["", "latest"].includes(parseHash().parts[0] || "")) await route();
  else go("/latest");
}

function toast(text, bad = false) {
  let el = $("#toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    document.body.append(el);
  }
  el.textContent = text;
  el.className = bad ? "show bad" : "show";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.className = ""), bad ? 9000 : 4000);
}

// "Search My Categories": any button with data-bridge="<input selector>" sends that input's text to the bridge.
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-bridge]");
  if (!b) return;
  e.preventDefault();
  const q = ($(b.dataset.bridge)?.value || $("#hq")?.value || "").trim();
  if (!q) return toast(t("bridgeNeedQuery"), true);
  runBridgeSearch(q);
});

let bridgeJob = null;
/** Search the bridge, show a waiting panel with a timer, then merge the results and show them on Latest. */
async function runBridgeSearch(q) {
  if (bridgeJob) bridgeJob.abort();
  const ctrl = new AbortController();
  bridgeJob = ctrl;
  const started = Date.now();
  let panel = $("#bridgewait");
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "bridgewait";
    document.body.append(panel);
  }
  panel.innerHTML = `<div class="spinner"></div>
    <div><strong>${esc(t("bridgeWorking", { q }))}</strong><div class="muted"><span id="bwt">0</span> s · ${esc(t("bridgeWait"))}</div></div>
    <button type="button" class="btn ghost small" id="bwcancel">${t("cancel")}</button>`;
  panel.className = "show";
  const timer = setInterval(() => $("#bwt") && ($("#bwt").textContent = Math.round((Date.now() - started) / 1000)), 1000);
  $("#bwcancel").onclick = () => ctrl.abort();
  document.querySelectorAll("[data-bridge]").forEach((b) => (b.disabled = true));
  try {
    const offers = await bridgeSearch(q, ctrl.signal);
    if (!offers.length) {
      toast(t("bridgeNone", { q }), true);
      return;
    }
    // Show what was found: the Latest list, filtered by the same words, any age.
    sessionStorage.setItem("afterImport", JSON.stringify({ q }));
    await finishImport(offers);
  } catch (err) {
    if (err?.name !== "AbortError") toast(t("bridgeFailed", { url: BRIDGE }), true);
  } finally {
    clearInterval(timer);
    if (bridgeJob === ctrl) bridgeJob = null;
    panel.className = "";
    document.querySelectorAll("[data-bridge]").forEach((b) => (b.disabled = false));
  }
}

/** Header buttons: pull offers from the helper on this computer, or pick an offers.json by hand. */
function setupHeaderImport() {
  const sync = $("#syncdesk");
  const pick = $("#jsonfile");
  sync.title = t("syncDesktopHint", { url: DESKTOP_URL });
  $("#syncdesk .lbl").textContent = t("syncDesktop");
  $("#uploadjson .lbl").textContent = t("uploadJson");
  $("#uploadjson").title = t("uploadJsonHint");
  sync.onclick = async () => {
    sync.disabled = true;
    sync.classList.add("spinning");
    try {
      const offers = await fetchDesktopOffers();
      if (!offers.length) return toast(t("importNone"), true);
      await finishImport(offers);
      toast(sessionStorage.getItem("importResult") || t("importDone", { n: offers.length, u: 0 }));
    } catch {
      toast(t("syncFailed", { url: DESKTOP_URL }), true);
    } finally {
      sync.disabled = false;
      sync.classList.remove("spinning");
    }
  };
  pick.onchange = async () => {
    const f = pick.files[0];
    pick.value = "";
    if (!f) return;
    try {
      const offers = parseJson(await readFile(f));
      if (!offers.length) return toast(t("importNone"), true);
      await finishImport(offers);
    } catch {
      toast(t("importBadJson"), true);
    }
  };
}

/** Latest offers split into one section per part type. */
function groupedHtml(items) {
  const groups = ALL_TYPES.map((ty) => [ty, items.filter((i) => (i.category || "other") === ty)]).filter(([, l]) => l.length);
  if (!groups.length) return `<p class="empty">${t("noOffers")}</p>`;
  return groups
    .map(
      ([ty, list]) => `<section class="group">
        <h2>${t("type_" + ty)} <small>(${list.length})</small> <a class="small" href="#/latest?type=${ty}">${t("showAll")} →</a></h2>
        <div class="cards">${list.slice(0, 6).map(dealCard).join("")}</div></section>`,
    )
    .join("");
}

let refreshedThisVisit = false;

async function showUpdated() {
  try {
    const r = await fetch("/api/status").then((x) => x.json());
    const at = Math.max(r.lastRefresh || 0, r.lastRun?.at || 0);
    if (!at || !$("#upd")) return;
    const mins = Math.max(0, Math.round((Date.now() / 1000 - at) / 60));
    $("#upd").textContent = `${t("lastRefresh")}: ${mins < 1 ? t("justNow") : mins < 60 ? t("agoFmt", { n: `${mins} min` }) : t("agoFmt", { n: `${Math.round(mins / 60)} h` })}`;
  } catch {}
}

/** Ask the server to read skelbiu's newest listings now, then redraw the list. */
async function refreshLatest(manual) {
  refreshedThisVisit = true;
  const btn = $("#refresh");
  if (btn) {
    btn.disabled = true;
    btn.classList.add("spinning");
  }
  if (btn) btn.textContent = `⏳ ${t("refreshing")}`;
  if ($("#upd")) $("#upd").textContent = `⏳ ${t("refreshing")}`;
  try {
    // Offers synced from the desktop are re-read too, then the server reads Vinted (at most every 30 min).
    await refreshCloud().catch(() => {});
    const r = await fetch("/api/refresh", { method: "POST" }).then((x) => x.json());
    for (const k of [...cache.keys()]) if (k.startsWith("/api/latest") || k.startsWith("/api/status")) cache.delete(k);
    if ((manual || r.saved) && parseHash().parts[0] !== "search" && ["", "latest"].includes(parseHash().parts[0] || "")) await route();
  } catch {
    // Offline or the site didn't answer: keep showing what we have.
  } finally {
    if ($("#refresh")) {
      $("#refresh").disabled = false;
      $("#refresh").classList.remove("spinning");
      $("#refresh").textContent = `⟳ ${t("refreshNow")}`;
    }
    showUpdated();
  }
}

async function pageOffer(id) {
  loading();
  const d = await api(`/api/offer?id=${encodeURIComponent(id)}`);
  const it = d.item;
  const l = d.listing;
  const title = it?.title ?? l?.title ?? "";
  const price = it?.price ?? l?.price ?? null;
  const url = it?.url ?? l?.url;
  const images = it?.images?.length ? it.images : l?.image ? [l.image] : [];
  const p = d.part;
  app.innerHTML = `
    <a class="back" href="javascript:history.back()">← ${t("back")}</a>
    <h1>${esc(title)}</h1>
    ${images.length ? `<div class="gallery">${images.map((src) => `<a href="${esc(src)}" target="_blank" rel="noopener"><img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer"></a>`).join("")}</div>` : ""}
    <div class="offer-price">${eur(price)}
      <span class="badges">${badge(d.vsNewPct, t("vsNew"))}${badge(d.vsMedianPct, t("vsTypical"))}</span></div>
    ${it && !it.available ? `<p class="note">⚠️ ${t("soldOrRemoved")}</p>` : ""}
    ${!it && d.error ? `<p class="note">⚠️ ${t("offerUnavailable")}</p>` : ""}
    <dl class="advice">
      <dt>${t("typeLabel")}</dt><dd>${esc(t("type_" + (d.category || "other")))}${p ? ` · <a href="#/part/${esc(p.id)}">${esc(p.name)}</a>` : ""}</dd>
      ${it?.condition ? `<dt>${t("condition")}</dt><dd>${t(it.condition === "used" ? "condUsed" : "condNew")}</dd>` : ""}
      ${(it?.city ?? l?.city) ? `<dt>${t("city")}</dt><dd>${esc(it?.city ?? l?.city)}</dd>` : ""}
      ${(it?.updated ?? l?.posted) ? `<dt>${t("posted")}</dt><dd>${esc(it?.updated ?? l?.posted)}</dd>` : ""}
      ${it?.views != null ? `<dt>${t("views")}</dt><dd>${it.views}</dd>` : ""}
      ${(it?.params || []).filter(([k]) => !/būklė/i.test(k)).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}
    </dl>
    ${it?.description ? `<h2>${t("description")}</h2><p class="desc">${esc(it.description).replace(/\n/g, "<br>")}</p>` : l?.details ? `<p class="desc">${esc(l.details)}</p>` : ""}
    <div class="actions sticky-actions">
      <a class="btn" href="${esc(url)}" target="_blank" rel="noopener">${t("openOnSkelbiu")} ↗</a>
      ${p ? `<a class="btn ghost" href="#/part/${esc(p.id)}">${t("comparePrices")}</a>` : ""}
    </div>
    ${p ? `<div class="summary">
      <div><span>${t("usedFrom")}</span><strong>${eur(p.usedMin)}</strong></div>
      <div><span>${t("typicalUsed")}</span><strong>${eur(p.usedMedian)}</strong></div>
      <div><span>${t("newFrom")}</span><strong>${eur(p.newMin)}</strong></div></div>` : ""}
    ${d.similar.length ? `<h2>${t("similarOffers")}</h2><ul class="listings">${d.similar.map((x) => listingRow(x, p?.newMin)).join("")}</ul>` : ""}`;
}

function listingRow(l, partPrice) {
  const flags = l.flags.map((f) => `<span class="badge bad">${esc(t("flag_" + f))}</span>`).join("");
  return `<li class="listing ${l.flags.length ? "flagged" : ""}">
    ${l.image ? `<img src="${esc(l.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="noimg"></div>`}
    <div><a href="${esc(offerHref(l))}"${l.source === "skelbiu" ? "" : ` target="_blank" rel="noopener"`}>${esc(l.title)}</a>
      <div class="meta">${sourceTag(l)}${l.city ? ` · ${esc(l.city)}` : ""}${l.posted ? ` · ${esc(l.posted)}` : ""}
      ${l.inStock === false ? ` · <span class="bad">${t("outOfStock")}</span>` : ""} ${flags}</div></div>
    <div class="price">${eur(l.price)}${partPrice && !l.flags.length ? `<br>${badge(Math.round((1 - l.price / partPrice) * 100), t("vsNew"))}` : ""}</div>
  </li>`;
}

async function pagePart(id, q) {
  loading();
  const cpu = q.get("cpu") || "";
  const preset = q.get("preset") || "high";
  const showFlagged = q.get("all") === "1";
  const [data, cat] = await Promise.all([api(`/api/part/${id}?cpu=${cpu}&preset=${preset}`), getCatalog()]);
  const p = data.part;
  const isGpu = p.category === "gpu";
  const isSpec = SPEC.includes(p.category);
  const used = data.used.filter((l) => showFlagged || !l.flags.length);
  const fresh = data.new.filter((l) => !l.flags.length || showFlagged);
  const hiddenCount = data.used.length + data.new.length - used.length - fresh.length;

  const perGb = (n) => (n == null ? "—" : `${n.toLocaleString(locale(), { maximumFractionDigits: 3 })} €/GB`);
  const specs = isSpec
    ? [
        [t("typeLabel"), esc(p.type)],
        [t("capacity"), p.gb >= 1000 ? `${p.gb / 1000} TB` : `${p.gb} GB`],
        [t("usedFrom"), perGb(p.usedPerGb)],
        [t("newFrom"), perGb(p.newPerGb)],
      ]
    : isGpu
    ? [
        [t("perf"), `${p.score} <small>(${t("perfHelpGpu")})</small>`],
        [t("vram"), `${vramLabel(p)} GB`],
        [t("power"), `${p.tdp} W`],
        [t("released"), p.year],
        ["", p.features.join(" · ")],
      ]
    : [
        [t("perf"), `${p.score} <small>(${t("perfHelpCpu")})</small>`],
        [t("cores"), `${p.cores} / ${p.threads}`],
        [t("socket"), p.socket],
        [t("memory"), p.memory.join(", ")],
        [t("igpu"), p.igpu ? t("yes") : t("no")],
        [t("power"), `${p.tdp} W`],
        [t("released"), p.year],
      ];

  app.innerHTML = `
    <a class="back" href="#/prices/${p.category}">← ${t("type_" + p.category)}</a>
    <div class="title-row"><h1>${esc(p.name)}</h1>
      <a class="btn" href="#/alerts?${new URLSearchParams({ part: p.id, type: p.category, max: p.usedMedian ? Math.round(p.usedMedian) : "" })}">🔔 ${t("alertThis")}</a></div>
    <div class="summary">
      <div><span>${t("usedFrom")}</span><strong>${eur(p.usedMin)}</strong></div>
      <div><span>${t("typicalUsed")}</span><strong>${eur(p.usedMedian)}</strong></div>
      <div><span>${t("newFrom")}</span><strong>${eur(p.newMin)}</strong></div>
      <div><span>${t("saving")}</span><strong>${p.savingPct != null ? pct(p.savingPct) : "—"}</strong></div>
    </div>
    ${isGpu ? `<p class="goodfor">${t("goodFor")}: <strong>${p.goodFor ?? t("goodForNone")}</strong></p>` : ""}
    ${isGpu && p.vramOptions?.length > 1 ? `<p class="hint">${esc(t("vramVariants", { options: vramLabel(p), gb: p.vram }))}</p>` : ""}
    <details class="specs" ${isSpec ? "open" : ""}><summary>${t("specs")}</summary><dl>${specs
      .map(([a, b]) => (b ? `<dt>${a}</dt><dd>${b}</dd>` : ""))
      .join("")}</dl></details>

    <h2>${t("usedOffers")} <small>(${used.length})</small></h2>
    ${used.length ? `<ul class="listings">${used.map((l) => listingRow(l, p.newMin)).join("")}</ul>` : `<p class="empty">${t("noOffers")}</p>`}
    ${hiddenCount ? `<p><a href="#/part/${id}?${new URLSearchParams({ cpu, preset, all: showFlagged ? "" : "1" })}">${
      showFlagged ? t("hideFlagged") : `${t("showFlagged")} (${hiddenCount})`
    }</a></p>` : ""}

    <h2>${t("newOffers")} <small>(${fresh.length})</small></h2>
    ${fresh.length ? `<ul class="listings">${fresh.map((l) => listingRow(l)).join("")}</ul>` : `<p class="empty">${t("noOffers")}</p>`}

    ${isGpu ? fpsSection(data.fps, cat, cpu, preset) : ""}
    ${data.build ? await adviceSection(data.build, isGpu) : ""}`;

  const update = () => go(`/part/${id}`, { cpu: $("#cpu")?.value, preset: $("#preset")?.value });
  if ($("#cpu")) $("#cpu").onchange = update;
  if ($("#preset")) $("#preset").onchange = update;
}

function fpsSection(rows, cat, cpu, preset) {
  const cpuOpts = [["", t("typicalCpu")], ...cat.cpus.map((c) => [c.id, c.name])];
  return `<h2>${t("fpsTitle")}</h2>
    <form class="filters">
      <label>${t("withCpu")}${selectHtml("cpu", cpuOpts, cpu)}</label>
      <label>${t("preset")}${selectHtml(
        "preset",
        [
          ["medium", t("presetMedium")],
          ["high", t("presetHigh")],
          ["ultra", t("presetUltra")],
        ],
        preset,
      )}</label>
    </form>
    ${fpsTableHtml(rows)}
    <p class="hint">${t("fpsNote")}</p>`;
}

function fpsTableHtml(rows) {
  return `<div class="table-wrap"><table class="fps"><thead><tr><th>${t("game")}</th><th>1080p</th><th>1440p</th><th>4K</th></tr></thead>
    <tbody>${rows
      .map(
        (r) => `<tr><td>${esc(r.game)}</td>${r.results
          .map(
            (e) =>
              `<td class="v-${e.verdict}" title="${esc(t("verdict_" + e.verdict))}${
                e.limitedBy !== "gpu" ? " · " + esc(t("limit_" + e.limitedBy)) : ""
              }"><b>${e.fps}</b>${e.limitedBy !== "gpu" ? `<sup>${{ cpu: "C", vram: "V", cap: "L" }[e.limitedBy]}</sup>` : ""}</td>`,
          )
          .join("")}</tr>`,
      )
      .join("")}</tbody></table></div>
    <p class="legend"><span class="v-great">${t("verdict_great")} 120+</span> <span class="v-smooth">${t("verdict_smooth")} 60+</span>
      <span class="v-playable">${t("verdict_playable")} 30+</span> <span class="v-poor">${t("verdict_poor")}</span>
      · C = ${t("limit_cpu")} · V = ${t("limit_vram")} · L = ${t("limit_cap")}</p>`;
}

async function adviceSection(b, isGpu) {
  const ids = (isGpu ? b.cpuSuggestions : b.gpuSuggestions) || [];
  let cards = "";
  if (ids.length) {
    const { parts } = await api(`/api/parts?cat=${isGpu ? "cpu" : "gpu"}`);
    const byId = new Map(parts.map((x) => [x.id, x]));
    cards = ids
      .map((id) => byId.get(id))
      .filter(Boolean)
      .sort((a, b) => (a.usedMin ?? a.newMin ?? 1e9) - (b.usedMin ?? b.newMin ?? 1e9))
      .slice(0, 8)
      .map(
        (x) => `<a class="chip" href="#/part/${x.id}">${esc(x.name)} <b>${eur(x.usedMin ?? x.newMin)}</b></a>`,
      )
      .join("");
  }
  let ram = "";
  if (b.memory) {
    const { parts } = await api(`/api/parts?cat=ram`);
    ram = parts
      .filter((x) => b.memory.includes(x.type) && x.gb >= 16 && x.gb <= 32)
      .map((x) => `<a class="chip" href="#/part/${x.id}">${esc(x.name)} <b>${eur(x.usedMin ?? x.newMin)}</b></a>`)
      .join("");
  }
  return `<h2>${t("pairWith")}</h2>
    <p class="hint">${t(isGpu ? "pairCpus" : "pairGpus")}</p>
    <div class="chips">${cards}</div>
    ${ram ? `<p class="hint">${t("pairRam")}</p><div class="chips">${ram}</div>` : ""}
    <dl class="advice">
      ${b.psu ? `<dt>${t("psu")}</dt><dd>${b.psu} W</dd>` : ""}
      ${b.chipsets ? `<dt>${t("motherboard")}</dt><dd>${b.socket}: ${b.chipsets.join(", ")}</dd>` : ""}
      ${b.memory ? `<dt>${t("memory")}</dt><dd>${b.memory.join(" / ")}</dd>` : ""}
    </dl>
    ${(b.notes || []).map((n) => `<p class="note">ℹ️ ${esc(t("note_" + n))}</p>`).join("")}`;
}

async function pageBuild(q) {
  loading();
  const cat = await getCatalog();
  const cpu = q.get("cpu") || "";
  const gpu = q.get("gpu") || "";
  const preset = q.get("preset") || "high";
  let result = "";
  if (cpu || gpu) {
    const [b, cpuParts, gpuParts] = await Promise.all([
      api(`/api/build?cpu=${cpu}&gpu=${gpu}&preset=${preset}`),
      api(`/api/parts?cat=cpu`),
      api(`/api/parts?cat=gpu`),
    ]);
    const c = cpuParts.parts.find((x) => x.id === cpu);
    const g = gpuParts.parts.find((x) => x.id === gpu);
    const total = (c?.usedMin ?? c?.newMin ?? 0) + (g?.usedMin ?? g?.newMin ?? 0);
    result = `
      <div class="summary">
        ${c ? `<div><span>${esc(c.name)}</span><strong>${eur(c.usedMin ?? c.newMin)}</strong></div>` : ""}
        ${g ? `<div><span>${esc(g.name)}</span><strong>${eur(g.usedMin ?? g.newMin)}</strong></div>` : ""}
        ${c && g ? `<div><span>${t("total")}</span><strong>${eur(total || null)}</strong></div>` : ""}
      </div>
      ${
        b.bottleneck
          ? `<div class="bn bn-${b.bottleneck.rating}"><strong>${t("bn_" + b.bottleneck.rating)}</strong>
            <span>${t("bnDetail", { a: Math.round(b.bottleneck.cpuLimited1080 * 100), b: Math.round(b.bottleneck.cpuLimited1440 * 100) })}</span></div>`
          : ""
      }
      <dl class="advice">
        ${b.psu ? `<dt>${t("psu")}</dt><dd>${b.psu} W</dd>` : ""}
        ${b.chipsets ? `<dt>${t("motherboard")}</dt><dd>${b.socket}: ${b.chipsets.join(", ")}</dd>` : ""}
        ${b.memory ? `<dt>${t("memory")}</dt><dd>${b.memory.join(" / ")}</dd>` : ""}
      </dl>
      ${(b.notes || []).map((n) => `<p class="note">ℹ️ ${esc(t("note_" + n))}</p>`).join("")}
      ${b.fps ? `<h2>${t("fpsTitle")}</h2>${fpsTableHtml(b.fps)}<p class="hint">${t("fpsNote")}</p>` : ""}`;
  }
  app.innerHTML = `
    <h1>${t("buildTitle")}</h1>
    <p class="hint">${t("buildIntro")}</p>
    <form class="filters">
      <label>${t("chooseCpu")}${selectHtml("cpu", [["", t("none")], ...cat.cpus.map((c) => [c.id, c.name])], cpu)}</label>
      <label>${t("chooseGpu")}${selectHtml("gpu", [["", t("none")], ...cat.gpus.map((g) => [g.id, g.name])], gpu)}</label>
      <label>${t("preset")}${selectHtml(
        "preset",
        [
          ["medium", t("presetMedium")],
          ["high", t("presetHigh")],
          ["ultra", t("presetUltra")],
        ],
        preset,
      )}</label>
    </form>
    ${result}`;
  const update = () => go("/build", { cpu: $("#cpu").value, gpu: $("#gpu").value, preset: $("#preset").value });
  ["#cpu", "#gpu", "#preset"].forEach((s) => ($(s).onchange = update));
}

async function pageSearch(q) {
  const query = q.get("q") || "";
  app.innerHTML = `
    <h1>${t("searchTitle")}</h1>
    <p class="hint">${t("searchIntro")}</p>
    <form class="search" id="sf"><input id="q" type="search" placeholder="${esc(t("searchPlaceholder"))}" value="${esc(query)}" ${query ? "" : "autofocus"}>
      <button class="btn">${t("searchBtn")}</button>
      <button class="btn ghost bridgebtn" type="button" data-bridge="#q" title="${esc(t("bridgeHint"))}">🗂 ${t("bridgeSearch")}</button></form>
    <div class="chips-row">${["RTX 3060", "RX 6600", "Ryzen 5 5600", "DDR4 16GB", "NVMe 1TB", "B550", "750W", "Korpusas"]
      .map((x) => `<a class="chip-btn" href="#/search?q=${encodeURIComponent(x)}">${esc(x)}</a>`)
      .join("")}</div>
    ${query ? `<div class="chips-row"><span class="hint">${t("alsoOn")}</span>${vintedLinks(query, "chip-btn")}</div>` : ""}
    <div id="mine"></div><div id="res"></div>`;
  $("#sf").onsubmit = (e) => {
    e.preventDefault();
    go("/search", { q: $("#q").value.trim() });
  };
  if (!query) return;
  $("#hq").value = query;
  // 1) instant: what we already collected  2) live: ask the sites right now
  $("#mine").innerHTML = `<div class="loading">${t("loading")}</div>`;
  $("#res").innerHTML = `<h2>${t("liveResults")}</h2><div class="loading">${t("loading")}</div>`;
  api(`/api/latest?q=${encodeURIComponent(query)}&limit=24&sort=price`)
    .then(({ items }) => {
      $("#mine").innerHTML = items.length
        ? `<h2>${t("savedResults")} <small>(${items.length})</small></h2><div class="cards">${items.map(dealCard).join("")}</div>`
        : "";
    })
    .catch(() => ($("#mine").innerHTML = ""));
  try {
    const r = await api(`/api/live?q=${encodeURIComponent(query)}`);
    const used = r.used.filter((l) => !l.flags.length);
    const fresh = r.new.filter((l) => !l.flags.length);
    const newMin = fresh.length ? Math.min(...fresh.map((l) => l.price)) : null;
    $("#res").innerHTML = `
      <h2>${t("liveResults")}</h2>
      ${r.errors.length ? `<p class="note">⚠️ ${t("sourceErrors")}: ${esc(r.errors.join("; "))}</p>` : ""}
      <h3>${t("usedOffers")} <small>(${used.length})</small></h3>
      ${used.length ? `<ul class="listings">${used.map((l) => listingRow(l, newMin)).join("")}</ul>` : `<p class="empty">${t("noOffers")}</p>`}
      <h3>${t("newOffers")} <small>(${fresh.length})</small></h3>
      ${fresh.length ? `<ul class="listings">${fresh.map((l) => listingRow(l)).join("")}</ul>` : `<p class="empty">${t("noOffers")}</p>`}`;
  } catch (e) {
    $("#res").innerHTML = `<div class="error">${t("error")}: ${esc(e.message)}</div>`;
  }
}

// ---------- email alerts ----------
const ALERT_TOKEN_KEY = "alertToken";

async function sendJson(method, path, body) {
  const r = await fetch(path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, data };
}

async function pageAlerts(q) {
  loading();
  const token = q.get("token") || localStorage.getItem(ALERT_TOKEN_KEY) || "";
  if (q.get("token")) localStorage.setItem(ALERT_TOKEN_KEY, q.get("token"));
  const [status, cat, mine] = await Promise.all([
    fetch("/api/status").then((r) => r.json()).catch(() => ({})),
    getCatalog(),
    token ? fetch(`/api/alerts?token=${encodeURIComponent(token)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null,
  ]);
  if (token && !mine && !q.get("token")) localStorage.removeItem(ALERT_TOKEN_KEY);
  const type = q.get("type") || "";
  const partId = q.get("part") || "";
  const parts = [...cat.gpus.map((g) => [g.id, g.name, "gpu"]), ...cat.cpus.map((c) => [c.id, c.name, "cpu"]), ...cat.specs.map((x) => [x.id, x.name, x.category]),
    ...(cat.consoles || []).map((c) => [c.id, c.name, "console"])];
  const partOpts = (ty) => [["", t("anyModel")], ...parts.filter((x) => !ty || x[2] === ty).map(([id, name]) => [id, name])];
  const confirmed = q.get("confirmed");
  app.innerHTML = `
    <h1>🔔 ${t("alertsTitle")}</h1>
    <p class="hint">${t("alertsIntro")}</p>
    ${confirmed === "1" ? `<p class="notice good">${t("alertConfirmed")}</p>` : confirmed === "0" ? `<p class="notice bad">${t("alertConfirmFailed")}</p>` : ""}
    ${status.emailEnabled === false ? `<p class="notice bad">${t("alertsOff")}</p>` : ""}
    <form class="filters alertform" id="af">
      <label>${t("email")}<input id="ae" type="email" required autocomplete="email" inputmode="email" value="${esc(mine?.email || "")}"></label>
      <label>${t("partType")}${selectHtml("at", [["", t("all")], ...ALL_TYPES.map((c) => [c, t("type_" + c)])], type)}</label>
      <label>${t("model")}${selectHtml("ap", partOpts(type), partId)}</label>
      <label>${t("filterWords")}<input id="aq" type="search" maxlength="80" value="${esc(q.get("q") || "")}" placeholder="RTX 3070, 32GB…"></label>
      <label>${t("minPrice")}<input id="amin" type="number" inputmode="numeric" min="0" step="10" value="${esc(q.get("min") || "")}"></label>
      <label>${t("maxPrice")}<input id="amax" type="number" inputmode="numeric" min="0" step="10" value="${esc(q.get("max") || "")}"></label>
      <label>${t("city")}${selectHtml("acity", [["", t("anyCity")], ...CITIES.map((c) => [c, c])], q.get("city") || "")}</label>
      <button class="btn" id="asave">🔔 ${t("saveAlert")}</button>
    </form>
    <p id="amsg" class="hint" role="status"></p>
    <h2>${t("yourAlerts")}</h2>
    <div id="alist">${alertListHtml(mine)}</div>
    <p class="hint">${t("alertsHow")}</p>`;
  $("#at").onchange = () => {
    $("#ap").outerHTML = selectHtml("ap", partOpts($("#at").value), "");
  };
  $("#af").onsubmit = async (e) => {
    e.preventDefault();
    $("#asave").disabled = true;
    const body = {
      email: $("#ae").value.trim(), type: $("#at").value, partId: $("#ap").value, q: $("#aq").value.trim(),
      min: $("#amin").value, max: $("#amax").value, city: $("#acity").value, lang,
    };
    const { ok, data } = await sendJson("POST", "/api/alerts", body).catch(() => ({ ok: false, data: {} }));
    $("#asave").disabled = false;
    if (!ok) {
      $("#amsg").textContent = t("alertErr_" + (data.error || "x")) === "alertErr_" + (data.error || "x") ? `${t("error")}: ${data.error || "?"}` : t("alertErr_" + data.error);
      return;
    }
    if (data.token) {
      localStorage.setItem(ALERT_TOKEN_KEY, data.token);
      $("#amsg").textContent = t("alertSaved");
      const list = await fetch(`/api/alerts?token=${data.token}`).then((r) => r.json());
      $("#alist").innerHTML = alertListHtml(list);
      bindAlertDeletes();
    } else {
      $("#amsg").textContent = t("alertCheckInbox");
    }
  };
  bindAlertDeletes();
}

function alertListHtml(mine) {
  if (!mine?.alerts?.length) return `<p class="empty">${t("noAlerts")}</p>`;
  return `<p class="hint">${esc(mine.email)}</p><ul class="listings alertlist">${mine.alerts
    .map(
      (a) => `<li><div class="grow"><strong>${esc(a.label)}</strong><br><small>${a.confirmed ? t("alertActive") : t("alertPending")}${
        a.lastSent ? ` · ${t("alertLastSent")} ${new Date(a.lastSent * 1000).toLocaleString(locale())}` : ""
      }</small></div>
      <a class="btn ghost" href="#/latest?${new URLSearchParams(Object.entries({ type: a.type === "console" ? "console" : a.partId ? "" : a.type || "", model: a.type === "console" ? a.partId || "" : "", q: a.q || "", min: a.min ?? "", max: a.max ?? "", city: a.city || "" }).filter(([, v]) => v !== ""))}">${t("view")}</a>
      <button class="btn ghost" data-del="${a.id}" data-tok="${esc(a.token)}">✕ ${t("deleteAlert")}</button></li>`,
    )
    .join("")}</ul>`;
}

function bindAlertDeletes() {
  app.querySelectorAll("[data-del]").forEach(
    (b) =>
      (b.onclick = async () => {
        let token = localStorage.getItem(ALERT_TOKEN_KEY);
        if (!token) return;
        b.disabled = true;
        await sendJson("DELETE", `/api/alerts?token=${encodeURIComponent(token)}&id=${b.dataset.del}`);
        // If we just deleted the alert our saved token belongs to, keep using another one of the same address.
        if (b.dataset.tok === token) {
          const other = [...app.querySelectorAll("[data-tok]")].map((x) => x.dataset.tok).find((x) => x !== token);
          token = other || "";
          if (token) localStorage.setItem(ALERT_TOKEN_KEY, token);
          else localStorage.removeItem(ALERT_TOKEN_KEY);
        }
        const r = token ? await fetch(`/api/alerts?token=${encodeURIComponent(token)}`) : { ok: false };
        const list = r.ok ? await r.json() : null;
        $("#alist").innerHTML = alertListHtml(list);
        bindAlertDeletes();
      }),
  );
}

// ---------- my searches ----------
// A saved list of searches (kept on this device). Each opens skelbiu's results,
// newest first, in the PC parts or consoles section with one tap.
const SEARCHES_KEY = "mySearches";
const PARTS_CAT = "https://www.skelbiu.lt/skelbimai/kompiuterija/kompiuteriu-komponentai/stacionariems-kompiuteriams/";
const CONSOLE_CAT = "https://www.skelbiu.lt/skelbimai/kompiuterija/kompiuteriai/zaidimu-kompiuteriai/";
const skelbiuUrl = (base, q) => `${base}?keywords=${encodeURIComponent(q)}&orderBy=0`;
// Vinted has no PC-parts section to link to, so its search runs across the whole site, newest first.
const vintedUrl = (country, q) => `https://www.vinted.${country}/catalog?${new URLSearchParams({ search_text: q, order: "newest_first" })}`;
const vintedLinks = (q, cls = "btn ghost") =>
  ["lt", "pl"].map((c) => `<a class="${cls}" href="${esc(vintedUrl(c, q))}" target="_blank" rel="noopener">Vinted ${c.toUpperCase()} ↗</a>`).join("");
const getSearches = () => JSON.parse(localStorage.getItem(SEARCHES_KEY) || "[]");

function pageSearches() {
  const searches = getSearches();
  app.innerHTML = `
    <h1>⭐ ${t("mySearches")}</h1>
    <p class="hint">${t("mySearchesIntro")}</p>
    ${searches.length
      ? `<ul class="listings alertlist">${searches
          .map(
            (s) => `<li><div class="grow"><strong>${esc(s)}</strong></div>
            <a class="btn" href="${esc(skelbiuUrl(PARTS_CAT, s))}" target="_blank" rel="noopener">${t("openParts")} ↗</a>
            <a class="btn ghost" href="${esc(skelbiuUrl(CONSOLE_CAT, s))}" target="_blank" rel="noopener">${t("openConsoles")} ↗</a>
            ${vintedLinks(s)}
            <a class="btn ghost" href="#/search?${new URLSearchParams({ q: s })}">${t("comparePrices")}</a></li>`,
          )
          .join("")}</ul>`
      : `<p class="empty">${t("noSearches")}</p>`}
    <h2>${t("editSearches")}</h2>
    <textarea id="sl" rows="8" class="searchlist" placeholder="RTX 3070\nRyzen 5 5600\nPS5">${esc(searches.join("\n"))}</textarea>
    <p><button class="btn" id="ss">${t("saveSearches")}</button></p>`;
  $("#ss").onclick = () => {
    const list = $("#sl").value.split("\n").map((s) => s.trim().slice(0, 80)).filter(Boolean).slice(0, 50);
    localStorage.setItem(SEARCHES_KEY, JSON.stringify(list));
    pageSearches();
  };
}

// ---------- shell ----------
function renderShell() {
  document.documentElement.lang = lang;
  document.title = `${t("appName")} — ${t("tagline")}`;
  $("#nav").innerHTML = [
    ["latest", "#/latest", t("navLatest"), "🆕"],
    ["deals", "#/deals", t("navDeals"), "🏷️"],
    ["prices", "#/prices/gpu", t("navPrices"), "📊"],
    ["build", "#/build", t("navBuild"), "🧩"],
    ["search", "#/search", t("navSearch"), "🔎"],
    ["alerts", "#/alerts", t("navAlertsShort"), "🔔"],
  ]
    .map(([r, href, label, icon]) => `<a href="${href}" data-route="${r}"><span>${icon}</span>${label}</a>`)
    .join("");
  $("#lang").innerHTML = LANGS.map((l) => `<button data-lang="${l}" class="${l === lang ? "on" : ""}">${l.toUpperCase()}</button>`).join("");
  $("#lang").querySelectorAll("button").forEach(
    (b) =>
      (b.onclick = () => {
        lang = b.dataset.lang;
        localStorage.setItem("lang", lang);
        renderShell();
        route();
      }),
  );
  setupHeaderImport();
  $("#footer").textContent = t("disclaimer");
  $("#hq").placeholder = t("searchPlaceholder");
  $("#hs").onsubmit = (e) => {
    e.preventDefault();
    const v = $("#hq").value.trim();
    if (v) go("/search", { q: v });
  };
}

window.addEventListener("hashchange", route);
renderShell();
route();
// Offers synced from the desktop (kept on the site) show on every device: load them, and redraw if they changed.
refreshCloud()
  .then((changed) => changed && ["", "latest"].includes(parseHash().parts[0] || "") && route())
  .catch(() => {});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

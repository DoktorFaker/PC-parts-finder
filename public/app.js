import { STRINGS } from "./i18n.js";

// ---------- state & helpers ----------
const LANGS = Object.keys(STRINGS);
let lang = localStorage.getItem("lang") || (navigator.language?.toLowerCase().startsWith("pl") ? "pl" : "en");
if (!LANGS.includes(lang)) lang = "en";

const t = (k, vars = {}) => {
  let s = STRINGS[lang][k] ?? STRINGS.en[k] ?? k;
  for (const [a, b] of Object.entries(vars)) s = s.replace(`{${a}}`, b);
  return s;
};
const locale = () => (lang === "pl" ? "pl-PL" : "en-IE");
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

const SOURCE_NAMES = { skelbiu: "skelbiu.lt", varle: "varle.lt", skytech: "skytech.lt" };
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

async function route() {
  const { parts, q } = parseHash();
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("active", a.dataset.route === (parts[0] || "deals")));
  window.scrollTo(0, 0);
  try {
    if (!parts.length || parts[0] === "deals") return await pageDeals(q);
    if (parts[0] === "gpus") return await pageParts("gpu", q);
    if (parts[0] === "cpus") return await pageParts("cpu", q);
    if (parts[0] === "part" && parts[1]) return await pagePart(parts[1], q);
    if (parts[0] === "build") return await pageBuild(q);
    if (parts[0] === "search") return await pageSearch(q);
    return await pageDeals(q);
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
      <div class="seg">${["", "gpu", "cpu"]
        .map((c) => `<button type="button" data-cat="${c}" class="${c === cat ? "on" : ""}">${t(c || "all")}</button>`)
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

function dealCard(d) {
  return `<article class="card deal">
    ${d.image ? `<img src="${esc(d.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="noimg"></div>`}
    <div class="body">
      <a class="part" href="#/part/${esc(d.partId)}">${esc(d.partName)}</a>
      <h3>${esc(d.title)}</h3>
      <div class="price">${eur(d.price)}</div>
      <div class="badges">${badge(d.vsNewPct, t("vsNew"))}${badge(d.vsMedianPct, t("vsTypical"))}
        ${d.value ? `<span class="badge value" title="${esc(t("valueHelp"))}">${t("value")} ${d.value}</span>` : ""}</div>
      <div class="meta">${esc(d.city || "")}${d.posted ? ` · ${esc(d.posted)}` : ""} · ${SOURCE_NAMES[d.source] || d.source}</div>
      <div class="actions"><a class="btn" href="${esc(d.url)}" target="_blank" rel="noopener">${t("open")} ↗</a>
        <a class="btn ghost" href="#/part/${esc(d.partId)}">${t("details")}</a></div>
    </div></article>`;
}

async function statusLine() {
  try {
    const s = await api("/api/status");
    if (!s.lastRun) return "";
    const mins = Math.round((Date.now() / 1000 - s.lastRun.at) / 60);
    const ago = mins < 60 ? `${mins} min` : `${Math.round(mins / 60)} h`;
    return `<p class="status">${t("lastUpdate")}: ${ago} ${t("ago")}</p>`;
  } catch {
    return "";
  }
}

async function pageParts(cat, q) {
  loading();
  const sort = q.get("sort") || "value";
  const { parts } = await api(`/api/parts?cat=${cat}`);
  const key = {
    value: (p) => -(p.value ?? -1),
    price: (p) => p.usedMin ?? p.newMin ?? 1e9,
    score: (p) => -p.score,
    saving: (p) => -(p.savingPct ?? -999),
  }[sort];
  const sorted = [...parts].sort((a, b) => key(a) - key(b));
  app.innerHTML = `
    <h1>${t(cat === "gpu" ? "navGpus" : "navCpus")}</h1>
    <form class="filters"><label>${t("sortBy")}${selectHtml(
      "sort",
      [
        ["value", t("sortValue")],
        ["price", t("sortPrice")],
        ["score", t("sortScore")],
        ["saving", t("sortSaving")],
      ],
      sort,
    )}</label></form>
    <p class="hint">${t("perf")}: ${t(cat === "gpu" ? "perfHelpGpu" : "perfHelpCpu")} ${t("value")}: ${t("valueHelp")}</p>
    <div class="table-wrap"><table class="parts">
      <thead><tr><th></th><th class="num">${t("perf")}</th><th class="num">${t("usedFrom")}</th><th class="num">${t(
        "newFrom",
      )}</th><th class="num">${t("saving")}</th><th class="num">${t("value")}</th></tr></thead>
      <tbody>${sorted
        .map(
          (p) => `<tr onclick="location.hash='#/part/${p.id}'">
          <td><a href="#/part/${p.id}">${esc(p.name)}</a>
            <small>${cat === "gpu" ? `${p.vram} GB · ${p.goodFor ? `${t("goodFor")} ${p.goodFor}` : t("goodForNone")}` : `${p.socket} · ${p.cores}/${p.threads}`}
            ${p.usedCount ? ` · ${p.usedCount} ${t("offers")}` : ""}</small></td>
          <td class="num"><span class="bar" style="--w:${Math.min(100, (p.score / (cat === "gpu" ? 520 : 172)) * 100)}%"></span>${p.score}</td>
          <td class="num strong">${eur(p.usedMin)}</td>
          <td class="num">${eur(p.newMin)}</td>
          <td class="num">${p.savingPct != null ? pct(p.savingPct) : "—"}</td>
          <td class="num">${p.value ?? "—"}</td></tr>`,
        )
        .join("")}</tbody></table></div>`;
  $("#sort").onchange = () => go(`/${cat}s`, { sort: $("#sort").value });
}

function listingRow(l, partPrice) {
  const flags = l.flags.map((f) => `<span class="badge bad">${esc(t("flag_" + f))}</span>`).join("");
  return `<li class="listing ${l.flags.length ? "flagged" : ""}">
    ${l.image ? `<img src="${esc(l.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="noimg"></div>`}
    <div><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title)}</a>
      <div class="meta">${SOURCE_NAMES[l.source] || l.source}${l.city ? ` · ${esc(l.city)}` : ""}${l.posted ? ` · ${esc(l.posted)}` : ""}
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
  const used = data.used.filter((l) => showFlagged || !l.flags.length);
  const fresh = data.new.filter((l) => !l.flags.length || showFlagged);
  const hiddenCount = data.used.length + data.new.length - used.length - fresh.length;

  const specs = isGpu
    ? [
        [t("perf"), `${p.score} <small>(${t("perfHelpGpu")})</small>`],
        [t("vram"), `${p.vram} GB`],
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
    <a class="back" href="#/${isGpu ? "gpus" : "cpus"}">← ${t(isGpu ? "navGpus" : "navCpus")}</a>
    <h1>${esc(p.name)}</h1>
    <div class="summary">
      <div><span>${t("usedFrom")}</span><strong>${eur(p.usedMin)}</strong></div>
      <div><span>${t("typicalUsed")}</span><strong>${eur(p.usedMedian)}</strong></div>
      <div><span>${t("newFrom")}</span><strong>${eur(p.newMin)}</strong></div>
      <div><span>${t("saving")}</span><strong>${p.savingPct != null ? pct(p.savingPct) : "—"}</strong></div>
    </div>
    ${isGpu ? `<p class="goodfor">${t("goodFor")}: <strong>${p.goodFor ?? t("goodForNone")}</strong></p>` : ""}
    <details class="specs"><summary>${t("specs")}</summary><dl>${specs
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
    ${await adviceSection(data.build, isGpu)}`;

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
  return `<h2>${t("pairWith")}</h2>
    <p class="hint">${t(isGpu ? "pairCpus" : "pairGpus")}</p>
    <div class="chips">${cards}</div>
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
    <form class="search" id="sf"><input id="q" type="search" placeholder="${esc(t("searchPlaceholder"))}" value="${esc(query)}" autofocus>
      <button class="btn">${t("searchBtn")}</button></form>
    <div id="res"></div>`;
  $("#sf").onsubmit = (e) => {
    e.preventDefault();
    go("/search", { q: $("#q").value.trim() });
  };
  if (!query) return;
  $("#res").innerHTML = `<div class="loading">${t("loading")}</div>`;
  try {
    const r = await api(`/api/live?q=${encodeURIComponent(query)}`);
    const used = r.used.filter((l) => !l.flags.length);
    const newMin = r.new.length ? Math.min(...r.new.map((l) => l.price)) : null;
    $("#res").innerHTML = `
      ${r.errors.length ? `<p class="note">⚠️ ${t("sourceErrors")}: ${esc(r.errors.join("; "))}</p>` : ""}
      <h2>${t("usedOffers")} <small>(${used.length})</small></h2>
      ${used.length ? `<ul class="listings">${used.map((l) => listingRow(l, newMin)).join("")}</ul>` : `<p class="empty">${t("noOffers")}</p>`}
      <h2>${t("newOffers")} <small>(${r.new.length})</small></h2>
      ${r.new.length ? `<ul class="listings">${r.new.map((l) => listingRow(l)).join("")}</ul>` : `<p class="empty">${t("noOffers")}</p>`}`;
  } catch (e) {
    $("#res").innerHTML = `<div class="error">${t("error")}: ${esc(e.message)}</div>`;
  }
}

// ---------- shell ----------
function renderShell() {
  document.documentElement.lang = lang;
  document.title = `${t("appName")} — ${t("tagline")}`;
  $("#nav").innerHTML = [
    ["deals", "#/deals", t("navDeals"), "🏷️"],
    ["gpus", "#/gpus", t("navGpus"), "🎮"],
    ["cpus", "#/cpus", t("navCpus"), "🧠"],
    ["build", "#/build", t("navBuild"), "🧩"],
    ["search", "#/search", t("navSearch"), "🔎"],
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
  $("#footer").textContent = t("disclaimer");
}

window.addEventListener("hashchange", route);
renderShell();
route();

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

// Import offers from a file the person saved on their own computer
// (a skelbiu results page saved as .html, copied text in a .txt, or a .json list).
// Everything happens in the browser: the file is read with FileReader, HTML is
// parsed with DOMParser (which never runs the page's scripts or loads its images),
// and the offers are kept in localStorage. Nothing is fetched and nothing is sent.

const STORE_KEY = "importedOffers";
const MAX_STORED = 3000;
const SKELBIU = "https://www.skelbiu.lt";
const LT_MONTHS = ["sausio", "vasario", "kovo", "balandzio", "geguzes", "birzelio", "liepos", "rugpjucio", "rugsejo", "spalio", "lapkricio", "gruodzio"];
const CITY_NAMES = [
  "Vilnius", "Kaunas", "Klaipėda", "Šiauliai", "Panevėžys", "Alytus", "Marijampolė", "Mažeikiai", "Jonava", "Utena",
  "Kėdainiai", "Telšiai", "Tauragė", "Ukmergė", "Visaginas", "Palanga", "Plungė", "Kretinga", "Šilutė", "Radviliškis",
  "Druskininkai", "Gargždai", "Rokiškis", "Biržai", "Elektrėnai", "Jurbarkas", "Garliava", "Vilkaviškis", "Raseiniai",
  "Anykščiai", "Lentvaris", "Grigiškės", "Prienai", "Kelmė", "Varėna", "Kaišiadorys", "Pasvalys", "Kupiškis", "Zarasai",
  "Šakiai", "Molėtai", "Skuodas", "Šalčininkai", "Trakai", "Širvintos", "Ignalina", "Neringa", "Birštonas", "Joniškis",
  "Pakruojis", "Švenčionys", "Kazlų Rūda", "Kalvarija", "Lazdijai", "Rietavas", "Pagėgiai", "Akmenė", "Naujoji Akmenė",
];

// ---------- small text helpers ----------
const fold = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
/** An element's text with a space between blocks, so "280 €" and "Vilnius" in separate tags don't run together. */
function textOf(el) {
  if (!el) return "";
  const parts = [];
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) parts.push(c.nodeValue);
      else if (c.nodeType === 1 && !/^(script|style|noscript|template)$/i.test(c.nodeName)) walk(c);
    }
  };
  walk(el);
  return clean(parts.join(" "));
}
const clean = (s) => String(s ?? "").replace(/ /g, " ").replace(/\s+/g, " ").trim();

/** "1 350,50 €", "350 EUR", "€ 99" → number, or null. */
export function parseEur(s) {
  const t = clean(s);
  const m = t.match(/(\d[\d ]*(?:[.,]\d{1,2})?)\s*(?:€|eur\b|eurų|euru)/i) || t.match(/(?:€|eur)\s*(\d[\d ]*(?:[.,]\d{1,2})?)/i);
  if (!m) return null;
  const n = parseFloat(m[1].replace(/ /g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 && n < 100000 ? n : null;
}

/** skelbiu's "prieš 5 min.", "vakar", "gruodžio 07 d." → unix seconds, or null. */
export function parsePosted(text, now = Math.floor(Date.now() / 1000)) {
  const t = fold(text);
  const ago = t.match(/pries (\d+) ?(sek|min|val|d|sav|men)/);
  if (ago) return now - parseInt(ago[1], 10) * { sek: 1, min: 60, val: 3600, d: 86400, sav: 604800, men: 2592000 }[ago[2]];
  if (/\bvakar\b/.test(t)) return now - 86400;
  if (/\bsiandien\b/.test(t)) return now - 3600;
  const date = t.match(/(?:(\d{4}) ?m\.? )?([a-z]+) (\d{1,2}) ?d\b/);
  if (date) {
    const m = LT_MONTHS.indexOf(date[2]);
    if (m >= 0) {
      let year = date[1] ? parseInt(date[1], 10) : new Date(now * 1000).getUTCFullYear();
      let ts = Date.UTC(year, m, parseInt(date[3], 10), 12) / 1000;
      if (!date[1] && ts > now + 86400) ts = Date.UTC(--year, m, parseInt(date[3], 10), 12) / 1000;
      return Math.floor(ts);
    }
  }
  return null;
}

/** The posting-time words as written ("prieš 2 val."), to show on the card. */
function postedWords(text) {
  const m = clean(text).match(/(prieš \d+ ?\S+|vakar|šiandien|(?:\d{4} m\. )?[a-ząčęėįšųūž]+ \d{1,2} d\.)/i);
  return m ? m[1] : "";
}

export function findCity(text) {
  const t = fold(text);
  for (const c of CITY_NAMES) if (new RegExp(`(^|[^a-z])${fold(c)}([^a-z]|$)`).test(t)) return c;
  return "";
}

// Same rules as the server's src/lib/categorize.ts, so imported offers land in the same type chips.
const CHIPSET =
  /\b(a320|a520|b350|b450|b550|x370|x470|x570|a620|b650e?|b850|x670e?|x870e?|h110|b150|z170|h310|b360|b365|h370|z370|z390|h410|b460|h510|b560|z490|z590|h610|b660|b760|z690|z790|b860|z890)(m|i|e)?\b/;
const RULES = [
  ["psu", /\b(maitinimo blok\w*|maitinimo saltin\w*|psu|power supply|80 ?plus|(rm|rmx|cx|cxm|hx|hxi|tx|ax|axi|sf|sfx|mwe|cv|focus gx)\s?\d{3,4}\w*|\d{3,4} ?w (gold|bronze|platinum|modul\w*|psu))\b/],
  ["gpu", /\b(vaizdo (plok\w*|kort\w*)|rtx|gtx|geforce|radeon rx|rx \d{3,4}|gpu|arc [ab]\d{3})\b/],
  ["psu", /\b([3-9]\d{2}|1[0-6]\d{2}) ?w\b/],
  ["motherboard", /\b(motinin\w*|pagrindin\w* plok\w*|motherboard|mainboard|mobo)\b/],
  // "NZXT H510 korpusas" is a case, not an Intel H510 board.
  ["case", /\b(korpus\w*|kompiuterio dez\w*)\b/],
  ["motherboard", CHIPSET],
  ["cooling", /\b(ausintuv\w*|ausinim\w*|ausintuvas|ventiliator\w*|fans?|cooler\w*|aio|termo past\w*|thermal paste|radiator\w*|wraith|noctua|arctic (freezer|liquid|p12|p14))\b/],
  ["case", /\b(korpus\w*|case|tower|atx dez\w*|kompiuterio dez\w*)\b/],
  ["ram", /\b(ddr ?[345]|operatyvin\w*|ram|atmint\w*)\b/],
  ["ssd", /\b(ssd|nvme|m\.?2)\b/],
  ["hdd", /\b(hdd|kietasis|kietieji|kietuju|hard (disk|drive)|\d{4} ?rpm)\b/],
  ["cpu", /\b(procesor\w*|ryzen|core i[3579]|intel core|i[3579] \d{4,5}\w*|xeon|athlon|pentium|celeron|cpu)\b/],
];
const CONSOLE = /\b(playstation|ps ?[2345]|xbox|nintendo|switch (oled|lite|2)|steam deck|game ?boy|sega|psp|ps vita)\b/;
const VALID_TYPES = ["gpu", "cpu", "ram", "ssd", "hdd", "psu", "motherboard", "case", "cooling", "console", "game", "other"];
// A game or a controller for a console, not the console itself (kept in step with src/data/consoles.ts).
const WHOLE_CONSOLE = /\b(konsol\w*|console|\d+ ?(gb|tb))\b/;
const GAME = /\b(zaidim(as|ai|u)|game|games|gra|gry|gier|diskas|diskai|cd|cds|fifa|fc ?2\d|ea sports|2k ?\d*|nba ?2k ?\d*|nba|nhl|ufc|f1 ?2\d|call of duty|cod|gta|grand theft auto|god of war|spider ?man|horizon|gran turismo|forza|halo|minecraft|mario|zelda|pokemon|uncharted|last of us|red dead|assassin\w*|far cry|battlefield|need for speed|nfs|mortal kombat|tekken|elden ring|hogwarts|crash bandicoot|lego|sims|just dance|cyberpunk|resident evil|diablo|sonic|kirby|witcher|ragnarok|ratchet|astro bot|it takes two|final fantasy|dark souls|doom|fallout|skyrim|hitman|tomb raider|borderlands|destiny)\b|\b(na|dla|for|do|skirt\w*) (ps ?[345]|playstation ?[345]|xbox|switch|nintendo)\b/;
const CONSOLE_ACC = /\b(ohjain|joy ?cons?|move|lazd\w*|stov\w*|cover\w*|plates|panel\w*|faceplate\w*|zasilacz\w*|instrukcj\w*|manual|dongle|odbiornik\w*|kierownic\w*|hotas|pedal\w*|gamepad\w*|pady|pultel\w*|pultas|controller\w*|kontroler\w*|pad|dualsense|dualshock|joystick\w*|valdikl\w*|vairas|ausines|headset|sluchawk\w*|vr|kamera|kroviklis|ikroviklis|ladowark\w*|laidas|kabel\w*|deklas|etui|skin\w*|lipduk\w*)\b/;

export function guessType(title, consolePage = false) {
  const t = fold(title)
    .replace(/\+/g, " su ")
    .replace(/[-_/|,;:()+]/g, " ")
    .replace(/(rtx|gtx|rx|arc|ryzen)(\d)/g, "$1 $2")
    .replace(/\b(i[3579])(\d)/g, "$1 $2")
    .replace(/\s+/g, " ")
    .replace(/\bsu (originaliu |box |stock )?ausintuv\w*/g, "");
  if (consolePage || CONSOLE.test(t)) {
    if (WHOLE_CONSOLE.test(t)) return "console";
    // "PS5 + FIFA 24" / "PS5 su pulteliu" is a console with extras; "FIFA 24 PS5" is a game.
    const withAt = t.search(/\b(su|ir|with|and|plus|z|i)\b/);
    const extraAt = Math.min(...[t.search(GAME), t.search(CONSOLE_ACC)].map((i) => (i < 0 ? Infinity : i)));
    const consoleAt = t.search(CONSOLE);
    if (extraAt === Infinity) return "console";
    if (withAt >= 0 && consoleAt >= 0 && consoleAt < withAt && withAt < extraAt) return "console";
    return "game";
  }
  for (const [type, re] of RULES) if (re.test(t)) return type;
  return "other";
}

/** Keep only web links, made absolute; saved skelbiu pages often keep "/skelbimai/…" paths. */
function safeUrl(href, base = SKELBIU) {
  if (!href) return "";
  try {
    const u = new URL(href.trim(), base);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "";
  } catch {
    return "";
  }
}

function makeOffer({ title, price, city = "", url = "", postedText = "", type = "", consolePage = false, now, srcId = "", source = "", image = "" }) {
  title = clean(title).slice(0, 200);
  if (!title || title.length < 3) return null;
  const postedAt = parsePosted(postedText, now);
  const skelbiuId = url.match(/skelbiu\.lt\/.*?-(\d{5,})\.html/)?.[1];
  // A "console" label from a source still gets checked: games and controllers go under "game".
  let category = type === "console" ? guessType(title, true) : VALID_TYPES.includes(type) ? type : guessType(title, consolePage);
  // A console for under €30 is a game, a pad or a manual (old handhelds aside).
  if (category === "console" && Number(price) > 0 && Number(price) < 30 && !/\b(game ?boy|psp|ds|2ds|3ds|ps ?[12]|sega|wii)\b/i.test(fold(title))) category = "game";
  return {
    id: `imp-${skelbiuId || (srcId ? clean(srcId).replace(/^skelbiu:/, "").slice(0, 80) : hash(`${url}|${title}|${price}`))}`,
    imported: true,
    source: url.includes("skelbiu.lt") || /skelbiu/i.test(source) ? "skelbiu" : url ? hostOf(url) : clean(source).slice(0, 40) || "import",
    title,
    price: price ?? null,
    city: clean(city) || "",
    url,
    posted: postedWords(postedText),
    postedAt: postedAt ?? now,
    importedAt: now,
    category,
    partId: null,
    image: safeImage(image),
  };
}

/** Only https pictures (http ones would be blocked as mixed content). */
function safeImage(src) {
  src = String(src || "").trim().split(/\s+/)[0];
  if (src.startsWith("//")) src = `https:${src}`;
  try {
    const u = new URL(src);
    return u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "import";
  }
}

function hash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

// ---------- HTML (a saved skelbiu page, or any page with listings) ----------
const LISTING_LINK = /skelbiu\.lt\/skelbimai\/.+-\d{5,}\.html|^\/skelbimai\/.+-\d{5,}\.html/;

/** The listing's picture (lazy-loaded pages keep it in data-src). */
function imgOf(el) {
  for (const img of el?.querySelectorAll?.("img") || []) {
    for (const a of ["data-src", "data-original", "data-lazy", "srcset", "src"]) {
      const v = img.getAttribute(a);
      if (v && /^(https?:)?\/\//.test(v.trim()) && !/\.svg(\?|$)|icon|logo|blank|placeholder/i.test(v)) return v;
    }
  }
  return "";
}

/** Rough PLN→EUR rate for vinted.pl prices; the card says the price is converted. */
export const PLN_PER_EUR = 4.25;

function parseVinted(doc, pageUrl, now) {
  const links = [...doc.querySelectorAll('a[href*="/items/"]')].filter((a) => /\/items\/\d{6,}/.test(a.getAttribute("href")));
  if (!links.length) return [];
  const site = /vinted\.pl/.test(pageUrl) ? "pl" : /vinted\.(lt|com)/.test(pageUrl) ? "lt" : null;
  if (!site && !links.some((a) => /vinted\./.test(a.getAttribute("href")))) return [];
  const base = `https://www.vinted.${site || "lt"}/`;
  const out = [];
  const seen = new Set();
  for (const a of links) {
    const url = safeUrl(a.getAttribute("href"), base).replace(/\?.*$/, "");
    const id = url.match(/\/items\/(\d+)/)?.[1];
    if (!id || seen.has(id)) continue;
    const box = a.closest("[data-testid*='grid-item'], .feed-grid__item, .new-item-box__container") || a.parentElement?.parentElement || a;
    // The link's title reads "RTX 3060, brand: MSI, condition: Good, 300.00 €, 315.70 €" (in the page's language).
    const label = clean(a.getAttribute("title") || a.getAttribute("aria-label") || box.querySelector("img")?.getAttribute("alt") || textOf(a));
    const title = label.split(/,\s*[^,:]{2,30}:\s/)[0];
    let price = parseEur(label) ?? parseEur(textOf(box));
    let pln = null;
    if (price == null) {
      const m = (label + " " + textOf(box)).match(/(\d[\d\s]*(?:[.,]\d{1,2})?)\s*zł/i);
      if (m) {
        pln = parseFloat(m[1].replace(/\s/g, "").replace(",", "."));
        price = Math.round((pln / PLN_PER_EUR) * 100) / 100;
      }
    }
    const o = makeOffer({ title, price, url, now, srcId: `vinted-${id}`, source: `vinted.${url.match(/vinted\.(\w+)/)?.[1] || site || "lt"}`, image: imgOf(box) });
    if (!o) continue;
    o.id = `imp-vinted-${id}`;
    if (pln != null) o.pricePln = pln;
    seen.add(id);
    out.push(o);
  }
  return out;
}

export function parseHtml(html, now = Math.floor(Date.now() / 1000)) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const pageUrl =
    doc.querySelector('link[rel="canonical"]')?.getAttribute("href") ||
    doc.querySelector('meta[property="og:url"]')?.getAttribute("content") ||
    // Chrome writes "<!-- saved from url=(0062)https://… -->" at the top of saved pages.
    html.slice(0, 600).match(/saved from url=\(\d+\)(\S+)/)?.[1] ||
    "";
  const consolePage = /zaidimu-kompiuteriai|zaidimu-konsoles/.test(pageUrl);
  const base = /^https?:/.test(pageUrl) ? pageUrl : SKELBIU;
  const out = [];
  const seen = new Set();

  const push = (o) => {
    if (o && !seen.has(o.id)) {
      seen.add(o.id);
      out.push(o);
    }
  };

  // 0) A saved Vinted catalog page (vinted.lt in EUR, vinted.pl in PLN).
  const vinted = parseVinted(doc, pageUrl, now);
  if (vinted.length) return vinted;

  // 1) skelbiu's own list items: mobile "a.standard-list-item", desktop "li.simpleAds" / ".ads-list-item",
  //    both usually also marked with data-item-id.
  const items = doc.querySelectorAll("a.standard-list-item, li.simpleAds, div.simpleAds, div.ads-list-item, [data-item-id]");
  for (const el of items) {
    if (el.parentElement?.closest("[data-item-id], li.simpleAds, div.simpleAds, div.ads-list-item, a.standard-list-item")) continue; // nested copy of the same ad
    const text = textOf(el);
    if (/^\s*parduota\b/i.test(text) || /\bparduota\b/i.test(clean(el.querySelector(".collapsed-info")?.firstChild?.textContent))) continue;
    const link = el.matches("a[href]") ? el : el.querySelector("a[href*='/skelbimai/']") || el.querySelector("a[href]");
    const url = safeUrl(link?.getAttribute("href"), base);
    const title = textOf(el.querySelector(".adsTitle, .title, [class*='title'], h2, h3")) || link?.getAttribute("title") || textOf(link);
    const price = parseEur(textOf(el.querySelector(".adsPrice, .price, [class*='price'], [class*='Price']")) || text);
    const second = textOf(el.querySelector(".adsCity, .second-line, .second-dataline, [class*='location'], [class*='city'], [class*='City']")) || text;
    const when = textOf(el.querySelector(".adsDate, .second-line, .second-dataline, [class*='date'], [class*='Date']")) || text;
    push(makeOffer({ title, price, city: findCity(second) || findCity(text), url, postedText: when, consolePage, now, image: imgOf(el) }));
  }
  if (out.length) return out;

  // 2) Any other page: every link to an ad, read together with the smallest block around it that holds a price.
  for (const a of doc.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href");
    if (!LISTING_LINK.test(href) && !/\d{5,}/.test(href)) continue;
    let box = a;
    for (let i = 0; i < 6 && box.parentElement && parseEur(textOf(box)) == null; i++) box = box.parentElement;
    const text = textOf(box);
    const price = parseEur(text);
    if (price == null && !LISTING_LINK.test(href)) continue;
    const title = textOf(a) || a.getAttribute("title") || textOf(box.querySelector("h2, h3, [class*='title']"));
    push(makeOffer({ title, price, city: findCity(text), url: safeUrl(href, base), postedText: text, consolePage, now, image: imgOf(box) }));
  }
  if (out.length) return out;

  // 3) No links at all: treat the visible text like a .txt file.
  return parseText(doc.body?.innerText || doc.body?.textContent || "", now);
}

// ---------- plain text (copied from a results page, or typed: "title | 120 € | Kaunas | link") ----------
export function parseText(text, now = Math.floor(Date.now() / 1000)) {
  const lines = String(text).split(/\r?\n/).map(clean).filter(Boolean);
  const out = [];
  const seen = new Set();
  const push = (o) => o && !seen.has(o.id) && (seen.add(o.id), out.push(o));
  const URL_RE = /https?:\/\/[^\s|<>"]+/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // One offer per line, fields split by | ; or tabs.
    const cells = line.split(/\s*(?:\||\t|;)\s*/).filter(Boolean);
    if (cells.length >= 2 && cells.some((c) => parseEur(c) != null || /^\d+([.,]\d+)?$/.test(c))) {
      const url = safeUrl(line.match(URL_RE)?.[0]);
      const priceCell = cells.find((c) => parseEur(c) != null) ?? cells.find((c) => /^\d+([.,]\d+)?$/.test(c));
      const price = parseEur(priceCell) ?? parseFloat(priceCell.replace(",", "."));
      const rest = cells.filter((c) => c !== priceCell && !URL_RE.test(c));
      const title = rest.find((c) => !findCity(c) || c.length > 25) || rest[0];
      const city = findCity(rest.filter((c) => c !== title).join(" "));
      push(makeOffer({ title, price, city, url, postedText: line, now }));
      continue;
    }
    // Copied page text: a price on its own line belongs to the title above it,
    // and the city / "prieš 2 val." line usually comes right before or after.
    const price = parseEur(line);
    if (price == null) continue;
    const priceOnly = clean(line.replace(/(\d[\d ]*(?:[.,]\d{1,2})?)\s*(€|eur\w*)/i, "")).length < 3;
    let title = priceOnly ? "" : clean(line.replace(/(\d[\d ]*(?:[.,]\d{1,2})?)\s*(€|eur\w*)/i, "").replace(URL_RE, ""));
    let j = i - 1;
    const near = [lines[i - 1], lines[i + 1], lines[i - 2]].filter(Boolean).join(" ");
    while (!title && j >= 0 && j >= i - 3) {
      const cand = lines[j--];
      if (parseEur(cand) != null || URL_RE.test(cand) || (findCity(cand) && cand.length < 40) || /^(prieš|vakar|šiandien)/i.test(cand)) continue;
      title = cand;
    }
    const url = safeUrl([lines[i - 1], line, lines[i + 1]].join(" ").match(URL_RE)?.[0]);
    push(makeOffer({ title, price, city: findCity(near), url, postedText: near, now }));
  }
  return out;
}

// ---------- JSON (an array of offers, or { items: [...] } / { offers: [...] }) ----------
export function parseJson(text, now = Math.floor(Date.now() / 1000)) {
  let data = JSON.parse(text);
  if (!Array.isArray(data)) data = data.items || data.offers || data.listings || data.results || [];
  const out = [];
  const seen = new Set();
  for (const r of Array.isArray(data) ? data : []) {
    if (!r || typeof r !== "object") continue;
    const title = r.title ?? r.name ?? r.pavadinimas;
    const rawPrice = r.price ?? r.kaina ?? r.priceEur ?? r.eur;
    const price = typeof rawPrice === "number" ? rawPrice : parseEur(`${rawPrice} €`);
    const o = makeOffer({
      title, price, city: r.city ?? r.miestas ?? r.location ?? "", url: safeUrl(r.url ?? r.link ?? r.href ?? ""),
      postedText: String(r.posted ?? r.date ?? ""), type: r.category ?? r.type, now,
      srcId: r.id != null ? String(r.id) : "", source: typeof r.source === "string" ? r.source : "",
      image: r.image ?? r.imageUrl ?? r.img ?? r.thumbnail ?? r.picture ?? "",
    });
    if (o && !seen.has(o.id)) (seen.add(o.id), out.push(o));
  }
  return out;
}

/** Pick the parser from the file name, falling back to what the content looks like. */
export function parseFileText(name, text, now) {
  const ext = String(name).toLowerCase().split(".").pop();
  const head = text.slice(0, 2000).trimStart();
  if (ext === "json" || /^[[{]/.test(head)) {
    try {
      return parseJson(text, now);
    } catch {
      if (ext === "json") throw new Error("bad-json");
    }
  }
  if (["html", "htm", "mhtml"].includes(ext) || /<(!doctype|html|body|div|a)\b/i.test(head)) return parseHtml(text, now);
  return parseText(text, now);
}

export function readFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ""));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

// ---------- storage ----------
export function loadImported() {
  try {
    const list = JSON.parse(localStorage.getItem(STORE_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Add offers; a repeat (same ad) replaces the older copy. Returns { added, updated, total }. */
export function saveImported(offers) {
  const byId = new Map(loadImported().map((o) => [o.id, o]));
  let added = 0;
  let updated = 0;
  for (const o of offers) {
    byId.has(o.id) ? updated++ : added++;
    byId.set(o.id, { ...byId.get(o.id), ...o });
  }
  const list = [...byId.values()].sort((a, b) => b.importedAt - a.importedAt).slice(0, MAX_STORED);
  localStorage.setItem(STORE_KEY, JSON.stringify(list));
  return { added, updated, total: list.length };
}

export function clearImported() {
  localStorage.removeItem(STORE_KEY);
}

/** Imported / synced offers above this price are almost always mistakes or not parts. */
export const MAX_PART_PRICE = 3500;
// Words that mark an "other" listing as computer stuff after all (brands, part names, LT words).
const PC_HINT =
  /\b(pc|kompiuter\w*|komponent\w*|intel|amd|nvidia|geforce|radeon|ryzen|core i\d|xeon|ssd|hdd|nvme|m\.?2|sata|ddr\d?|ram|dimm|so-?dimm|gpu|cpu|psu|wd|western digital|seagate|samsung|kingston|crucial|corsair|g\.?skill|asus|msi|gigabyte|asrock|evga|zotac|sapphire|noctua|be quiet|nzxt|lian li|fractal|cooler master|thermaltake|deepcool|arctic|seasonic|aio|atx|itx|pcie|pci-e|nas|synology|raid|lga\s?\d+|am[345]\b|plok\w*|procesor\w*|atmint\w*|ausint\w*|ventiliator\w*|korpus\w*|maitinimo|diskas|diskai|disk\w*|playstation|ps[2345]|xbox|nintendo|switch|steam deck|konsol\w*|pultel\w*|joystick|gamepad|karta graficzna|karty graficzne|pamiec\w*|zasilacz\w*|plyta glowna|obudowa|chlodzeni\w*|dysk\w*)\b/i;

/** Hide listings that are clearly not PC parts or consoles (services, cars, jobs…) and price outliers. */
// Whole computers and laptops: the site lists parts and consoles only, never complete builds.
const WHOLE_PC =
  /\b(zaidimu kompiuter(is|iai|i|ius)|kompiuteris|kompiuteriai|kompiuteri|stacionar\w* kompiuter(is|iai|i|ius)|nesiojam\w*|laptop\w*|notebook\w*|macbook\w*|gaming (pc|computer|laptop|rig|setup)|pc build|full (pc|build|setup)|desktop pc|all in one|sistemin\w* blok\w*|thinkpad|legion|katana|vector \d+|rog strix g\d+|rog zephyrus|tuf gaming [af]\d+|nitro [5v]|predator helios|omen \d+|victus|ideapad|vivobook|zenbook|aspire|pavilion|latitude|inspiron|elitebook|probook|alienware|surface (pro|laptop)|loq|thin gf ?63|gf ?63|cyborg \d+|raider ge\w*|stealth \d+|win ?1[01]\w*|windows ?1[01]\w*|komputer (gamingowy|stacjonarny|do gier)|zestaw komputerowy|pc gamingowy)\b(?! (dal\w*|komponent\w*|ausint\w*|korpus\w*|maitinim\w*))/;
// A CPU and a GPU in one title ("Ryzen 7 + RTX 4070") is a build too.
const HAS_CPU = /\b(ryzen ?\d? ?\d{4}\w*|r[3579][ -]\d{4}\w*|core i[3579]|i[3579][ -]\d{4,5}\w*|xeon)\b/;
const HAS_GPU = /\b(rtx ?\d{4}\w*|gtx ?\d{3,4}\w*|rx ?\d{3,4}\w*|arc [ab]\d{3})\b/;
const CONSOLE_WORDS = /\b(playstation|ps[2345]|xbox|nintendo|switch|steam deck|konsol\w*)\b/;

/** True for complete PCs and laptops. Consoles and single parts stay. */
export function isWholePc(o) {
  if (Array.isArray(o.flags) && o.flags.includes("system")) return true;
  const t = fold(o.title);
  if (CONSOLE_WORDS.test(t) && !/\b(pc|kompiuter\w*)\b/.test(t)) return false;
  return WHOLE_PC.test(t) || /^pc\b/.test(t) || (HAS_CPU.test(t) && HAS_GPU.test(t));
}

export function looksLikePart(o) {
  if (o.price != null && o.price > MAX_PART_PRICE) return false;
  if (isWholePc(o)) return false;
  if ((o.category || "other") !== "other") return true;
  return PC_HINT.test(fold(o.title));
}

/** Imported offers that pass the Latest page's filters. */
export function filterImported(list, { type = "", text = "", min = "", max = "", city = "", days = "0", now = Math.floor(Date.now() / 1000) } = {}) {
  // Callers pass days only when the person picked an age themselves, so imports are never hidden by the default.
  const words = fold(text).split(/\s+/).filter(Boolean);
  const lo = min === "" ? null : Number(min);
  const hi = max === "" ? null : Number(max);
  const since = days && days !== "0" ? now - Number(days) * 86400 : null;
  return list.filter((o) => {
    if (!looksLikePart(o)) return false;
    if (type && o.category !== type) return false;
    if (lo != null && !(o.price >= lo)) return false;
    if (hi != null && !(o.price != null && o.price <= hi)) return false;
    if (city && fold(o.city) !== fold(city)) return false;
    if (since && (o.postedAt || o.importedAt) < since) return false;
    if (words.length) {
      const hay = fold(`${o.title} ${o.city}`);
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

/**
 * Ask the site to match imported offers to known parts and compare their prices with new and typical used prices.
 * Sends only titles and prices to this site's own /api/compare; the offers themselves stay on this device.
 */
export async function compareImported() {
  const list = loadImported();
  const todo = list.filter((o) => !o.compared);
  if (!todo.length) return 0;
  const done = new Map((await compareOffers(todo)).map((o) => [o.id, o]));
  localStorage.setItem(STORE_KEY, JSON.stringify(list.map((o) => done.get(o.id) || o)));
  return todo.length;
}

/** Add the site's part match and price comparison to each offer (only titles and prices are sent). */
async function compareOffers(list) {
  const out = [];
  for (let i = 0; i < list.length; i += 500) {
    const chunk = list.slice(i, i + 500);
    const r = await fetch("/api/compare", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ offers: chunk.map((o) => ({ title: o.title, price: o.price })) }),
    });
    if (!r.ok) throw new Error(`compare ${r.status}`);
    const { results } = await r.json();
    chunk.forEach((o, k) => {
      const c = results?.[k];
      out.push(
        !c
          ? o
          : {
              ...o,
              compared: true,
              category: c.category && c.category !== "other" ? c.category : o.category,
              partId: c.partId, partName: c.partName, newMin: c.newMin, usedMedian: c.usedMedian,
              vsNewPct: c.vsNewPct, vsMedianPct: c.vsMedianPct, flags: c.flags || [],
            },
      );
    });
  }
  return out;
}

// ---------- offers synced to the site (KV), shown on every device ----------
const CLOUD_KEY = "cloudOffers";
const CLOUD_AT = "cloudOffersAt";
// Bump when the parsing of synced offers changes, so the stored copy is read again.
const CLOUD_PARSE = "6";

export function loadCloud() {
  try {
    const list = JSON.parse(localStorage.getItem(CLOUD_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * Load the synced offers from /api/offers. Returns true when the list changed since the last visit.
 * The previous copy stays in localStorage, so the list also shows offline.
 */
export async function refreshCloud(now = Math.floor(Date.now() / 1000)) {
  const r = await fetch("/api/offers", { cache: "no-store" });
  if (!r.ok) throw new Error(`offers ${r.status}`);
  const savedAt = r.headers.get("x-saved-at") || "";
  const text = await r.text();
  const stamp = `${CLOUD_PARSE}|${savedAt && savedAt !== "0" ? savedAt : `${text.length}:${hash(text)}`}`;
  if (stamp === localStorage.getItem(CLOUD_AT)) return false;
  let list = parseJson(text, now).map((o) => ({ ...o, imported: true, cloud: true, importedAt: Number(savedAt) || now }));
  try {
    list = await compareOffers(list);
  } catch {
    // Show them without the comparison rather than not at all.
  }
  localStorage.setItem(CLOUD_KEY, JSON.stringify(list));
  localStorage.setItem(CLOUD_AT, stamp);
  return true;
}

/** Offers imported on this device plus the synced ones (a local copy wins over the synced one). */
export function loadAllOffers() {
  const mine = loadImported();
  const ids = new Set(mine.map((o) => o.id));
  return [...mine, ...loadCloud().filter((o) => !ids.has(o.id))];
}

/** The Desktop Search Bridge running on this computer. */
export const BRIDGE = "http://localhost:8765";
export const DESKTOP_URL = `${BRIDGE}/offers.json`;

/**
 * Ask the bridge to search its categories. No timeout on purpose: a deep search takes 30–90 s.
 * `signal` lets the person cancel it.
 */
export async function bridgeSearch(q, signal, now) {
  const r = await fetch(`${BRIDGE}/search?q=${encodeURIComponent(q)}`, { cache: "no-store", signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return parseJson(await r.text(), now);
}

export async function fetchDesktopOffers(now) {
  const r = await fetch(DESKTOP_URL, { cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return parseJson(await r.text(), now);
}

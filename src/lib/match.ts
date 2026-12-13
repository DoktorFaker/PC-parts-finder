import { GPUS, type Gpu } from "../data/gpus";
import { CPUS, type Cpu } from "../data/cpus";

export type Category = "gpu" | "cpu";
export type AnyCategory = Category | "ram" | "ssd" | "hdd";

/** Lower-case, unify separators, split "rtx3060" -> "rtx 3060". */
export function normalize(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[-_/|,;:()+]/g, " ")
    .replace(/(rtx|gtx|rx|arc|ryzen)(\d)/g, "$1 $2")
    .replace(/\b(i[3579])(\d)/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

interface Matcher<T> {
  part: T;
  re: RegExp;
  len: number;
}

function esc(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Build one regex per part. A part's key must stand alone, and must not be
 * followed by a sibling's extra words: "3060" must not match "3060 ti",
 * "4070 ti" must not match "4070 ti super".
 */
function buildMatchers<T extends { key: string; suffix?: string }>(parts: T[]): Matcher<T>[] {
  return parts.map((part) => {
    const extras = parts
      .filter((o) => o !== part && o.key.startsWith(part.key + " "))
      .map((o) => esc(o.key.slice(part.key.length + 1)).replace(/ /g, "\\s*"));
    const body = esc(part.key).replace(/ /g, "\\s*");
    const suffix = part.suffix ?? "";
    const notSibling = extras.length ? `(?!\\s*(?:${extras.join("|")})(?![0-9a-z]))` : "";
    const re = new RegExp(`(?<![0-9a-z])${body}${suffix}(?![0-9a-z])${notSibling}`);
    return { part, re, len: part.key.length };
  });
}

const GPU_M = buildMatchers(GPUS);
const CPU_M = buildMatchers(CPUS);

/** Listing types we never want in price stats. */
const WANTED_OR_SWAP = /\b(perku|perkame|nupirk\w*|ieskau|supirk\w*|superk\w*|keiciu|mainau|keisiu|iesko|reikalinga|reikia)\b/;
/** Empty boxes and broken/for-parts items. */
const JUNK = /\b(dezut\w*|dezes?|tuscia\w* dez\w*|sugedus\w*|neveikian\w*|broken|for parts|daliai|dalims)\b/;
// Whole computers (not parts). "kompiuteriui"/"kompiuteriams" ("for a computer") are fine in part titles.
const WHOLE_SYSTEM =
  /\b(kompiuter(is|iai|i|ius)|nesiojam(as|ieji|i) kompiuter\w*|laptop\w*|notebook\w*|macbook|(gaming |zaidimu )?pc( build)?|stacionar\w* kompiuter\w*|sistemin\w* blok\w*|all in one|komplekt\w*)\b(?! dal\w*| komponent\w*)/;
/** Shop URL paths that hold whole computers. */
const SYSTEM_URL = /\/(stacionarus-kompiuteriai|nesiojami-kompiuteriai|kompiuteriai|zaidimu-kompiuteriai|mini-kompiuteriai|planset\w*)\//;

/** Flags that apply to any listing, whatever the part type. */
export function commonFlags(title: string): string[] {
  const t = normalize(title);
  const f: string[] = [];
  if (WANTED_OR_SWAP.test(t)) f.push("wanted");
  if (JUNK.test(t)) f.push("junk");
  if (WHOLE_SYSTEM.test(t)) f.push("system");
  return f;
}

/** True when a listing is a complete PC/laptop rather than a part. */
export function isWholeSystem(title: string, url = ""): boolean {
  return WHOLE_SYSTEM.test(normalize(title)) || SYSTEM_URL.test(url);
}
// "Radeon" alone is not a GPU word: Ryzen CPUs list "Radeon Graphics" (iGPU).
const GPU_WORDS = /\b(rtx|gtx|rx \d{3,4}|geforce|vaizdo plok\w*|graphics card|arc [ab]\d{3})\b/;
const CPU_WORDS = /\b(ryzen|core i[3579]|i[3579] \d|intel core|procesor\w*|cpu)\b/;
const IS_GPU_ITEM = /\bvaizdo plok\w*/;
const IS_CPU_ITEM = /\bprocesor\w*/;

export interface MatchResult<T> {
  part: T | null;
  /** All distinct parts mentioned (more than one = bundle / multi-item listing) */
  all: T[];
  /** Reasons the listing should be excluded from price stats */
  flags: string[];
}

export function matchTitle(title: string, category: "gpu"): MatchResult<Gpu>;
export function matchTitle(title: string, category: "cpu"): MatchResult<Cpu>;
export function matchTitle(title: string, category: Category): MatchResult<Gpu | Cpu>;
export function matchTitle(title: string, category: Category): MatchResult<Gpu | Cpu> {
  const t = normalize(title);
  const flags: string[] = [];
  if (WANTED_OR_SWAP.test(t)) flags.push("wanted");
  if (JUNK.test(t)) flags.push("junk");
  if (WHOLE_SYSTEM.test(t)) flags.push("system");
  if (category === "gpu" && !IS_GPU_ITEM.test(t) && CPU_WORDS.test(t) && !GPU_WORDS.test(t)) flags.push("other-category");
  if (category === "cpu" && !IS_CPU_ITEM.test(t) && GPU_WORDS.test(t)) flags.push("other-category");

  const matchers: Matcher<Gpu | Cpu>[] = category === "gpu" ? GPU_M : CPU_M;
  const hits = matchers.filter((m) => m.re.test(t)).sort((a, b) => b.len - a.len);
  const all = hits.map((h) => h.part);
  if (all.length > 1) flags.push("multi");
  return { part: all[0] ?? null, all, flags };
}

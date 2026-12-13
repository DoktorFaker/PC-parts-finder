// RAM, SSDs and hard drives aren't tracked by model like GPUs/CPUs.
// They are grouped by spec ("DDR4 16 GB", "NVMe SSD 1 TB", "HDD 2 TB")
// and compared by price per GB.
import { normalize } from "../lib/match";

export type SpecCategory = "ram" | "ssd" | "hdd";

export interface SpecPart {
  id: string;
  category: SpecCategory;
  name: string;
  /** DDR3/DDR4/DDR5, NVMe/SATA, HDD */
  type: string;
  /** Capacity in GB. Also used as `score`, so "value" = GB per euro. */
  gb: number;
  score: number;
  /** Search phrase for marketplaces/shops */
  query: string;
}

const tb = (gb: number) => (gb >= 1000 ? `${gb / 1000} TB` : `${gb} GB`);

function bucket(category: SpecCategory, type: string, gb: number, query: string): SpecPart {
  const id = `${type.toLowerCase()}-${gb >= 1000 ? gb / 1000 + "tb" : gb + "gb"}`;
  const name = category === "ram" ? `${type} RAM ${tb(gb)}` : category === "ssd" ? `${type} SSD ${tb(gb)}` : `HDD ${tb(gb)}`;
  return { id, category, name, type, gb, score: gb, query };
}

export const SPEC_PARTS: SpecPart[] = [
  bucket("ram", "DDR3", 8, "ddr3 8gb"),
  bucket("ram", "DDR3", 16, "ddr3 16gb"),
  bucket("ram", "DDR4", 8, "ddr4 8gb"),
  bucket("ram", "DDR4", 16, "ddr4 16gb"),
  bucket("ram", "DDR4", 32, "ddr4 32gb"),
  bucket("ram", "DDR4", 64, "ddr4 64gb"),
  bucket("ram", "DDR5", 16, "ddr5 16gb"),
  bucket("ram", "DDR5", 32, "ddr5 32gb"),
  bucket("ram", "DDR5", 64, "ddr5 64gb"),
  bucket("ssd", "NVMe", 250, "nvme 256gb"),
  bucket("ssd", "NVMe", 500, "nvme 512gb"),
  bucket("ssd", "NVMe", 1000, "nvme 1tb"),
  bucket("ssd", "NVMe", 2000, "nvme 2tb"),
  bucket("ssd", "NVMe", 4000, "nvme 4tb"),
  bucket("ssd", "SATA", 250, "ssd sata 240gb"),
  bucket("ssd", "SATA", 500, "ssd sata 500gb"),
  bucket("ssd", "SATA", 1000, "ssd sata 1tb"),
  bucket("ssd", "SATA", 2000, "ssd sata 2tb"),
  bucket("hdd", "HDD", 500, "hdd 500gb"),
  bucket("hdd", "HDD", 1000, "hdd 1tb"),
  bucket("hdd", "HDD", 2000, "hdd 2tb"),
  bucket("hdd", "HDD", 3000, "hdd 3tb"),
  bucket("hdd", "HDD", 4000, "hdd 4tb"),
  bucket("hdd", "HDD", 6000, "hdd 6tb"),
  bucket("hdd", "HDD", 8000, "hdd 8tb"),
];

export const SPEC_BY_ID = new Map(SPEC_PARTS.map((p) => [p.id, p]));

const RAM_SIZES = [4, 8, 16, 24, 32, 48, 64, 96, 128];
const GPU_WORDS = /\b(rtx|gtx|geforce|radeon|vaizdo|gddr\d)/;
const SERVER = /\b(sas|ecc|rdimm|lrdimm|registered|reg|serveri\w*|server\w*|u\.?[23]|e3\.?s)\b/;
const LAPTOP_RAM = /\b(so ?dimm|sodimm|nesiojam\w*|laptop\w*|notebook\w*)\b/;
const EXTERNAL = /\b(isorin\w*|portable|usb|external|my passport|elements|t7|t9)\b/;
const SSD_WORDS = /\b(ssd|nvme|m\.?2)\b/;
const HDD_WORDS =
  /\b(hdd|kietasis|kietieji|kietuju|hard (disk|drive)|\d{4} ?rpm|\d{4} aps|barracuda|ironwolf|wd (blue|red|purple|black|green|gold)|exos|skyhawk|toshiba (p300|n300|x300|mg\d+))\b/;

/** All capacities in a title, in GB ("1tb" -> 1000, "512gb" -> 512). */
function capacities(t: string): number[] {
  return [...t.matchAll(/(\d+(?:[.,]\d+)?)\s*(tb|gb)\b/g)].map((m) => {
    const n = parseFloat(m[1].replace(",", "."));
    return m[2] === "tb" ? n * 1000 : n;
  });
}

/** Round marketing sizes to a bucket: 240/256 -> 250, 480/512 -> 500, 960/1024 -> 1000... */
function diskBucket(gb: number): number | null {
  const steps = [250, 500, 1000, 2000, 3000, 4000, 6000, 8000];
  for (const s of steps) if (gb >= s * 0.88 && gb <= s * 1.1) return s;
  return null;
}

export interface SpecMatch {
  part: SpecPart | null;
  flags: string[];
}

export function matchSpec(title: string, category: SpecCategory): SpecMatch {
  const t = normalize(title);
  const flags: string[] = [];
  if (GPU_WORDS.test(t)) flags.push("other-category");
  if (SERVER.test(t)) flags.push("server");

  if (category === "ram") {
    const ddr = [...new Set([...t.matchAll(/\bddr\s?([345])\b/g)].map((m) => m[1]))];
    if (!ddr.length) return { part: null, flags: [...flags, "other-category"] };
    if (ddr.length > 1) flags.push("multi");
    if (LAPTOP_RAM.test(t)) flags.push("laptop");
    // Kits: "2x8gb", "(2x8)", "8x2", "4 x 8 gb"
    const kit = t.match(/\b(\d{1,2})\s?x\s?(\d{1,3})\s?(gb)?\b/);
    let total: number | null = null;
    let module: number | null = null;
    if (kit) {
      const a = +kit[1];
      const b = +kit[2];
      if ([1, 2, 4, 8].includes(a) && RAM_SIZES.includes(b)) [total, module] = [a * b, b];
      else if ([1, 2, 4, 8].includes(b) && RAM_SIZES.includes(a)) [total, module] = [a * b, a];
    }
    const sizes = [...new Set(capacities(t).filter((n) => RAM_SIZES.includes(n)))];
    if (total === null) {
      if (sizes.length > 1) flags.push("multi");
      total = sizes[0] ?? null;
    } else if (sizes.some((s) => s !== total && s !== module)) {
      flags.push("multi");
    }
    const part = SPEC_PARTS.find((p) => p.category === "ram" && p.type === `DDR${ddr[0]}` && p.gb === total) ?? null;
    return { part, flags };
  }

  if (EXTERNAL.test(t)) flags.push("external");
  const isSsd = SSD_WORDS.test(t);
  const isHdd = HDD_WORDS.test(t);
  if (/\bddr\d\b/.test(t)) flags.push("other-category");
  const sizes = [...new Set(capacities(t).map(diskBucket).filter((n): n is number => n !== null))];
  const raw = capacities(t);
  if (sizes.length > 1 || raw.length > sizes.length + 1) flags.push("multi");
  const gb = sizes[0];

  if (category === "ssd") {
    if (!isSsd) return { part: null, flags: [...flags, "other-category"] };
    if (isHdd) flags.push("multi");
    const nvme = /\b(nvme|pcie|gen ?[345])\b/.test(t) || (/\bm\.?2\b/.test(t) && !/\bsata\b/.test(t));
    const type = nvme ? "NVMe" : "SATA";
    const part = SPEC_PARTS.find((p) => p.category === "ssd" && p.type === type && p.gb === gb) ?? null;
    return { part, flags };
  }

  // hdd
  if (!isHdd || (isSsd && !/\bhdd\b/.test(t))) return { part: null, flags: [...flags, "other-category"] };
  if (isSsd) flags.push("multi");
  const part = SPEC_PARTS.find((p) => p.category === "hdd" && p.gb === gb) ?? null;
  return { part, flags };
}

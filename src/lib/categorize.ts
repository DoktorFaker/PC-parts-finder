// Decide what kind of PC part a listing is from its title alone.
// Used for the "Latest" feed, which crawls the whole skelbiu
// "desktop PC components" category without a search phrase.
import { normalize } from "./match";

export type PartType = "gpu" | "cpu" | "ram" | "ssd" | "hdd" | "psu" | "motherboard" | "case" | "cooling" | "console" | "game" | "other";

export const PART_TYPES: PartType[] = ["gpu", "cpu", "ram", "ssd", "hdd", "psu", "motherboard", "case", "cooling", "other"];

const CHIPSET =
  /\b(a320|a520|b350|b450|b550|x370|x470|x570|a620|b650e?|b850|x670e?|x870e?|h110|b150|z170|h310|b360|b365|h370|z370|z390|h410|b460|h510|b560|z490|z590|h610|b660|b760|z690|z790|b860|z890)(m|i|e)?\b/;

// Checked in order: the first rule that matches wins.
const RULES: Array<[PartType, RegExp]> = [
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

export function detectType(title: string): PartType {
  // "Ryzen 5 5600 su aušintuvu" is a CPU sold with its cooler, not a cooler.
  const t = normalize(title).replace(/\bsu (originaliu |box |stock )?ausintuv\w*/g, "");
  for (const [type, re] of RULES) if (re.test(t)) return type;
  return "other";
}

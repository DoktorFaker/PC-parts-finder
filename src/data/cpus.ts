// Processors the site tracks.
//
// `score` is an APPROXIMATE gaming-performance index (CPU-limited,
// 1080p average across many games) with Ryzen 5 5600X = 100. Compiled
// from public review averages and rounded. Edit freely.
//
// `key` + optional `suffix` (regex) is what the title matcher looks for:
// Intel "12400" with suffix "f?" also matches "12400F".

export type Socket = "AM4" | "AM5" | "LGA1151" | "LGA1200" | "LGA1700" | "LGA1851";
export type MemType = "DDR4" | "DDR5";

export interface Cpu {
  id: string;
  key: string;
  suffix?: string;
  name: string;
  brand: "amd" | "intel";
  score: number;
  cores: number;
  threads: number;
  tdp: number;
  socket: Socket;
  memory: MemType[];
  igpu: boolean;
  year: number;
}

const c = (
  id: string,
  key: string,
  name: string,
  brand: Cpu["brand"],
  score: number,
  cores: number,
  threads: number,
  tdp: number,
  socket: Socket,
  memory: MemType[],
  igpu: boolean,
  year: number,
  suffix?: string,
): Cpu => ({ id, key, suffix, name, brand, score, cores, threads, tdp, socket, memory, igpu, year });

const D4: MemType[] = ["DDR4"];
const D5: MemType[] = ["DDR5"];
const D45: MemType[] = ["DDR4", "DDR5"];

export const CPUS: Cpu[] = [
  // AMD AM4
  c("r5-1600", "1600", "Ryzen 5 1600", "amd", 62, 6, 12, 65, "AM4", D4, false, 2017, "(af)?"),
  c("r5-2600", "2600", "Ryzen 5 2600", "amd", 70, 6, 12, 65, "AM4", D4, false, 2018),
  c("r7-2700x", "2700x", "Ryzen 7 2700X", "amd", 74, 8, 16, 105, "AM4", D4, false, 2018),
  c("r5-3600", "3600", "Ryzen 5 3600", "amd", 82, 6, 12, 65, "AM4", D4, false, 2019),
  c("r7-3700x", "3700x", "Ryzen 7 3700X", "amd", 85, 8, 16, 65, "AM4", D4, false, 2019),
  c("r5-5500", "5500", "Ryzen 5 5500", "amd", 88, 6, 12, 65, "AM4", D4, false, 2022),
  c("r5-5600g", "5600g", "Ryzen 5 5600G", "amd", 88, 6, 12, 65, "AM4", D4, true, 2021),
  c("r5-5600", "5600", "Ryzen 5 5600", "amd", 97, 6, 12, 65, "AM4", D4, false, 2022),
  c("r5-5600x", "5600x", "Ryzen 5 5600X", "amd", 100, 6, 12, 65, "AM4", D4, false, 2020),
  c("r7-5700x", "5700x", "Ryzen 7 5700X", "amd", 103, 8, 16, 65, "AM4", D4, false, 2022),
  c("r7-5800x", "5800x", "Ryzen 7 5800X", "amd", 106, 8, 16, 105, "AM4", D4, false, 2020),
  c("r9-5900x", "5900x", "Ryzen 9 5900X", "amd", 108, 12, 24, 105, "AM4", D4, false, 2020),
  c("r9-5950x", "5950x", "Ryzen 9 5950X", "amd", 109, 16, 32, 105, "AM4", D4, false, 2020),
  c("r7-5700x3d", "5700x3d", "Ryzen 7 5700X3D", "amd", 118, 8, 16, 105, "AM4", D4, false, 2024),
  c("r7-5800x3d", "5800x3d", "Ryzen 7 5800X3D", "amd", 124, 8, 16, 105, "AM4", D4, false, 2022),
  // AMD AM5
  c("r5-7500f", "7500f", "Ryzen 5 7500F", "amd", 122, 6, 12, 65, "AM5", D5, false, 2023),
  c("r5-7600", "7600", "Ryzen 5 7600", "amd", 124, 6, 12, 65, "AM5", D5, true, 2023),
  c("r5-7600x", "7600x", "Ryzen 5 7600X", "amd", 127, 6, 12, 105, "AM5", D5, true, 2022),
  c("r7-7700x", "7700x", "Ryzen 7 7700X", "amd", 132, 8, 16, 105, "AM5", D5, true, 2022),
  c("r9-7900x", "7900x", "Ryzen 9 7900X", "amd", 133, 12, 24, 170, "AM5", D5, true, 2022),
  c("r9-7950x", "7950x", "Ryzen 9 7950X", "amd", 136, 16, 32, 170, "AM5", D5, true, 2022),
  c("r7-7800x3d", "7800x3d", "Ryzen 7 7800X3D", "amd", 155, 8, 16, 120, "AM5", D5, true, 2023),
  c("r5-9600x", "9600x", "Ryzen 5 9600X", "amd", 132, 6, 12, 65, "AM5", D5, true, 2024),
  c("r7-9700x", "9700x", "Ryzen 7 9700X", "amd", 137, 8, 16, 65, "AM5", D5, true, 2024),
  c("r7-9800x3d", "9800x3d", "Ryzen 7 9800X3D", "amd", 172, 8, 16, 120, "AM5", D5, true, 2024),
  c("r9-9950x3d", "9950x3d", "Ryzen 9 9950X3D", "amd", 168, 16, 32, 170, "AM5", D5, true, 2025),
  // Intel LGA1151 (8th/9th gen)
  c("i7-8700k", "8700k", "Core i7-8700K", "intel", 80, 6, 12, 95, "LGA1151", D4, true, 2017),
  c("i5-9400f", "9400", "Core i5-9400F", "intel", 72, 6, 6, 65, "LGA1151", D4, false, 2019, "f?"),
  c("i7-9700k", "9700k", "Core i7-9700K", "intel", 88, 8, 8, 95, "LGA1151", D4, true, 2018, "f?"),
  c("i9-9900k", "9900k", "Core i9-9900K", "intel", 92, 8, 16, 95, "LGA1151", D4, true, 2018, "f?"),
  // Intel LGA1200 (10th/11th gen)
  c("i3-10100f", "10100", "Core i3-10100F", "intel", 70, 4, 8, 65, "LGA1200", D4, false, 2020, "f?"),
  c("i5-10400f", "10400", "Core i5-10400F", "intel", 80, 6, 12, 65, "LGA1200", D4, false, 2020, "f?"),
  c("i7-10700k", "10700k", "Core i7-10700K", "intel", 95, 8, 16, 125, "LGA1200", D4, true, 2020, "f?"),
  c("i5-11400f", "11400", "Core i5-11400F", "intel", 90, 6, 12, 65, "LGA1200", D4, false, 2021, "f?"),
  // Intel LGA1700 (12th-14th gen)
  c("i5-12400f", "12400", "Core i5-12400F", "intel", 105, 6, 12, 65, "LGA1700", D45, false, 2022, "f?"),
  c("i5-12600k", "12600k", "Core i5-12600K", "intel", 117, 10, 16, 125, "LGA1700", D45, true, 2021, "f?"),
  c("i7-12700k", "12700k", "Core i7-12700K", "intel", 125, 12, 20, 125, "LGA1700", D45, true, 2021, "f?"),
  c("i9-12900k", "12900k", "Core i9-12900K", "intel", 130, 16, 24, 125, "LGA1700", D45, true, 2021, "f?"),
  c("i5-13400f", "13400", "Core i5-13400F", "intel", 110, 10, 16, 65, "LGA1700", D45, false, 2023, "f?"),
  c("i5-13600k", "13600k", "Core i5-13600K", "intel", 135, 14, 20, 125, "LGA1700", D45, true, 2022, "f?"),
  c("i7-13700k", "13700k", "Core i7-13700K", "intel", 145, 16, 24, 125, "LGA1700", D45, true, 2022, "f?"),
  c("i9-13900k", "13900k", "Core i9-13900K", "intel", 152, 24, 32, 125, "LGA1700", D45, true, 2022, "f?"),
  c("i5-14400f", "14400", "Core i5-14400F", "intel", 113, 10, 16, 65, "LGA1700", D45, false, 2024, "f?"),
  c("i5-14600k", "14600k", "Core i5-14600K", "intel", 138, 14, 20, 125, "LGA1700", D45, true, 2023, "f?"),
  c("i7-14700k", "14700k", "Core i7-14700K", "intel", 150, 20, 28, 125, "LGA1700", D45, true, 2023, "f?"),
  c("i9-14900k", "14900k", "Core i9-14900K", "intel", 155, 24, 32, 125, "LGA1700", D45, true, 2023, "f?"),
  // Intel LGA1851 (Core Ultra 200S)
  c("cu5-245k", "245k", "Core Ultra 5 245K", "intel", 130, 14, 14, 125, "LGA1851", D5, true, 2024, "f?"),
  c("cu7-265k", "265k", "Core Ultra 7 265K", "intel", 140, 20, 20, 125, "LGA1851", D5, true, 2024, "f?"),
  c("cu9-285k", "285k", "Core Ultra 9 285K", "intel", 147, 24, 24, 125, "LGA1851", D5, true, 2024),
];

export const CPU_BY_ID = new Map(CPUS.map((x) => [x.id, x]));

export function cpuQuery(cpu: Cpu): string {
  if (cpu.brand === "amd") return `ryzen ${cpu.key}`;
  if (cpu.socket === "LGA1851") return `ultra ${cpu.key}`;
  return `${cpu.name.match(/i\d/)?.[0] ?? "i5"} ${cpu.key}`;
}

/** Motherboard chipsets per socket, for the build advisor. */
export const CHIPSETS: Record<Socket, string[]> = {
  AM4: ["A520", "B450", "B550", "X570"],
  AM5: ["A620", "B650", "B850", "X670", "X870"],
  LGA1151: ["B360", "B365", "H370", "Z370", "Z390"],
  LGA1200: ["H410", "B460", "H510", "B560", "Z490", "Z590"],
  LGA1700: ["H610", "B660", "B760", "Z690", "Z790"],
  LGA1851: ["B860", "Z890"],
};

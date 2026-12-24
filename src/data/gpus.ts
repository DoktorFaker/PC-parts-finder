// Graphics cards the site tracks.
//
// `score` is an APPROXIMATE relative raster-performance index at 1440p,
// with RTX 3060 12GB = 100. It is compiled from public review averages
// (TechPowerUp / Tom's Hardware style relative-performance charts) and
// rounded. It is good enough to rank cards and estimate FPS, not to
// replace a real benchmark. Edit freely.
//
// `key` is what the title matcher looks for (see src/lib/match.ts).
// `tdp` is board power in watts. `year` is launch year.

export interface Gpu {
  id: string;
  key: string;
  name: string;
  brand: "nvidia" | "amd" | "intel";
  score: number;
  /** Reference capacity for FPS estimates, in GB. */
  vram: number;
  /** Known capacities when a single price group covers multiple variants. */
  vramOptions?: number[];
  tdp: number;
  year: number;
  /** Supports hardware ray tracing / AI upscaling generation */
  features: string[];
}

const g = (
  id: string,
  key: string,
  name: string,
  brand: Gpu["brand"],
  score: number,
  vram: number,
  tdp: number,
  year: number,
  features: string[] = [],
  vramOptions?: number[],
): Gpu => ({ id, key, name, brand, score, vram, tdp, year, features, vramOptions });

const DLSS = ["RT", "DLSS"];
const DLSS3 = ["RT", "DLSS", "Frame Gen"];
const FSR = ["FSR"];
const FSR_RT = ["RT", "FSR"];
const XESS = ["RT", "XeSS"];

export const GPUS: Gpu[] = [
  // NVIDIA GTX 10 / 16
  g("gtx-1050-ti", "1050 ti", "GeForce GTX 1050 Ti", "nvidia", 30, 4, 75, 2016),
  g("gtx-1060", "1060", "GeForce GTX 1060 6GB", "nvidia", 50, 6, 120, 2016),
  g("gtx-1070", "1070", "GeForce GTX 1070", "nvidia", 65, 8, 150, 2016),
  g("gtx-1070-ti", "1070 ti", "GeForce GTX 1070 Ti", "nvidia", 73, 8, 180, 2017),
  g("gtx-1080", "1080", "GeForce GTX 1080", "nvidia", 78, 8, 180, 2016),
  g("gtx-1080-ti", "1080 ti", "GeForce GTX 1080 Ti", "nvidia", 100, 11, 250, 2017),
  g("gtx-1650", "1650", "GeForce GTX 1650", "nvidia", 40, 4, 75, 2019),
  g("gtx-1650-super", "1650 super", "GeForce GTX 1650 Super", "nvidia", 53, 4, 100, 2019),
  g("gtx-1660", "1660", "GeForce GTX 1660", "nvidia", 58, 6, 120, 2019),
  g("gtx-1660-super", "1660 super", "GeForce GTX 1660 Super", "nvidia", 65, 6, 125, 2019),
  g("gtx-1660-ti", "1660 ti", "GeForce GTX 1660 Ti", "nvidia", 66, 6, 120, 2019),
  // NVIDIA RTX 20
  g("rtx-2060", "2060", "GeForce RTX 2060", "nvidia", 85, 6, 160, 2019, DLSS),
  g("rtx-2060-super", "2060 super", "GeForce RTX 2060 Super", "nvidia", 100, 8, 175, 2019, DLSS),
  g("rtx-2070", "2070", "GeForce RTX 2070", "nvidia", 105, 8, 175, 2018, DLSS),
  g("rtx-2070-super", "2070 super", "GeForce RTX 2070 Super", "nvidia", 120, 8, 215, 2019, DLSS),
  g("rtx-2080", "2080", "GeForce RTX 2080", "nvidia", 128, 8, 215, 2018, DLSS),
  g("rtx-2080-super", "2080 super", "GeForce RTX 2080 Super", "nvidia", 135, 8, 250, 2019, DLSS),
  g("rtx-2080-ti", "2080 ti", "GeForce RTX 2080 Ti", "nvidia", 150, 11, 250, 2018, DLSS),
  // NVIDIA RTX 30
  g("rtx-3050", "3050", "GeForce RTX 3050", "nvidia", 70, 8, 130, 2022, DLSS),
  g("rtx-3060", "3060", "GeForce RTX 3060", "nvidia", 100, 12, 170, 2021, DLSS, [8, 12]),
  g("rtx-3060-ti", "3060 ti", "GeForce RTX 3060 Ti", "nvidia", 130, 8, 200, 2020, DLSS),
  g("rtx-3070", "3070", "GeForce RTX 3070", "nvidia", 150, 8, 220, 2020, DLSS),
  g("rtx-3070-ti", "3070 ti", "GeForce RTX 3070 Ti", "nvidia", 158, 8, 290, 2021, DLSS),
  g("rtx-3080", "3080", "GeForce RTX 3080", "nvidia", 195, 10, 320, 2020, DLSS),
  g("rtx-3080-ti", "3080 ti", "GeForce RTX 3080 Ti", "nvidia", 215, 12, 350, 2021, DLSS),
  g("rtx-3090", "3090", "GeForce RTX 3090", "nvidia", 222, 24, 350, 2020, DLSS),
  g("rtx-3090-ti", "3090 ti", "GeForce RTX 3090 Ti", "nvidia", 240, 24, 450, 2022, DLSS),
  // NVIDIA RTX 40
  g("rtx-4060", "4060", "GeForce RTX 4060", "nvidia", 118, 8, 115, 2023, DLSS3),
  g("rtx-4060-ti", "4060 ti", "GeForce RTX 4060 Ti", "nvidia", 140, 8, 160, 2023, DLSS3, [8, 16]),
  g("rtx-4070", "4070", "GeForce RTX 4070", "nvidia", 190, 12, 200, 2023, DLSS3),
  g("rtx-4070-super", "4070 super", "GeForce RTX 4070 Super", "nvidia", 220, 12, 220, 2024, DLSS3),
  g("rtx-4070-ti", "4070 ti", "GeForce RTX 4070 Ti", "nvidia", 245, 12, 285, 2023, DLSS3),
  g("rtx-4070-ti-super", "4070 ti super", "GeForce RTX 4070 Ti Super", "nvidia", 265, 16, 285, 2024, DLSS3),
  g("rtx-4080", "4080", "GeForce RTX 4080", "nvidia", 305, 16, 320, 2022, DLSS3),
  g("rtx-4080-super", "4080 super", "GeForce RTX 4080 Super", "nvidia", 312, 16, 320, 2024, DLSS3),
  g("rtx-4090", "4090", "GeForce RTX 4090", "nvidia", 410, 24, 450, 2022, DLSS3),
  // NVIDIA RTX 50
  g("rtx-5060", "5060", "GeForce RTX 5060", "nvidia", 140, 8, 145, 2025, DLSS3),
  g("rtx-5060-ti", "5060 ti", "GeForce RTX 5060 Ti", "nvidia", 160, 16, 180, 2025, DLSS3, [8, 16]),
  g("rtx-5070", "5070", "GeForce RTX 5070", "nvidia", 235, 12, 250, 2025, DLSS3),
  g("rtx-5070-ti", "5070 ti", "GeForce RTX 5070 Ti", "nvidia", 290, 16, 300, 2025, DLSS3),
  g("rtx-5080", "5080", "GeForce RTX 5080", "nvidia", 345, 16, 360, 2025, DLSS3),
  g("rtx-5090", "5090", "GeForce RTX 5090", "nvidia", 520, 32, 575, 2025, DLSS3),
  // AMD Polaris / RDNA1
  g("rx-570", "rx 570", "Radeon RX 570", "amd", 42, 8, 150, 2017, FSR),
  g("rx-580", "rx 580", "Radeon RX 580", "amd", 47, 8, 185, 2017, FSR),
  g("rx-590", "rx 590", "Radeon RX 590", "amd", 52, 8, 225, 2018, FSR),
  g("rx-5500-xt", "5500 xt", "Radeon RX 5500 XT", "amd", 48, 8, 130, 2019, FSR),
  g("rx-5600-xt", "5600 xt", "Radeon RX 5600 XT", "amd", 75, 6, 150, 2020, FSR),
  g("rx-5700", "5700", "Radeon RX 5700", "amd", 82, 8, 180, 2019, FSR),
  g("rx-5700-xt", "5700 xt", "Radeon RX 5700 XT", "amd", 92, 8, 225, 2019, FSR),
  // AMD RDNA2
  g("rx-6500-xt", "6500 xt", "Radeon RX 6500 XT", "amd", 40, 4, 107, 2022, FSR_RT),
  g("rx-6600", "6600", "Radeon RX 6600", "amd", 95, 8, 132, 2021, FSR_RT),
  g("rx-6600-xt", "6600 xt", "Radeon RX 6600 XT", "amd", 110, 8, 160, 2021, FSR_RT),
  g("rx-6650-xt", "6650 xt", "Radeon RX 6650 XT", "amd", 115, 8, 180, 2022, FSR_RT),
  g("rx-6700-xt", "6700 xt", "Radeon RX 6700 XT", "amd", 135, 12, 230, 2021, FSR_RT),
  g("rx-6750-xt", "6750 xt", "Radeon RX 6750 XT", "amd", 142, 12, 250, 2022, FSR_RT),
  g("rx-6800", "6800", "Radeon RX 6800", "amd", 175, 16, 250, 2020, FSR_RT),
  g("rx-6800-xt", "6800 xt", "Radeon RX 6800 XT", "amd", 200, 16, 300, 2020, FSR_RT),
  g("rx-6900-xt", "6900 xt", "Radeon RX 6900 XT", "amd", 215, 16, 300, 2020, FSR_RT),
  g("rx-6950-xt", "6950 xt", "Radeon RX 6950 XT", "amd", 230, 16, 335, 2022, FSR_RT),
  // AMD RDNA3
  g("rx-7600", "7600", "Radeon RX 7600", "amd", 112, 8, 165, 2023, FSR_RT),
  g("rx-7600-xt", "7600 xt", "Radeon RX 7600 XT", "amd", 118, 16, 190, 2024, FSR_RT),
  g("rx-7700-xt", "7700 xt", "Radeon RX 7700 XT", "amd", 165, 12, 245, 2023, FSR_RT),
  g("rx-7800-xt", "7800 xt", "Radeon RX 7800 XT", "amd", 200, 16, 263, 2023, FSR_RT),
  g("rx-7900-gre", "7900 gre", "Radeon RX 7900 GRE", "amd", 225, 16, 260, 2024, FSR_RT),
  g("rx-7900-xt", "7900 xt", "Radeon RX 7900 XT", "amd", 265, 20, 315, 2022, FSR_RT),
  g("rx-7900-xtx", "7900 xtx", "Radeon RX 7900 XTX", "amd", 305, 24, 355, 2022, FSR_RT),
  // AMD RDNA4
  g("rx-9060-xt", "9060 xt", "Radeon RX 9060 XT", "amd", 160, 16, 160, 2025, FSR_RT),
  g("rx-9070", "9070", "Radeon RX 9070", "amd", 260, 16, 220, 2025, FSR_RT),
  g("rx-9070-xt", "9070 xt", "Radeon RX 9070 XT", "amd", 290, 16, 304, 2025, FSR_RT),
  // Intel Arc
  g("arc-a580", "a580", "Intel Arc A580", "intel", 90, 8, 185, 2023, XESS),
  g("arc-a750", "a750", "Intel Arc A750", "intel", 100, 8, 225, 2022, XESS),
  g("arc-a770", "a770", "Intel Arc A770", "intel", 108, 16, 225, 2022, XESS),
  g("arc-b570", "b570", "Intel Arc B570", "intel", 108, 10, 150, 2025, XESS),
  g("arc-b580", "b580", "Intel Arc B580", "intel", 122, 12, 190, 2024, XESS),
];

export const GPU_BY_ID = new Map(GPUS.map((x) => [x.id, x]));

/** Search phrase used on shop/marketplace search boxes. */
export function gpuQuery(gpu: Gpu): string {
  const prefix = gpu.brand === "nvidia" ? (gpu.id.startsWith("gtx") ? "gtx" : "rtx") : gpu.brand === "amd" ? "rx" : "arc";
  const k = gpu.key.replace(/^rx /, "");
  return `${prefix} ${k}`;
}

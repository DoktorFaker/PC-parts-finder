import { GPUS, type Gpu } from "../data/gpus";
import { CPUS, CHIPSETS, type Cpu } from "../data/cpus";
import { GAMES } from "../data/games";
import { estimateFps } from "./fps";

/**
 * How balanced a CPU+GPU pair is. We count, across all games at 1440p High,
 * how often the CPU is what limits FPS. Lots of CPU-limited games = the GPU
 * is being held back.
 */
export function bottleneck(cpu: Cpu, gpu: Gpu) {
  const at = (res: "1080p" | "1440p") =>
    GAMES.map((g) => estimateFps(g, gpu, cpu.score, res)).filter((e) => e.limitedBy === "cpu").length / GAMES.length;
  const cpuLimited1080 = at("1080p");
  const cpuLimited1440 = at("1440p");
  let rating: "balanced" | "cpu-weak" | "gpu-weak";
  if (cpuLimited1440 > 0.35) rating = "cpu-weak";
  else if (cpuLimited1080 < 0.05 && cpu.score > idealCpuScore(gpu) + 30) rating = "gpu-weak";
  else rating = "balanced";
  return { rating, cpuLimited1080: round2(cpuLimited1080), cpuLimited1440: round2(cpuLimited1440) };
}

/** Rough CPU gaming score that keeps up with a GPU at 1440p. */
export function idealCpuScore(gpu: Gpu): number {
  // Capped: no CPU scales perfectly with the fastest cards.
  return Math.round(Math.min(55 + gpu.score * 0.33, 160));
}

/** Recommended PSU wattage: GPU + CPU boost + 150 W for the rest, with ~35% headroom for spikes. */
export function psuWatts(cpu: Cpu | null, gpu: Gpu | null): number {
  const load = (gpu?.tdp ?? 0) + (cpu ? cpu.tdp * 1.3 : 125) + 150;
  return Math.ceil((load * 1.35) / 50) * 50;
}

export function cpuSuggestionsForGpu(gpu: Gpu): Cpu[] {
  const target = idealCpuScore(gpu);
  return CPUS.filter((c) => c.score >= target - 8 && c.score <= target + 30).sort((a, b) => a.score - b.score);
}

export function gpuSuggestionsForCpu(cpu: Cpu): Gpu[] {
  // GPUs whose ideal CPU is within reach of this CPU.
  return GPUS.filter((g) => {
    const ideal = idealCpuScore(g);
    return ideal <= cpu.score + 8 && ideal >= cpu.score - 30;
  }).sort((a, b) => a.score - b.score);
}

export function buildReport(cpu: Cpu | null, gpu: Gpu | null) {
  const notes: string[] = [];
  const out: Record<string, unknown> = { cpu, gpu, notes };
  if (cpu) {
    out.socket = cpu.socket;
    out.chipsets = CHIPSETS[cpu.socket];
    out.memory = cpu.memory;
    if (!cpu.igpu && !gpu) notes.push("cpu-needs-gpu");
    if (cpu.socket === "AM4" || cpu.socket === "LGA1151" || cpu.socket === "LGA1200") notes.push("platform-old");
    if (cpu.socket === "AM5") notes.push("platform-upgradable");
  }
  if (gpu) {
    out.psu = psuWatts(cpu, gpu);
    if (gpu.vram < 8) notes.push("vram-low");
    out.cpuSuggestions = cpuSuggestionsForGpu(gpu).map((c) => c.id);
  }
  if (cpu && gpu) {
    out.bottleneck = bottleneck(cpu, gpu);
  } else if (cpu) {
    out.gpuSuggestions = gpuSuggestionsForCpu(cpu).map((g) => g.id);
    out.psu = psuWatts(cpu, null);
  }
  return out;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

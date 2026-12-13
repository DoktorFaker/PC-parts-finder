import { GAMES, type Game } from "../data/games";
import type { Gpu } from "../data/gpus";
import type { Cpu } from "../data/cpus";

export type Resolution = "1080p" | "1440p" | "4k";
export type Preset = "medium" | "high" | "ultra";

/** GPU-bound FPS relative to 1080p (rounded from typical review scaling). */
const RES_FACTOR: Record<Resolution, number> = { "1080p": 1, "1440p": 0.72, "4k": 0.42 };
/** GPU-bound FPS relative to the High preset. */
const PRESET_FACTOR: Record<Preset, number> = { medium: 1.3, high: 1, ultra: 0.82 };
const RES_INDEX: Record<Resolution, 0 | 1 | 2> = { "1080p": 0, "1440p": 1, "4k": 2 };

/** A mid-range CPU used when the caller doesn't pick one. */
export const DEFAULT_CPU_SCORE = 110;

export interface FpsEstimate {
  game: string;
  gameId: string;
  resolution: Resolution;
  fps: number;
  limitedBy: "gpu" | "cpu" | "vram" | "cap";
  verdict: "great" | "smooth" | "playable" | "poor";
}

export function verdict(fps: number): FpsEstimate["verdict"] {
  if (fps >= 120) return "great";
  if (fps >= 60) return "smooth";
  if (fps >= 30) return "playable";
  return "poor";
}

export function estimateFps(
  game: Game,
  gpu: Pick<Gpu, "score" | "vram">,
  cpuScore: number,
  resolution: Resolution,
  preset: Preset = "high",
): FpsEstimate {
  let gpuFps = game.gpuFps * (gpu.score / 100) * RES_FACTOR[resolution] * PRESET_FACTOR[preset];
  let limitedBy: FpsEstimate["limitedBy"] = "gpu";
  const need = game.vram[RES_INDEX[resolution]] * (preset === "ultra" ? 1.15 : preset === "medium" ? 0.85 : 1);
  if (gpu.vram < need) {
    // Running out of VRAM causes stutter; model it as a flat penalty.
    gpuFps *= gpu.vram < need - 2 ? 0.55 : 0.8;
    limitedBy = "vram";
  }
  const cpuFps = game.cpuFps * (cpuScore / 100);
  let fps = gpuFps;
  if (cpuFps < fps) {
    fps = cpuFps;
    limitedBy = "cpu";
  }
  if (game.cap && game.cap < fps) {
    fps = game.cap;
    limitedBy = "cap";
  }
  fps = Math.round(fps);
  return { game: game.name, gameId: game.id, resolution, fps, limitedBy, verdict: verdict(fps) };
}

export function fpsTable(gpu: Pick<Gpu, "score" | "vram">, cpu: Pick<Cpu, "score"> | null, preset: Preset = "high") {
  const cpuScore = cpu?.score ?? DEFAULT_CPU_SCORE;
  return GAMES.map((game) => ({
    game: game.name,
    gameId: game.id,
    genre: game.genre,
    results: (["1080p", "1440p", "4k"] as Resolution[]).map((r) => estimateFps(game, gpu, cpuScore, r, preset)),
  }));
}

/**
 * The highest resolution where at least 70% of AAA games reach 60 FPS at High.
 * Used for the one-line "good for" summary.
 */
export function recommendedResolution(gpu: Pick<Gpu, "score" | "vram">, cpuScore = DEFAULT_CPU_SCORE): Resolution | null {
  const aaa = GAMES.filter((g) => g.genre === "aaa");
  let best: Resolution | null = null;
  for (const r of ["1080p", "1440p", "4k"] as Resolution[]) {
    const ok = aaa.filter((g) => estimateFps(g, gpu, cpuScore, r).fps >= 60).length;
    if (ok / aaa.length >= 0.7) best = r;
  }
  return best;
}

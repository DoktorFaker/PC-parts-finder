// Games used for FPS estimates.
//
// `gpuFps`: APPROXIMATE average FPS on an RTX 3060 (score 100) at
//           1080p, High preset, when the GPU is the limit.
// `cpuFps`: APPROXIMATE FPS ceiling with a Ryzen 5 5600X (score 100)
//           when the CPU is the limit (any resolution).
// `vram`:   GB of video memory the High preset wants at 1080p / 1440p / 4K.
// `cap`:    engine FPS cap, if any.
//
// These are rounded from public benchmark reviews and are meant as
// ballpark estimates. Replace with measured data when available.

export interface Game {
  id: string;
  name: string;
  genre: "esports" | "aaa" | "other";
  gpuFps: number;
  cpuFps: number;
  vram: [number, number, number];
  cap?: number;
}

export const GAMES: Game[] = [
  { id: "cs2", name: "Counter-Strike 2", genre: "esports", gpuFps: 220, cpuFps: 320, vram: [4, 5, 6] },
  { id: "valorant", name: "Valorant", genre: "esports", gpuFps: 380, cpuFps: 450, vram: [2, 3, 4] },
  { id: "lol", name: "League of Legends", genre: "esports", gpuFps: 320, cpuFps: 360, vram: [2, 2, 3] },
  { id: "dota2", name: "Dota 2", genre: "esports", gpuFps: 180, cpuFps: 230, vram: [3, 4, 5] },
  { id: "fortnite", name: "Fortnite", genre: "esports", gpuFps: 110, cpuFps: 200, vram: [5, 6, 8] },
  { id: "apex", name: "Apex Legends", genre: "esports", gpuFps: 140, cpuFps: 220, vram: [5, 6, 8] },
  { id: "warzone", name: "Call of Duty: Warzone", genre: "esports", gpuFps: 100, cpuFps: 170, vram: [6, 8, 10] },
  { id: "rivals", name: "Marvel Rivals", genre: "esports", gpuFps: 70, cpuFps: 140, vram: [6, 7, 9] },
  { id: "minecraft", name: "Minecraft (Java)", genre: "other", gpuFps: 200, cpuFps: 250, vram: [2, 3, 4] },
  { id: "gta5", name: "GTA V", genre: "aaa", gpuFps: 120, cpuFps: 160, vram: [4, 5, 7] },
  { id: "rdr2", name: "Red Dead Redemption 2", genre: "aaa", gpuFps: 65, cpuFps: 130, vram: [6, 7, 9] },
  { id: "cyberpunk", name: "Cyberpunk 2077", genre: "aaa", gpuFps: 60, cpuFps: 120, vram: [7, 8, 10] },
  { id: "eldenring", name: "Elden Ring", genre: "aaa", gpuFps: 70, cpuFps: 110, vram: [6, 7, 9], cap: 60 },
  { id: "bg3", name: "Baldur's Gate 3", genre: "aaa", gpuFps: 75, cpuFps: 110, vram: [6, 8, 10] },
  { id: "hogwarts", name: "Hogwarts Legacy", genre: "aaa", gpuFps: 60, cpuFps: 100, vram: [8, 10, 12] },
  { id: "starfield", name: "Starfield", genre: "aaa", gpuFps: 45, cpuFps: 80, vram: [7, 8, 10] },
  { id: "forza5", name: "Forza Horizon 5", genre: "aaa", gpuFps: 95, cpuFps: 180, vram: [6, 8, 10] },
  { id: "wukong", name: "Black Myth: Wukong", genre: "aaa", gpuFps: 50, cpuFps: 120, vram: [7, 8, 10] },
  { id: "alanwake2", name: "Alan Wake 2", genre: "aaa", gpuFps: 40, cpuFps: 110, vram: [8, 10, 12] },
  { id: "helldivers2", name: "Helldivers 2", genre: "aaa", gpuFps: 65, cpuFps: 110, vram: [6, 8, 10] },
  { id: "rust", name: "Rust", genre: "other", gpuFps: 80, cpuFps: 120, vram: [6, 8, 10] },
  { id: "fc25", name: "EA Sports FC 25", genre: "other", gpuFps: 130, cpuFps: 200, vram: [4, 5, 7] },
];

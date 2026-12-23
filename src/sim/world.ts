// Seeded island generation.
import { ItemId, RAW_ITEMS } from "./data";

export function hashSeed(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function mulberry32(a: number): () => number {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function valueNoise(rand: () => number, size: number) {
  const g = new Float32Array(size * size);
  for (let i = 0; i < g.length; i++) g[i] = rand();
  const at = (x: number, y: number) => g[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const tx = smooth(x - xi), ty = smooth(y - yi);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
}

export enum Terrain { Water = 0, Sand = 1, Grass = 2, Rock = 3, Cliff = 4 }

export interface Deposit {
  item: ItemId;
  purity: number; // 0 impure, 1 normal, 2 pure
  tiles: number[];
}

export interface Trait { name: string; desc: string; cliff: number; rock: number; purity: number; clusters: number; minSize: number; maxSize: number; }

export const TRAITS: Trait[] = [
  { name: "Calm Plains", desc: "Few mountains, wide open land.", cliff: 0.78, rock: 0.68, purity: 0, clusters: 1, minSize: 3, maxSize: 7 },
  { name: "Highlands", desc: "Mountain ranges split the island. Bring tunnels.", cliff: 0.63, rock: 0.55, purity: 0.1, clusters: 1, minSize: 3, maxSize: 7 },
  { name: "Rich Veins", desc: "Purer ore everywhere.", cliff: 0.7, rock: 0.6, purity: 0.4, clusters: 0.8, minSize: 3, maxSize: 6 },
  { name: "Scattered Ore", desc: "Many small deposits spread far and wide.", cliff: 0.7, rock: 0.6, purity: 0, clusters: 1.6, minSize: 2, maxSize: 4 },
  { name: "Deep Deposits", desc: "Few, large deposits of mostly impure ore.", cliff: 0.7, rock: 0.6, purity: -0.3, clusters: 0.7, minSize: 6, maxSize: 11 },
];

export function traitFor(seed: string): Trait {
  return TRAITS[hashSeed("trait:" + seed) % TRAITS.length];
}

export interface World {
  trait: Trait;
  seed: string;
  size: number;
  terrain: Uint8Array;
  height: Float32Array; // render height per tile
  ore: (ItemId | null)[];
  purity: Uint8Array;
  deposits: Deposit[];
  spire: { x: number; y: number }; // top-left of the 3x3 spire
}

export const buildable = (t: Terrain) => t === Terrain.Sand || t === Terrain.Grass || t === Terrain.Rock;

const CLUSTERS: Record<string, number> = { iron_ore: 6, copper_ore: 5, coal: 4, limestone: 4, quartz: 3 };

export function generateWorld(seed: string, size = 72): World {
  const rand = mulberry32(hashSeed(seed));
  const trait = traitFor(seed);
  const n1 = valueNoise(rand, 64), n2 = valueNoise(rand, 64), n3 = valueNoise(rand, 64), n4 = valueNoise(rand, 64);
  const terrain = new Uint8Array(size * size);
  const height = new Float32Array(size * size);
  const ore: (ItemId | null)[] = new Array(size * size).fill(null);
  const purity = new Uint8Array(size * size);
  const c = (size - 1) / 2;
  const ang = rand() * Math.PI * 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / size, ny = y / size;
      const f = n1(nx * 5, ny * 5) * 0.55 + n2(nx * 11, ny * 11) * 0.3 + n3(nx * 23, ny * 23) * 0.15;
      // Slightly elongated island
      const dx = (x - c) / c, dy = (y - c) / c;
      const rx = dx * Math.cos(ang) - dy * Math.sin(ang), ry = dx * Math.sin(ang) + dy * Math.cos(ang);
      const d = Math.sqrt(rx * rx * 0.8 + ry * ry * 1.25);
      const h = f * 0.9 + (1 - d * d) * 0.9 - 0.62;
      const e = n4(nx * 6 + 17, ny * 6 + 5) * 0.75 + n3(nx * 19, ny * 19) * 0.25;
      const i = y * size + x;
      let t: Terrain;
      if (h < 0) t = Terrain.Water;
      else if (h < 0.06) t = Terrain.Sand;
      else if (e > trait.cliff && h > 0.12) t = Terrain.Cliff;
      else if (e > trait.rock && h > 0.1) t = Terrain.Rock;
      else t = Terrain.Grass;
      terrain[i] = t;
      height[i] = t === Terrain.Water ? -0.3 : t === Terrain.Cliff ? Math.round((1.0 + (e - trait.cliff) * 12) * 2) / 2 : t === Terrain.Rock ? 0.42 : t === Terrain.Sand ? 0.06 : 0.12;
    }
  }

  // Keep only the largest connected landmass buildable; small islets become water.
  const comp = new Int32Array(size * size).fill(-1);
  let best = -1, bestSize = 0, id = 0;
  for (let i = 0; i < size * size; i++) {
    if (comp[i] !== -1 || !buildable(terrain[i])) continue;
    const stack = [i]; comp[i] = id; let n = 0;
    while (stack.length) {
      const j = stack.pop()!; n++;
      const jx = j % size, jy = (j / size) | 0;
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const kx = jx + ox, ky = jy + oy;
        if (kx < 0 || ky < 0 || kx >= size || ky >= size) continue;
        const k = ky * size + kx;
        if (comp[k] === -1 && buildable(terrain[k])) { comp[k] = id; stack.push(k); }
      }
    }
    if (n > bestSize) { bestSize = n; best = id; }
    id++;
  }
  for (let i = 0; i < size * size; i++) {
    if (buildable(terrain[i]) && comp[i] !== best) { terrain[i] = Terrain.Water; height[i] = -0.3; }
  }
  const onMain = (i: number) => comp[i] === best && buildable(terrain[i]);

  // Spire: buildable 3x3 closest to the land's centre of mass
  let sx = 0, sy = 0, cnt = 0;
  for (let i = 0; i < size * size; i++) if (onMain(i)) { sx += i % size; sy += (i / size) | 0; cnt++; }
  const mx = sx / cnt, my = sy / cnt;
  let spire = { x: Math.round(mx), y: Math.round(my) }, bestD = Infinity;
  for (let y = 2; y < size - 5; y++) for (let x = 2; x < size - 5; x++) {
    let ok = true;
    for (let a = -1; a < 4 && ok; a++) for (let b = -1; b < 4 && ok; b++) if (!onMain((y + a) * size + x + b)) ok = false;
    if (!ok) continue;
    const dd = (x + 1 - mx) ** 2 + (y + 1 - my) ** 2;
    if (dd < bestD) { bestD = dd; spire = { x, y }; }
  }
  for (let a = -1; a < 4; a++) for (let b = -1; b < 4; b++) {
    const i = (spire.y + a) * size + spire.x + b;
    terrain[i] = Terrain.Grass; height[i] = 0.12;
  }
  const scx = spire.x + 1, scy = spire.y + 1;

  // Ore deposits
  const deposits: Deposit[] = [];
  const free = (i: number) => onMain(i) && ore[i] === null &&
    !(Math.abs((i % size) - scx) <= 3 && Math.abs(((i / size) | 0) - scy) <= 3);
  const centres: [number, number][] = [];
  for (const item of RAW_ITEMS) {
    const want = Math.max(1, Math.round(CLUSTERS[item] * trait.clusters));
    for (let k = 0; k < want; k++) {
      // First cluster of each type is guaranteed near the spire.
      for (let attempt = 0; attempt < 1200; attempt++) {
        const maxR = k === 0 && attempt < 600 ? 16 : size;
        let x: number, y: number;
        if (maxR < size) {
          const a = rand() * Math.PI * 2, r = 6 + rand() * (maxR - 6);
          x = Math.round(scx + Math.cos(a) * r); y = Math.round(scy + Math.sin(a) * r);
          if (x < 0 || y < 0 || x >= size || y >= size) continue;
        } else { x = Math.floor(rand() * size); y = Math.floor(rand() * size); }
        const i = y * size + x;
        const dist = Math.hypot(x - scx, y - scy);
        if (!free(i) || dist > maxR || dist < 6) continue;
        if (centres.some(([px, py]) => Math.hypot(px - x, py - y) < (attempt > 900 ? 3 : 5))) continue;
        // Purity: farther away tends to be richer.
        const r = rand() + dist / 40 + trait.purity;
        const pur = r < 0.6 ? 0 : r < 1.15 ? 1 : 2;
        const tiles: number[] = [i];
        ore[i] = item; purity[i] = pur;
        const target = trait.minSize + Math.floor(rand() * (trait.maxSize - trait.minSize + 1));
        for (let g = 0; g < 40 && tiles.length < target; g++) {
          const from = tiles[Math.floor(rand() * tiles.length)];
          const dir = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(rand() * 4)];
          const nx = (from % size) + dir[0], ny = ((from / size) | 0) + dir[1];
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          const j = ny * size + nx;
          if (free(j)) { ore[j] = item; purity[j] = pur; tiles.push(j); }
        }
        deposits.push({ item, purity: pur, tiles });
        centres.push([x, y]);
        break;
      }
    }
  }
  return { trait, seed, size, terrain, height, ore, purity, deposits, spire };
}

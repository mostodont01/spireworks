// The factory simulation. Deterministic, headless, fixed tick.
import {
  BELT_SPEED, BUILDINGS, BuildingKind, ITEM_IDS, ItemId, MINER_RATE, RECIPE_BY_ID, Recipe, TICK, TUNNEL_RANGE,
  isMachine,
} from "./data";
import { Contract, contractsFor } from "./contracts";
import { World, buildable, generateWorld } from "./world";

export const DX = [1, 0, -1, 0];
export const DY = [0, 1, 0, -1];
export const opposite = (d: number) => (d + 2) & 3;

/** Belt progress steps per tile. */
export const STEPS = Math.round(1 / (BELT_SPEED * TICK)); // 10

export type Status = "idle" | "working" | "starved" | "blocked" | "no-recipe" | "no-ore";

export interface Building {
  id: number;
  kind: BuildingKind;
  x: number;
  y: number;
  dir: number;
  // conveyor-like (belt, splitter, tunnel_in, tunnel_out)
  item: ItemId | null;
  p: number;
  stamp: number;
  rr: number; // splitter round robin
  link: number; // tunnel_in -> tunnel_out id, -1 if none
  // machines & miners
  recipe: string | null;
  inBuf: Partial<Record<ItemId, number>>;
  out: number;
  progress: number; // seconds into the current craft, or <0 when not crafting
  status: Status;
  busy: number; // exponential average of "working"
}

export interface Stats {
  delivered: Partial<Record<ItemId, number>>;
  /** deliveries per second, ring buffer of last 60 s */
  ring: Partial<Record<ItemId, number>>[];
}

export interface SaveData {
  v: 1;
  seed: string;
  tick: number;
  contract: number;
  progress: Partial<Record<ItemId, number>>;
  inventory: Partial<Record<ItemId, number>>;
  finishedAt: number | null;
  delivered: Partial<Record<ItemId, number>>;
  buildings: Omit<Building, "stamp" | "link">[];
}

const STARTING_STOCK: Partial<Record<ItemId, number>> = {};

export class Sim {
  world: World;
  contracts: Contract[];
  tick = 0;
  contract = 0; // index of the active contract; == contracts.length when done
  progress: Partial<Record<ItemId, number>> = {};
  inventory: Partial<Record<ItemId, number>> = { ...STARTING_STOCK };
  finishedAt: number | null = null;
  buildings = new Map<number, Building>();
  grid: Int32Array;
  stats: Stats = { delivered: {}, ring: Array.from({ length: 60 }, () => ({})) };
  private nextId = 1;
  /** Called when a contract completes (index of completed contract). */
  onContract: ((i: number) => void) | null = null;
  /** Bumped whenever the set of buildings changes, so renderers know to rebuild. */
  version = 0;

  constructor(seed: string) {
    this.world = generateWorld(seed);
    this.contracts = contractsFor(seed);
    const n = this.world.size;
    this.grid = new Int32Array(n * n).fill(-1);
    const s = this.world.spire;
    this.addBuilding("spire", s.x, s.y, 0);
  }

  get seed() { return this.world.seed; }
  get time() { return this.tick * TICK; }
  get done() { return this.contract >= this.contracts.length; }

  at(x: number, y: number): Building | undefined {
    const n = this.world.size;
    if (x < 0 || y < 0 || x >= n || y >= n) return undefined;
    const id = this.grid[y * n + x];
    return id < 0 ? undefined : this.buildings.get(id);
  }

  unlocked(kind: BuildingKind): boolean {
    return BUILDINGS[kind].unlockedAt <= this.contract;
  }

  canAfford(kind: BuildingKind): boolean {
    return BUILDINGS[kind].cost.every(([it, n]) => (this.inventory[it] ?? 0) >= n);
  }

  /** Why a building can't go here, or null if it can. */
  canPlace(kind: BuildingKind, x: number, y: number, dir: number): string | null {
    if (kind === "spire") return "There is only one Spire";
    if (!this.unlocked(kind)) return "Locked: finish more contracts";
    const n = this.world.size;
    if (x < 0 || y < 0 || x >= n || y >= n) return "Off the map";
    const i = y * n + x;
    if (!buildable(this.world.terrain[i])) return "Can't build on water or cliffs";
    const existing = this.at(x, y);
    if (existing) {
      // Same-kind re-place = rotate, always allowed for conveyors.
      if (existing.kind === kind && existing.dir !== dir) return null;
      return "Occupied";
    }
    if (kind === "miner" && !this.world.ore[i]) return "Miners go on ore deposits";
    if (kind === "tunnel_out") return null;
    if (!this.canAfford(kind)) return "Not enough items in the Spire";
    return null;
  }

  place(kind: BuildingKind, x: number, y: number, dir: number): Building | null {
    if (this.canPlace(kind, x, y, dir)) return null;
    const existing = this.at(x, y);
    if (existing) {
      existing.dir = dir;
      this.relink();
      this.version++;
      return existing;
    }
    for (const [it, k] of BUILDINGS[kind].cost) this.inventory[it] = (this.inventory[it] ?? 0) - k;
    const b = this.addBuilding(kind, x, y, dir);
    if (kind === "miner") b.recipe = this.world.ore[y * this.world.size + x];
    this.relink();
    return b;
  }

  private addBuilding(kind: BuildingKind, x: number, y: number, dir: number): Building {
    const b: Building = {
      id: this.nextId++, kind, x, y, dir, item: null, p: 0, stamp: -1, rr: 0, link: -1,
      recipe: null, inBuf: {}, out: 0, progress: -1, status: "idle", busy: 0,
    };
    this.buildings.set(b.id, b);
    const size = BUILDINGS[kind].size, n = this.world.size;
    for (let a = 0; a < size; a++) for (let c = 0; c < size; c++) this.grid[(y + a) * n + x + c] = b.id;
    this.version++;
    return b;
  }

  /** Remove the building at x,y. Refunds its cost and buffered items to the Spire. */
  remove(x: number, y: number): boolean {
    const b = this.at(x, y);
    if (!b || b.kind === "spire") return false;
    for (const [it, k] of BUILDINGS[b.kind].cost) this.addInv(it, k);
    this.refundBuffers(b);
    if (b.item) this.addInv(b.item, 1);
    this.buildings.delete(b.id);
    this.grid[b.y * this.world.size + b.x] = -1;
    this.relink();
    this.version++;
    return true;
  }

  private refundBuffers(b: Building) {
    for (const [it, k] of Object.entries(b.inBuf) as [ItemId, number][]) if (k > 0) this.addInv(it, k);
    b.inBuf = {};
    if (b.out > 0 && b.recipe && isMachine(b.kind)) this.addInv(RECIPE_BY_ID[b.recipe].output[0], b.out);
    b.out = 0;
    b.progress = -1;
  }

  rotate(id: number, by = 1) {
    const b = this.buildings.get(id);
    if (!b || b.kind === "spire") return;
    b.dir = (b.dir + by + 4) & 3;
    this.relink();
    this.version++;
  }

  setRecipe(id: number, recipe: string | null) {
    const b = this.buildings.get(id);
    if (!b || !isMachine(b.kind)) return;
    if (recipe && RECIPE_BY_ID[recipe]?.machine !== b.kind) return;
    if (b.recipe === recipe) return;
    this.refundBuffers(b);
    b.recipe = recipe;
    this.version++;
  }

  private addInv(it: ItemId, k: number) {
    this.inventory[it] = (this.inventory[it] ?? 0) + k;
  }

  /** Tunnel entrances link to the nearest exit ahead facing the same way. */
  private relink() {
    for (const b of this.buildings.values()) {
      if (b.kind !== "tunnel_in") continue;
      b.link = -1;
      for (let k = 1; k <= TUNNEL_RANGE + 1; k++) {
        const t = this.at(b.x + DX[b.dir] * k, b.y + DY[b.dir] * k);
        if (t && t.kind === "tunnel_out" && t.dir === b.dir) { b.link = t.id; break; }
        if (t && t.kind === "tunnel_in" && t.dir === b.dir) break;
      }
    }
  }

  /** Can this building take this item, arriving while moving in direction d? */
  private accepts(t: Building, item: ItemId, d: number): boolean {
    switch (t.kind) {
      case "belt": return t.item === null && t.dir !== opposite(d);
      case "splitter":
      case "tunnel_in": return t.item === null && t.dir === d;
      case "tunnel_out": return false;
      case "miner": return false;
      case "spire": return true;
      default: {
        if (d === opposite(t.dir) || !t.recipe) return false;
        const r = RECIPE_BY_ID[t.recipe];
        const inp = r.inputs.find(([it]) => it === item);
        if (!inp) return false;
        return (t.inBuf[item] ?? 0) < inp[1] * 3;
      }
    }
  }

  private insert(t: Building, item: ItemId, d: number): boolean {
    if (t.stamp !== this.tick && isConveyor(t.kind)) this.updateConveyor(t);
    if (!this.accepts(t, item, d)) return false;
    switch (t.kind) {
      case "belt": case "splitter": case "tunnel_in":
        t.item = item;
        // Side-loaded items join halfway along.
        t.p = t.kind === "belt" && t.dir !== d ? Math.floor(STEPS / 2) : 0;
        return true;
      case "spire": this.deliver(item); return true;
      default: t.inBuf[item] = (t.inBuf[item] ?? 0) + 1; return true;
    }
  }

  private deliver(item: ItemId) {
    this.stats.delivered[item] = (this.stats.delivered[item] ?? 0) + 1;
    const ring = this.stats.ring[Math.floor(this.time) % 60];
    ring[item] = (ring[item] ?? 0) + 1;
    const c = this.contracts[this.contract];
    if (c) {
      const need = c.needs.find(([it]) => it === item);
      if (need && (this.progress[item] ?? 0) < need[1]) {
        this.progress[item] = (this.progress[item] ?? 0) + 1;
        if (c.needs.every(([it, k]) => (this.progress[it] ?? 0) >= k)) {
          const done = this.contract;
          this.contract++;
          this.progress = {};
          if (this.done) this.finishedAt = this.tick;
          this.version++;
          this.onContract?.(done);
        }
        return;
      }
    }
    this.addInv(item, 1);
  }

  private target(b: Building): Building | undefined {
    if (b.kind === "tunnel_in") return b.link >= 0 ? this.buildings.get(b.link) : undefined;
    return this.at(b.x + DX[b.dir], b.y + DY[b.dir]);
  }

  private updateConveyor(b: Building) {
    if (b.stamp === this.tick) return;
    b.stamp = this.tick;
    if (!b.item) return;
    if (b.p < STEPS) b.p++;
    if (b.p < STEPS) return;
    if (b.kind === "splitter") {
      for (let k = 0; k < 3; k++) {
        const side = (b.rr + k) % 3;
        const d = side === 0 ? b.dir : side === 1 ? (b.dir + 3) & 3 : (b.dir + 1) & 3;
        const t = this.at(b.x + DX[d], b.y + DY[d]);
        if (t && this.insert(t, b.item, d)) { b.item = null; b.p = 0; b.rr = (side + 1) % 3; return; }
      }
      return;
    }
    if (b.kind === "tunnel_in") {
      const t = this.target(b);
      if (t && t.stamp !== this.tick) this.updateConveyor(t);
      if (t && t.item === null) { t.item = b.item; t.p = 0; b.item = null; b.p = 0; }
      return;
    }
    const t = this.target(b);
    if (t && this.insert(t, b.item, b.dir)) { b.item = null; b.p = 0; }
  }

  private pushOut(b: Building, item: ItemId) {
    if (b.out <= 0) return;
    const t = this.target(b);
    if (t && this.insert(t, item, b.dir)) b.out--;
  }

  step(n = 1) {
    for (let s = 0; s < n; s++) this.stepOnce();
  }

  private stepOnce() {
    this.tick++;
    if (this.tick % 20 === 0) this.stats.ring[Math.floor(this.time) % 60] = {};
    for (const b of this.buildings.values()) if (isConveyor(b.kind)) this.updateConveyor(b);
    for (const b of this.buildings.values()) {
      if (b.kind === "miner") this.stepMiner(b);
      else if (isMachine(b.kind)) this.stepMachine(b);
    }
  }

  private stepMiner(b: Building) {
    const i = b.y * this.world.size + b.x;
    const item = this.world.ore[i];
    if (!item) { b.status = "no-ore"; return; }
    if (b.out < 4) {
      if (b.progress < 0) b.progress = 0;
      b.progress += (MINER_RATE[this.world.purity[i]] / 60) * TICK;
      if (b.progress >= 1) { b.progress -= 1; b.out++; }
      b.status = "working";
    } else b.status = "blocked";
    this.pushOut(b, item);
    b.busy = b.busy * 0.995 + (b.status === "working" ? 0.005 : 0);
  }

  private stepMachine(b: Building) {
    if (!b.recipe) { b.status = "no-recipe"; b.busy *= 0.995; return; }
    const r: Recipe = RECIPE_BY_ID[b.recipe];
    const [outItem, outAmt] = r.output;
    if (b.progress < 0) {
      const room = b.out + outAmt <= Math.max(outAmt * 2, 4);
      const have = r.inputs.every(([it, k]) => (b.inBuf[it] ?? 0) >= k);
      if (have && room) {
        for (const [it, k] of r.inputs) b.inBuf[it] = (b.inBuf[it] ?? 0) - k;
        b.progress = 0;
      } else b.status = have ? "blocked" : "starved";
    }
    if (b.progress >= 0) {
      b.progress += TICK;
      b.status = "working";
      if (b.progress >= r.time - 1e-9) { b.out += outAmt; b.progress = -1; }
    }
    this.pushOut(b, outItem);
    b.busy = b.busy * 0.995 + (b.status === "working" ? 0.005 : 0);
  }

  /** Items per minute delivered to the Spire over the last minute. */
  ratePerMin(item: ItemId): number {
    let s = 0;
    const cur = Math.floor(this.time) % 60;
    for (let k = 0; k < 60; k++) if (k !== cur) s += this.stats.ring[k][item] ?? 0;
    return (s * 60) / Math.min(59, Math.max(1, Math.floor(this.time)));
  }

  save(): SaveData {
    return {
      v: 1, seed: this.seed, tick: this.tick, contract: this.contract, progress: { ...this.progress },
      inventory: { ...this.inventory }, finishedAt: this.finishedAt, delivered: { ...this.stats.delivered },
      buildings: [...this.buildings.values()].filter((b) => b.kind !== "spire").map(({ stamp: _s, link: _l, ...rest }) => ({
        ...rest, inBuf: { ...rest.inBuf },
      })),
    };
  }

  static load(d: SaveData): Sim {
    const sim = new Sim(d.seed);
    sim.tick = d.tick;
    sim.contract = d.contract;
    sim.progress = { ...d.progress };
    sim.inventory = { ...d.inventory };
    sim.finishedAt = d.finishedAt;
    sim.stats.delivered = { ...d.delivered };
    for (const s of d.buildings) {
      const b = sim.addBuilding(s.kind, s.x, s.y, s.dir);
      Object.assign(b, { ...s, id: b.id, stamp: -1, link: -1, inBuf: { ...s.inBuf } });
    }
    sim.relink();
    return sim;
  }
}

export const isConveyor = (k: BuildingKind) => k === "belt" || k === "splitter" || k === "tunnel_in" || k === "tunnel_out";

export function emptyCounts(): Record<ItemId, number> {
  return Object.fromEntries(ITEM_IDS.map((i) => [i, 0])) as Record<ItemId, number>;
}

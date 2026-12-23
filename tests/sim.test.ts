import { describe, expect, it } from "vitest";
import { BUILDINGS, ItemId, MACHINE_KINDS, RAW_ITEMS, RECIPES, TICK } from "../src/sim/data";
import { contractsFor } from "../src/sim/contracts";
import { Sim } from "../src/sim/sim";
import { Terrain, buildable, generateWorld } from "../src/sim/world";

const E = 0, S = 1, N = 3;
const secs = (s: number) => Math.round(s / TICK);

/** A sim whose island is flattened to grass with no ore, so tests can lay out factories freely. */
function flatSim(seed = "test") {
  const sim = new Sim(seed);
  sim.world.terrain.fill(Terrain.Grass);
  sim.world.ore.fill(null);
  return sim;
}
function ore(sim: Sim, x: number, y: number, item: ItemId, purity = 1) {
  const i = y * sim.world.size + x;
  sim.world.ore[i] = item;
  sim.world.purity[i] = purity;
}
function belt(sim: Sim, x0: number, y0: number, dir: number, len: number) {
  const dx = [1, 0, -1, 0][dir], dy = [0, 1, 0, -1][dir];
  for (let k = 0; k < len; k++) expect(sim.place("belt", x0 + dx * k, y0 + dy * k, dir)).not.toBeNull();
}

describe("world generation", () => {
  it("is deterministic", () => {
    const a = generateWorld("hello"), b = generateWorld("hello"), c = generateWorld("other");
    expect(Buffer.from(a.terrain)).toEqual(Buffer.from(b.terrain));
    expect(a.ore).toEqual(b.ore);
    expect(Buffer.from(a.terrain)).not.toEqual(Buffer.from(c.terrain));
  });

  it("gives every seed a buildable spire and every ore near it", () => {
    for (let k = 0; k < 150; k++) {
      const w = generateWorld("seed-" + k);
      const n = w.size;
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++)
        expect(buildable(w.terrain[(w.spire.y + a) * n + w.spire.x + b])).toBe(true);
      for (const item of RAW_ITEMS) {
        const near = w.deposits.some((d) => d.item === item && d.tiles.some((t) => {
          const x = t % n, y = Math.floor(t / n);
          return Math.hypot(x - w.spire.x - 1, y - w.spire.y - 1) <= 18;
        }));
        expect(near, `seed-${k} lacks ${item} near the spire`).toBe(true);
      }
      for (const d of w.deposits) for (const t of d.tiles) expect(buildable(w.terrain[t])).toBe(true);
    }
  });
});

describe("progression", () => {
  it("every contract item can be made with the machines unlocked by then", () => {
    for (let k = 0; k < 50; k++) {
      const cs = contractsFor("s" + k);
      expect(cs).toHaveLength(5);
      expect(cs[4].needs[0][0]).toBe("spire_core");
      cs.forEach((c, i) => {
        const machines = MACHINE_KINDS.filter((m) => BUILDINGS[m].unlockedAt <= i);
        const can = new Set<ItemId>(RAW_ITEMS);
        let grew = true;
        while (grew) {
          grew = false;
          for (const r of RECIPES) {
            if (!machines.includes(r.machine) || can.has(r.output[0])) continue;
            if (r.inputs.every(([it]) => can.has(it))) { can.add(r.output[0]); grew = true; }
          }
        }
        for (const [it] of c.needs) expect(can.has(it), `contract ${i} needs ${it}`).toBe(true);
        // Buildings unlocked by finishing this contract must be affordable from items makeable now.
        for (const m of MACHINE_KINDS.filter((m) => BUILDINGS[m].unlockedAt === i + 1))
          for (const [it] of BUILDINGS[m].cost) expect(can.has(it), `${m} costs ${it}`).toBe(true);
      });
    }
  });

  it("each recipe has exactly one machine and one producer per item", () => {
    const outs = RECIPES.map((r) => r.output[0]);
    expect(new Set(outs).size).toBe(outs.length);
  });
});

describe("simulation", () => {
  it("miner -> belt -> spire delivers at the miner rate", () => {
    const sim = flatSim();
    const { x, y } = sim.world.spire;
    ore(sim, x - 6, y + 1, "iron_ore", 1); // 40/min
    expect(sim.place("miner", x - 6, y + 1, E)).not.toBeNull();
    belt(sim, x - 5, y + 1, E, 5);
    sim.step(secs(90));
    const got = sim.stats.delivered.iron_ore ?? 0;
    expect(got).toBeGreaterThan(55);
    expect(got).toBeLessThanOrEqual(60);
    expect(sim.ratePerMin("iron_ore")).toBeGreaterThan(36);
    expect(sim.ratePerMin("iron_ore")).toBeLessThan(44);
  });

  it("a belt carries at most 120 items per minute", () => {
    const sim = flatSim();
    const { x, y } = sim.world.spire;
    // Main line along y+1 into the spire's west side, fed by 6 pure miners from the north.
    belt(sim, x - 10, y + 1, E, 10);
    for (let k = 0; k < 6; k++) {
      ore(sim, x - 10 + k, y - 1, "copper_ore", 2);
      sim.place("miner", x - 10 + k, y - 1, S);
      sim.place("belt", x - 10 + k, y, S);
    }
    sim.step(secs(120));
    const rate = sim.ratePerMin("copper_ore");
    expect(rate).toBeGreaterThan(110);
    expect(rate).toBeLessThanOrEqual(121);
  });

  it("runs a two-step chain: ore -> ingot -> rods", () => {
    const sim = flatSim();
    const { x, y } = sim.world.spire;
    ore(sim, x - 5, y + 1, "iron_ore", 1);
    sim.place("miner", x - 5, y + 1, E);
    const sm = sim.place("smelter", x - 4, y + 1, E)!;
    sim.place("belt", x - 3, y + 1, E);
    const co = sim.place("constructor", x - 2, y + 1, E)!;
    sim.place("belt", x - 1, y + 1, E);
    sim.setRecipe(sm.id, "iron_ingot");
    sim.setRecipe(co.id, "iron_rod");
    sim.step(secs(120));
    // 40 ore/min -> 30 ingots/min smelter cap... smelter makes 30/min, rods 30/min
    const rods = sim.stats.delivered.iron_rod ?? 0;
    expect(rods).toBeGreaterThan(50);
    expect(rods).toBeLessThanOrEqual(60);
    expect(sm.busy).toBeGreaterThan(0.5);
  });

  it("refuses wrong items and items from the front", () => {
    const sim = flatSim();
    const { x, y } = sim.world.spire;
    ore(sim, x - 4, y + 1, "copper_ore", 2);
    sim.place("miner", x - 4, y + 1, E);
    const sm = sim.place("smelter", x - 3, y + 1, E)!;
    sim.setRecipe(sm.id, "iron_ingot");
    sim.step(secs(20));
    expect(sm.inBuf.copper_ore ?? 0).toBe(0);
    const miner = sim.at(x - 4, y + 1)!;
    expect(miner.status).toBe("blocked");
  });

  it("splitter splits evenly", () => {
    const sim = flatSim();
    const { x, y } = sim.world.spire;
    // Miner west of spire, splitter: front goes to spire west side, left/right go up/down to spire via belts.
    ore(sim, x - 6, y + 1, "limestone", 2);
    sim.place("miner", x - 6, y + 1, E);
    sim.place("belt", x - 5, y + 1, E);
    sim.place("splitter", x - 4, y + 1, E);
    const a = sim.place("constructor", x - 4, y, N)!; // left
    const b = sim.place("constructor", x - 4, y + 2, S)!; // right
    const c = sim.place("constructor", x - 3, y + 1, E)!; // front
    for (const m of [a, b, c]) sim.setRecipe(m.id, "concrete");
    sim.step(secs(60));
    const counts = [a, b, c].map((m) => (m.inBuf.limestone ?? 0) + (m.progress >= 0 ? 3 : 0) + m.out * 3);
    const total = counts.reduce((p, q) => p + q, 0);
    expect(total).toBeGreaterThan(60);
    for (const k of counts) expect(Math.abs(k - total / 3)).toBeLessThanOrEqual(4);
  });

  it("tunnels pass under a crossing belt", () => {
    const sim = flatSim();
    const { x, y } = sim.world.spire;
    ore(sim, x - 8, y + 1, "coal", 1);
    sim.place("miner", x - 8, y + 1, E);
    sim.place("tunnel_in", x - 7, y + 1, E);
    // a crossing belt going south at x-5
    belt(sim, x - 5, y - 3, S, 8);
    sim.place("tunnel_out", x - 3, y + 1, E);
    belt(sim, x - 2, y + 1, E, 2);
    sim.step(secs(60));
    expect(sim.stats.delivered.coal ?? 0).toBeGreaterThan(30);
    // crossing belt has items piled only from nothing: it has no source, so it is empty
    expect(sim.at(x - 5, y + 1)!.item).toBeNull();
  });

  it("locks, costs and refunds", () => {
    const sim = flatSim();
    const { x, y } = sim.world.spire;
    expect(sim.canPlace("assembler", x - 3, y, E)).toMatch(/Locked/);
    sim.contract = 1;
    expect(sim.canPlace("assembler", x - 3, y, E)).toMatch(/Not enough/);
    sim.inventory = { iron_plate: 8, screw: 40 };
    expect(sim.place("assembler", x - 3, y, E)).not.toBeNull();
    expect(sim.inventory.iron_plate).toBe(0);
    sim.remove(x - 3, y);
    expect(sim.inventory.iron_plate).toBe(8);
    expect(sim.inventory.screw).toBe(40);
  });

  it("completes contracts in order and records the finish time", () => {
    const sim = flatSim("contracts");
    const deliver = (it: ItemId, n: number) => { for (let k = 0; k < n; k++) (sim as any).deliver(it); };
    let completed: number[] = [];
    sim.onContract = (i) => completed.push(i);
    deliver("iron_ore", 5); // not needed: goes to inventory
    expect(sim.inventory.iron_ore).toBe(5);
    for (let i = 0; i < 5; i++) {
      sim.step(10);
      for (const [it, k] of sim.contracts[i].needs) deliver(it, k + 2);
      expect(sim.contract).toBe(i + 1);
    }
    expect(completed).toEqual([0, 1, 2, 3, 4]);
    expect(sim.done).toBe(true);
    expect(sim.finishedAt).toBe(50);
  });

  it("save/load continues identically", () => {
    const build = () => {
      const sim = flatSim("save");
      const { x, y } = sim.world.spire;
      ore(sim, x - 5, y + 1, "iron_ore", 2);
      sim.place("miner", x - 5, y + 1, E);
      const sm = sim.place("smelter", x - 4, y + 1, E)!;
      sim.setRecipe(sm.id, "iron_ingot");
      belt(sim, x - 3, y + 1, E, 3);
      return sim;
    };
    const a = build();
    a.step(secs(17.3));
    const data = JSON.parse(JSON.stringify(a.save()));
    const b = (() => { const s = Sim.load(data); s.world.terrain.fill(Terrain.Grass); return s; })();
    // Load regenerates the world from the seed, so restore the test ore too.
    const { x, y } = b.world.spire;
    b.world.ore.fill(null);
    ore(b, x - 5, y + 1, "iron_ore", 2);
    a.step(secs(30)); b.step(secs(30));
    expect(b.stats.delivered).toEqual(a.stats.delivered);
    expect(b.tick).toBe(a.tick);
  });
});

describe("performance", () => {
  it("steps a 4000-building factory fast enough for 16x speed", () => {
    const sim = flatSim("perf");
    const n = sim.world.size;
    // Rows of belt loops with miners feeding them; rows away from the spire.
    let placed = 0;
    for (let y = 1; y < n - 1 && placed < 4000; y++) {
      if (Math.abs(y - sim.world.spire.y) < 5) continue;
      for (let x = 1; x < n - 1 && placed < 4000; x++) {
        if (x % 12 === 1) { ore(sim, x, y, "iron_ore", 2); sim.place("miner", x, y, E); }
        else sim.place("belt", x, y, E);
        placed++;
      }
    }
    expect(sim.buildings.size).toBeGreaterThan(3500);
    sim.step(200); // warm up
    const t0 = performance.now();
    sim.step(320); // one real second at 16x
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(400);
  });
});

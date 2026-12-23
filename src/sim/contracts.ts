import { ItemId } from "./data";
import { hashSeed, mulberry32 } from "./world";

export interface Contract {
  title: string;
  needs: [ItemId, number][];
}

const TITLES = ["Foundations", "Machinery", "Precision", "Power", "Light the Spire"];

const POOLS: [ItemId, number][][] = [
  [["iron_plate", 60], ["iron_rod", 50], ["wire", 100], ["concrete", 30], ["screw", 200], ["glass", 30], ["copper_ingot", 60]],
  [["reinforced_plate", 25], ["rotor", 25], ["steel_beam", 50], ["cable", 100], ["copper_sheet", 60]],
  [["circuit", 40], ["stator", 30], ["frame", 15]],
  [["motor", 16], ["computer", 8]],
  [["spire_core", 20]],
];
const PICK = [3, 2, 2, 2, 1];

/** Contracts for a seed. Every seed has 5; the last always asks for Spire Cores. */
export function contractsFor(seed: string): Contract[] {
  const rand = mulberry32(hashSeed("contracts:" + seed));
  return POOLS.map((pool, i) => {
    const p = [...pool];
    for (let j = p.length - 1; j > 0; j--) {
      const k = Math.floor(rand() * (j + 1));
      [p[j], p[k]] = [p[k], p[j]];
    }
    const needs = p.slice(0, PICK[i]).map(([item, base]): [ItemId, number] => {
      const scale = 0.75 + rand() * 0.5;
      const step = base >= 50 ? 5 : 1;
      return [item, Math.max(step, Math.round((base * scale) / step) * step)];
    });
    return { title: TITLES[i], needs };
  });
}

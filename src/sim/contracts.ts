import { ItemId } from "./data";
import { hashSeed, mulberry32 } from "./world";

export interface Contract {
  title: string;
  needs: [ItemId, number][];
}

const TITLES = ["Foundations", "Machinery", "Precision", "Power", "Light the Spire"];

const POOLS: [ItemId, number][][] = [
  [["iron_plate", 60], ["iron_rod", 50], ["wire", 100], ["concrete", 30], ["screw", 200], ["glass", 30], ["copper_ingot", 60]],
  [["reinforced_plate", 15], ["rotor", 15], ["steel_beam", 30], ["cable", 60], ["copper_sheet", 40]],
  [["circuit", 20], ["stator", 15], ["frame", 8]],
  [["motor", 8], ["computer", 4]],
  [["spire_core", 8]],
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

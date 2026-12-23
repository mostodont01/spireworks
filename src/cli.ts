// Headless tools: `npm run sim -- map <seed>`, `contracts <seed>`, `recipes`, `check <n>`.
import { ITEMS, RAW_ITEMS, RECIPES, MINER_RATE } from "./sim/data";
import { contractsFor } from "./sim/contracts";
import { Terrain, generateWorld } from "./sim/world";

const [cmd = "help", arg = "spire"] = process.argv.slice(2);
const ORE_CH: Record<string, string> = { iron_ore: "i", copper_ore: "c", coal: "k", limestone: "l", quartz: "q" };

function map(seed: string) {
  const w = generateWorld(seed);
  const n = w.size;
  const lines: string[] = [];
  for (let y = 0; y < n; y++) {
    let s = "";
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const inSpire = x >= w.spire.x && x < w.spire.x + 3 && y >= w.spire.y && y < w.spire.y + 3;
      const o = w.ore[i];
      s += inSpire ? "S" : o ? (w.purity[i] === 2 ? ORE_CH[o].toUpperCase() : ORE_CH[o])
        : ["~", ".", ",", "^", "#"][w.terrain[i] as Terrain];
    }
    lines.push(s);
  }
  console.log(lines.join("\n"));
  console.log(`\nseed "${seed}" (${w.trait.name}): ${w.deposits.length} deposits; lowercase = impure/normal, UPPER = pure`);
}

function contracts(seed: string) {
  contractsFor(seed).forEach((c, i) =>
    console.log(`${i + 1}. ${c.title}: ${c.needs.map(([it, k]) => `${k} ${ITEMS[it].name}`).join(", ")}`));
}

function recipes() {
  for (const r of RECIPES) {
    const per = 60 / r.time;
    const ins = r.inputs.map(([it, k]) => `${k * per}/min ${ITEMS[it].name}`).join(" + ");
    console.log(`${r.machine.padEnd(12)} ${ins} -> ${r.output[1] * per}/min ${ITEMS[r.output[0]].name}`);
  }
  console.log(`miner: ${MINER_RATE.join(" / ")} per min (impure / normal / pure)`);
}

function check(count: number) {
  let bad = 0;
  for (let k = 0; k < count; k++) {
    const w = generateWorld("check-" + k);
    const n = w.size;
    for (const item of RAW_ITEMS) {
      const ok = w.deposits.some((d) => d.item === item && d.tiles.some((t) =>
        Math.hypot((t % n) - w.spire.x - 1, Math.floor(t / n) - w.spire.y - 1) <= 18));
      if (!ok) { bad++; console.log(`check-${k}: no ${item} near spire`); }
    }
  }
  console.log(`${count - bad}/${count} seeds valid`);
  if (bad) process.exitCode = 1;
}

if (cmd === "map") map(arg);
else if (cmd === "contracts") contracts(arg);
else if (cmd === "recipes") recipes();
else if (cmd === "check") check(Number(arg) || 1000);
else console.log("usage: npm run sim -- map <seed> | contracts <seed> | recipes | check <n>");

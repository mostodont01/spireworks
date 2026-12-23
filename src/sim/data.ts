// Static game data: items, recipes, buildings.

export type ItemId =
  | "iron_ore" | "copper_ore" | "coal" | "limestone" | "quartz"
  | "iron_ingot" | "copper_ingot" | "glass" | "steel"
  | "iron_plate" | "iron_rod" | "screw" | "wire" | "cable" | "concrete"
  | "steel_beam" | "copper_sheet"
  | "reinforced_plate" | "rotor" | "circuit" | "stator" | "frame"
  | "motor" | "computer" | "spire_core";

export interface ItemDef {
  id: ItemId;
  name: string;
  color: number;
  tier: number;
  shape: "chunk" | "bar" | "plate" | "rod" | "coil" | "part";
}

const I = (id: ItemId, name: string, color: number, tier: number, shape: ItemDef["shape"]): ItemDef =>
  ({ id, name, color, tier, shape });

export const ITEMS: Record<ItemId, ItemDef> = {
  iron_ore: I("iron_ore", "Iron Ore", 0x9a6b5a, 0, "chunk"),
  copper_ore: I("copper_ore", "Copper Ore", 0x3fa58a, 0, "chunk"),
  coal: I("coal", "Coal", 0x2b2b30, 0, "chunk"),
  limestone: I("limestone", "Limestone", 0xd8d2bd, 0, "chunk"),
  quartz: I("quartz", "Quartz", 0xe6b8f0, 0, "chunk"),
  iron_ingot: I("iron_ingot", "Iron Ingot", 0xb8bcc4, 1, "bar"),
  copper_ingot: I("copper_ingot", "Copper Ingot", 0xd9824a, 1, "bar"),
  glass: I("glass", "Glass", 0x9fe3ff, 1, "plate"),
  steel: I("steel", "Steel Ingot", 0x5d6773, 2, "bar"),
  iron_plate: I("iron_plate", "Iron Plate", 0xcfd3da, 1, "plate"),
  iron_rod: I("iron_rod", "Iron Rod", 0xa9aeb6, 1, "rod"),
  screw: I("screw", "Screws", 0x8d939c, 1, "part"),
  wire: I("wire", "Wire", 0xf09a5a, 1, "coil"),
  cable: I("cable", "Cable", 0x3a3f4a, 2, "coil"),
  concrete: I("concrete", "Concrete", 0xa8a39a, 1, "chunk"),
  steel_beam: I("steel_beam", "Steel Beam", 0x47515c, 2, "rod"),
  copper_sheet: I("copper_sheet", "Copper Sheet", 0xe07b3c, 2, "plate"),
  reinforced_plate: I("reinforced_plate", "Reinforced Plate", 0x7d8fa8, 2, "plate"),
  rotor: I("rotor", "Rotor", 0xc9a227, 2, "part"),
  circuit: I("circuit", "Circuit Board", 0x2e9e5b, 3, "plate"),
  stator: I("stator", "Stator", 0x8a5a3c, 3, "part"),
  frame: I("frame", "Modular Frame", 0x6c7fd1, 3, "part"),
  motor: I("motor", "Motor", 0xd95f3c, 4, "part"),
  computer: I("computer", "Computer", 0x3c6fd9, 4, "part"),
  spire_core: I("spire_core", "Spire Core", 0xffd84a, 5, "part"),
};

export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
export const RAW_ITEMS: ItemId[] = ["iron_ore", "copper_ore", "coal", "limestone", "quartz"];

export type MachineKind = "smelter" | "constructor" | "foundry" | "assembler" | "manufacturer";

export interface Recipe {
  id: string;
  machine: MachineKind;
  inputs: [ItemId, number][];
  output: [ItemId, number];
  time: number; // seconds
}

const R = (machine: MachineKind, inputs: [ItemId, number][], output: [ItemId, number], time: number): Recipe =>
  ({ id: output[0], machine, inputs, output, time });

export const RECIPES: Recipe[] = [
  R("smelter", [["iron_ore", 1]], ["iron_ingot", 1], 2),
  R("smelter", [["copper_ore", 1]], ["copper_ingot", 1], 2),
  R("smelter", [["quartz", 2]], ["glass", 1], 3),
  R("foundry", [["iron_ore", 2], ["coal", 1]], ["steel", 1], 4),
  R("constructor", [["iron_ingot", 3]], ["iron_plate", 2], 4),
  R("constructor", [["iron_ingot", 1]], ["iron_rod", 1], 2),
  R("constructor", [["iron_rod", 1]], ["screw", 4], 3),
  R("constructor", [["copper_ingot", 1]], ["wire", 2], 2),
  R("constructor", [["wire", 2]], ["cable", 1], 2),
  R("constructor", [["limestone", 3]], ["concrete", 1], 3),
  R("constructor", [["steel", 2]], ["steel_beam", 1], 4),
  R("constructor", [["copper_ingot", 2]], ["copper_sheet", 1], 3),
  R("assembler", [["iron_plate", 3], ["screw", 12]], ["reinforced_plate", 1], 8),
  R("assembler", [["iron_rod", 2], ["screw", 10]], ["rotor", 1], 8),
  R("assembler", [["copper_sheet", 2], ["glass", 1]], ["circuit", 1], 6),
  R("assembler", [["steel_beam", 2], ["wire", 4]], ["stator", 1], 8),
  R("assembler", [["reinforced_plate", 2], ["steel_beam", 2]], ["frame", 1], 10),
  R("assembler", [["rotor", 2], ["stator", 2]], ["motor", 1], 12),
  R("manufacturer", [["circuit", 4], ["cable", 3], ["frame", 1]], ["computer", 1], 16),
  R("manufacturer", [["motor", 2], ["computer", 1], ["concrete", 6]], ["spire_core", 1], 20),
];

export const RECIPE_BY_ID: Record<string, Recipe> = Object.fromEntries(RECIPES.map((r) => [r.id, r]));

export type BuildingKind =
  | "belt" | "miner" | "splitter" | "tunnel_in" | "tunnel_out" | "spire" | MachineKind;

export interface BuildingDef {
  kind: BuildingKind;
  name: string;
  key: string; // hotkey
  size: number; // footprint, square
  cost: [ItemId, number][];
  unlockedAt: number; // contract index that unlocks it (0 = start)
  help: string;
}

export const BUILDINGS: Record<BuildingKind, BuildingDef> = {
  belt: { kind: "belt", name: "Belt", key: "1", size: 1, cost: [], unlockedAt: 0,
    help: "Moves items one way, 2 tiles/s (120 items/min). Belts pointing into the side of another belt merge into it." },
  miner: { kind: "miner", name: "Miner", key: "2", size: 1, cost: [], unlockedAt: 0,
    help: "Place on an ore deposit. Outputs to the front. Rate depends on purity: 20 / 40 / 80 per min." },
  smelter: { kind: "smelter", name: "Smelter", key: "3", size: 1, cost: [], unlockedAt: 0,
    help: "1 input. Ore into ingots and glass. Takes input from back and sides, outputs to the front." },
  constructor: { kind: "constructor", name: "Constructor", key: "4", size: 1, cost: [], unlockedAt: 0,
    help: "1 input. Ingots into plates, rods, screws, wire..." },
  splitter: { kind: "splitter", name: "Splitter", key: "5", size: 1, cost: [], unlockedAt: 0,
    help: "Takes from the back, splits evenly to front, left and right (skips blocked or empty sides)." },
  tunnel_in: { kind: "tunnel_in", name: "Tunnel", key: "6", size: 1, cost: [], unlockedAt: 0,
    help: "Belt goes underground up to 5 tiles. Place the entrance, then an exit facing the same way. Lets belts cross." },
  tunnel_out: { kind: "tunnel_out", name: "Tunnel Exit", key: "", size: 1, cost: [], unlockedAt: 0, help: "" },
  foundry: { kind: "foundry", name: "Foundry", key: "7", size: 1, cost: [["iron_plate", 10], ["iron_rod", 10]], unlockedAt: 1,
    help: "2 inputs. Iron ore + coal into steel." },
  assembler: { kind: "assembler", name: "Assembler", key: "8", size: 1, cost: [["iron_plate", 8], ["screw", 40]], unlockedAt: 1,
    help: "2 inputs. Parts into components." },
  manufacturer: { kind: "manufacturer", name: "Manufacturer", key: "9", size: 1,
    cost: [["reinforced_plate", 4], ["steel_beam", 6], ["cable", 10]], unlockedAt: 3,
    help: "3 inputs. Builds computers and Spire Cores." },
  spire: { kind: "spire", name: "The Spire", key: "", size: 3, cost: [], unlockedAt: 99,
    help: "Accepts every item from every side. Contracts are paid from here, and so are building costs." },
};

export const PLACEABLE: BuildingKind[] = [
  "belt", "miner", "smelter", "constructor", "splitter", "tunnel_in", "foundry", "assembler", "manufacturer",
];

export const MACHINE_KINDS: MachineKind[] = ["smelter", "constructor", "foundry", "assembler", "manufacturer"];
export const isMachine = (k: BuildingKind): k is MachineKind => (MACHINE_KINDS as string[]).includes(k);

export const BELT_SPEED = 2; // tiles per second
export const TUNNEL_RANGE = 5;
export const MINER_RATE = [20, 40, 80]; // per minute, by purity 0..2
export const TICK = 0.05; // seconds per sim tick

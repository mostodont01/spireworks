// Game controller: owns the sim, the renderer, the camera, tools and input.
import * as THREE from "three";
import { BUILDINGS, BuildingKind, PLACEABLE, TICK, TUNNEL_RANGE, isMachine } from "../sim/data";
import { DX, DY, SaveData, Sim } from "../sim/sim";
import { CameraCtl } from "./camera";
import { Renderer } from "./render";
import { sfx } from "./sound";

export type Tool = { type: "select" } | { type: "build"; kind: BuildingKind } | { type: "demolish" };

const SAVE_KEY = "spireworks.save.v1";
const BEST_KEY = "spireworks.best.v1";
export const SPEEDS = [0, 1, 2, 4, 8, 16];

export interface Best { ticks: number; date: string; }

type UndoStep = { placed: { x: number; y: number }[]; removed: { kind: BuildingKind; x: number; y: number; dir: number; recipe: string | null }[] };

export class Game {
  sim: Sim;
  r: Renderer;
  cam: CameraCtl;
  tool: Tool = { type: "select" };
  dir = 0;
  speedIdx = 0;
  hover: { x: number; y: number } | null = null;
  selected: number | null = null;
  copiedRecipe: string | null = null;
  mousePos = { x: 0, y: 0 };
  private dragStart: { x: number; y: number } | null = null;
  private painted = new Set<string>();
  private paintStep: UndoStep | null = null;
  private mouse = { x: 0, y: 0, down: -1, sx: 0, sy: 0, moved: false };
  private acc = 0;
  private lastSave = 0;
  private undo: UndoStep[] = [];
  /** Hooks for the UI. */
  onToast: (msg: string, kind?: "good" | "info" | "bad") => void = () => {};
  onFinish: () => void = () => {};
  onChange: () => void = () => {};

  constructor(public canvas: HTMLCanvasElement) {
    this.r = new Renderer(canvas);
    this.cam = new CameraCtl(this.r.camera);
    this.sim = this.loadSave() ?? new Sim(Game.dailySeed());
    this.attach(this.sim);
    this.bindInput();
  }

  static dailySeed() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  get speed() { return SPEEDS[this.speedIdx]; }

  private attach(sim: Sim) {
    this.sim = sim;
    this.r.setSim(sim);
    this.cam.bounds = sim.world.size;
    const s = sim.world.spire;
    this.cam.focus(s.x + 1.5, s.y + 1.5);
    this.selected = null;
    this.undo = [];
    sim.onContract = (i) => {
      const c = sim.contracts[i];
      if (sim.done) {
        this.recordBest();
        sfx.finish();
        this.onToast("The Spire is lit!", "good");
        this.onFinish();
      } else {
        sfx.contract();
        const unlocked = PLACEABLE.filter((k) => BUILDINGS[k].unlockedAt === i + 1).map((k) => BUILDINGS[k].name);
        this.onToast(`Contract done: ${c.title}${unlocked.length ? ` · Unlocked ${unlocked.join(", ")}` : ""}`, "good");
      }
      this.onChange();
    };
    this.onChange();
  }

  newGame(seed: string) {
    this.attach(new Sim(seed.trim() || Game.dailySeed()));
    this.speedIdx = 0;
    this.save();
  }

  restart() { this.newGame(this.sim.seed); }

  // ---------- saving & scores ----------
  save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.sim.save())); } catch { /* storage full or blocked */ }
  }
  private loadSave(): Sim | null {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      return Sim.load(JSON.parse(raw) as SaveData);
    } catch { return null; }
  }
  bests(): Record<string, Best> {
    try { return JSON.parse(localStorage.getItem(BEST_KEY) ?? "{}"); } catch { return {}; }
  }
  private recordBest() {
    const all = this.bests();
    const t = this.sim.finishedAt!;
    const prev = all[this.sim.seed];
    if (!prev || t < prev.ticks) {
      all[this.sim.seed] = { ticks: t, date: new Date().toISOString().slice(0, 10) };
      localStorage.setItem(BEST_KEY, JSON.stringify(all));
    }
  }

  // ---------- tools ----------
  setTool(t: Tool) {
    this.tool = t;
    this.dragStart = null;
    if (t.type !== "select") this.selected = null;
    this.onChange();
  }
  pickBuilding(kind: BuildingKind) {
    if (!this.sim.unlocked(kind)) { this.onToast(`${BUILDINGS[kind].name} is locked: finish more contracts`, "bad"); return; }
    if (this.tool.type === "build" && this.tool.kind === kind) { this.setTool({ type: "select" }); return; }
    this.copiedRecipe = null;
    this.setTool({ type: "build", kind });
  }
  rotate(by: number) {
    this.dir = (this.dir + by + 4) & 3;
    this.onChange();
  }
  private modalHeld = false;
  /** Time stops while a menu is open, so reading never costs score. */
  modalPause(on: boolean) { this.modalHeld = on; }
  setSpeed(i: number) { this.speedIdx = Math.max(0, Math.min(SPEEDS.length - 1, i)); this.onChange(); }
  togglePause() { this.setSpeed(this.speedIdx === 0 ? (this.lastSpeed || 1) : 0); }
  private lastSpeed = 1;

  /** Tiles a belt drag from a to b would cover: along the longer axis first, then the other. */
  beltPath(a: { x: number; y: number }, b: { x: number; y: number }) {
    const out: { x: number; y: number; dir: number }[] = [];
    const dx = b.x - a.x, dy = b.y - a.y;
    if (!dx && !dy) return [{ x: a.x, y: a.y, dir: this.dir }];
    const hFirst = Math.abs(dx) >= Math.abs(dy);
    const hd = dx > 0 ? 0 : 2, vd = dy > 0 ? 1 : 3;
    let x = a.x, y = a.y;
    const first = hFirst ? hd : vd, second = hFirst ? vd : hd;
    const n1 = hFirst ? Math.abs(dx) : Math.abs(dy), n2 = hFirst ? Math.abs(dy) : Math.abs(dx);
    for (let k = 0; k < n1; k++) { out.push({ x, y, dir: first }); x += DX[first]; y += DY[first]; }
    for (let k = 0; k < n2; k++) { out.push({ x, y, dir: second }); x += DX[second]; y += DY[second]; }
    out.push({ x, y, dir: n2 ? second : first });
    return out;
  }

  private placeOne(kind: BuildingKind, x: number, y: number, dir: number, step: UndoStep): boolean {
    const before = this.sim.at(x, y);
    if (before && before.kind === kind && before.dir === dir) return false;
    const reason = this.sim.canPlace(kind, x, y, dir);
    if (reason) return false;
    const prev = before ? { kind: before.kind, x, y, dir: before.dir, recipe: before.recipe } : null;
    const b = this.sim.place(kind, x, y, dir);
    if (!b) return false;
    if (prev) step.removed.push(prev);
    step.placed.push({ x, y });
    if (isMachine(kind) && this.copiedRecipe) this.sim.setRecipe(b.id, this.copiedRecipe);
    else if (isMachine(kind) && !localStorage.getItem("spireworks.hintRecipe")) {
      localStorage.setItem("spireworks.hintRecipe", "1");
      this.onToast("Right-click to stop building, then click the machine to pick its recipe. Tip: C copies a machine with its recipe.", "info");
    }
    return true;
  }

  private commitStep(step: UndoStep) {
    if (step.placed.length) sfx.place(); else if (step.removed.length) sfx.remove();
    if (step.placed.length || step.removed.length) { this.undo.push(step); if (this.undo.length > 100) this.undo.shift(); }
  }

  undoLast() {
    const step = this.undo.pop();
    if (!step) { this.onToast("Nothing to undo", "info"); return; }
    for (const p of step.placed) this.sim.remove(p.x, p.y);
    for (const r of step.removed) {
      const b = this.sim.place(r.kind, r.x, r.y, r.dir);
      if (b && r.recipe && isMachine(r.kind)) this.sim.setRecipe(b.id, r.recipe);
    }
    this.onChange();
  }

  private demolishRect(a: { x: number; y: number }, b: { x: number; y: number }) {
    const step: UndoStep = { placed: [], removed: [] };
    for (let y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y++)
      for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) {
        const bd = this.sim.at(x, y);
        if (!bd || bd.kind === "spire") continue;
        const rec = { kind: bd.kind, x: bd.x, y: bd.y, dir: bd.dir, recipe: bd.recipe };
        if (this.sim.remove(x, y)) step.removed.push(rec);
      }
    this.commitStep(step);
    this.onChange();
  }

  /** Ghost preview for the current tool and hover. */
  private updateGhost() {
    const r = this.r;
    r.setRangeMarks([]);
    r.setSelection(null);
    const h = this.hover;
    if (this.tool.type === "select") {
      r.setGhost(null, []);
      const sel = this.selected !== null ? this.sim.buildings.get(this.selected) : undefined;
      if (sel) { const s = BUILDINGS[sel.kind].size; r.setSelection({ x: sel.x, y: sel.y, w: s, h: s, color: 0xffffff }); }
      else if (h) { const b = this.sim.at(h.x, h.y); if (b) { const s = BUILDINGS[b.kind].size; r.setSelection({ x: b.x, y: b.y, w: s, h: s, color: 0x9fd3ff }); } }
      return;
    }
    if (!h) { r.setGhost(null, []); return; }
    if (this.tool.type === "demolish") {
      r.setGhost(null, []);
      const a = this.dragStart ?? h;
      r.setSelection({ x: Math.min(a.x, h.x), y: Math.min(a.y, h.y), w: Math.abs(a.x - h.x) + 1, h: Math.abs(a.y - h.y) + 1, color: 0xff5b4a });
      return;
    }
    const kind = this.tool.kind;
    const tiles = kind === "belt" && this.dragStart ? this.beltPath(this.dragStart, h) : [{ x: h.x, y: h.y, dir: this.dir }];
    r.setGhost(kind, tiles.map((t) => {
      const ex = this.sim.at(t.x, t.y);
      const ok = !this.sim.canPlace(kind, t.x, t.y, t.dir) || (!!ex && ex.kind === kind && ex.dir === t.dir);
      return { ...t, ok };
    }));
    if (kind === "tunnel_in" || kind === "tunnel_out") {
      const marks = [];
      const back = kind === "tunnel_out" ? -1 : 1;
      for (let k = 1; k <= TUNNEL_RANGE + 1; k++) marks.push({ x: h.x + DX[this.dir] * k * back, y: h.y + DY[this.dir] * k * back });
      r.setRangeMarks(marks);
    }
  }

  /** Why the hovered build would fail, for the tooltip. */
  buildProblem(): string | null {
    if (this.tool.type !== "build" || !this.hover) return null;
    const ex = this.sim.at(this.hover.x, this.hover.y);
    if (ex && ex.kind === this.tool.kind && ex.dir === this.dir) return null;
    return this.sim.canPlace(this.tool.kind, this.hover.x, this.hover.y, this.dir);
  }

  // ---------- input ----------
  private ndc(e: { clientX: number; clientY: number }) {
    const rect = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  }

  private bindInput() {
    const c = this.canvas;
    c.addEventListener("contextmenu", (e) => e.preventDefault());
    c.addEventListener("pointerdown", (e) => {
      c.setPointerCapture(e.pointerId);
      this.mouse = { x: e.clientX, y: e.clientY, down: e.button, sx: e.clientX, sy: e.clientY, moved: false };
      const t = this.r.pick(this.ndc(e));
      if (e.button !== 0 || !t) return;
      if (this.tool.type === "build") {
        if (this.tool.kind === "belt") this.dragStart = t;
        else { this.painted.clear(); this.paintStep = { placed: [], removed: [] }; this.paintAt(t); }
      } else if (this.tool.type === "demolish") this.dragStart = t;
    });
    c.addEventListener("pointermove", (e) => {
      const dx = e.clientX - this.mouse.x, dy = e.clientY - this.mouse.y;
      this.mouse.x = e.clientX; this.mouse.y = e.clientY;
      this.mousePos = { x: e.clientX, y: e.clientY };
      if (Math.hypot(e.clientX - this.mouse.sx, e.clientY - this.mouse.sy) > 5) this.mouse.moved = true;
      this.hover = this.r.pick(this.ndc(e));
      const b = this.mouse.down;
      if (b === 2 && this.mouse.moved) this.cam.rotate(-dx * 0.006, dy * 0.005);
      else if (b === 1 || (b === 0 && this.tool.type === "select" && this.mouse.moved)) this.cam.panPixels(dx, dy, c.clientHeight);
      else if (b === 0 && this.tool.type === "build" && this.tool.kind !== "belt" && this.hover) this.paintAt(this.hover);
    });
    c.addEventListener("pointerup", (e) => {
      const t = this.r.pick(this.ndc(e)) ?? this.hover;
      const btn = this.mouse.down;
      this.mouse.down = -1;
      if (btn === 2 && !this.mouse.moved && this.tool.type !== "select") { this.setTool({ type: "select" }); return; }
      if (btn !== 0) return;
      if (this.tool.type === "select" && !this.mouse.moved) {
        const bd = t ? this.sim.at(t.x, t.y) : undefined;
        this.selected = bd ? bd.id : null;
        this.onChange();
      } else if (this.tool.type === "build" && this.tool.kind === "belt" && this.dragStart && t) {
        const path = this.beltPath(this.dragStart, t);
        if (path.length > 1) this.dir = path[path.length - 1].dir;
        const step: UndoStep = { placed: [], removed: [] };
        let fails = 0;
        for (const p of path) if (!this.placeOne("belt", p.x, p.y, p.dir, step)) fails++;
        this.commitStep(step);
        if (!step.placed.length && fails) this.onToast(this.sim.canPlace("belt", t.x, t.y, this.dir) ?? "Can't build there", "bad");
        this.dragStart = null;
        this.onChange();
      } else if (this.tool.type === "build" && this.paintStep) {
        this.commitStep(this.paintStep);
        this.paintStep = null;
      } else if (this.tool.type === "demolish" && this.dragStart && t) {
        this.demolishRect(this.dragStart, t);
        this.dragStart = null;
      }
    });
    c.addEventListener("pointerleave", () => { this.hover = null; });
    c.addEventListener("wheel", (e) => { e.preventDefault(); this.cam.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });

    window.addEventListener("keydown", (e) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "SELECT") return;
      if (document.body.classList.contains("modal-open") && e.key !== "Escape") return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); this.undoLast(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const byKey = PLACEABLE.find((p) => BUILDINGS[p].key === e.key);
      if (byKey) { this.pickBuilding(byKey); return; }
      if (k === "r" && this.tool.type === "select" && this.selected !== null) { this.sim.rotate(this.selected, e.shiftKey ? -1 : 1); this.onChange(); }
      else if (k === "r") this.rotate(e.shiftKey ? -1 : 1);
      else if (k === "x" || e.key === "Delete") this.setTool(this.tool.type === "demolish" ? { type: "select" } : { type: "demolish" });
      else if (e.key === "Escape") { if (this.tool.type !== "select") this.setTool({ type: "select" }); else { this.selected = null; this.onChange(); } }
      else if (e.key === " ") { e.preventDefault(); this.togglePause(); }
      else if (e.key === "]" || e.key === "+" || e.key === "=") this.setSpeed(this.speedIdx + 1);
      else if (e.key === "[" || e.key === "-") this.setSpeed(Math.max(1, this.speedIdx - 1));
      else if (k === "c") this.copyHovered();
      else return;
      e.preventDefault();
    });
  }

  private paintAt(t: { x: number; y: number }) {
    if (this.tool.type !== "build") return;
    const key = `${t.x},${t.y}`;
    if (this.painted.has(key)) return;
    this.painted.add(key);
    let kind = this.tool.kind;
    const step = this.paintStep ?? { placed: [], removed: [] };
    const ok = this.placeOne(kind, t.x, t.y, this.dir, step);
    if (!ok) {
      if (this.painted.size === 1) {
        const why = this.buildProblem();
        if (why && why !== "Occupied") this.onToast(why, "bad");
      }
      return;
    }
    // Tunnels: entrance then exit, then back to entrance.
    if (kind === "tunnel_in") { this.setTool({ type: "build", kind: "tunnel_out" }); this.onToast("Now place the tunnel exit (up to 5 tiles ahead)", "info"); }
    else if (kind === "tunnel_out") this.setTool({ type: "build", kind: "tunnel_in" });
    this.onChange();
  }

  private copyHovered() {
    const b = this.hover ? this.sim.at(this.hover.x, this.hover.y) : undefined;
    if (!b || b.kind === "spire" || b.kind === "tunnel_out") return;
    this.setTool({ type: "build", kind: b.kind });
    this.dir = b.dir;
    this.copiedRecipe = isMachine(b.kind) ? b.recipe : null;
    this.onToast(`Copied ${BUILDINGS[b.kind].name}${this.copiedRecipe ? " with its recipe" : ""}`, "info");
  }

  // ---------- frame ----------
  frame(dt: number, t: number) {
    dt = Math.min(dt, 0.1);
    if (this.speed > 0) this.lastSpeed = this.speedIdx;
    const speed = this.modalHeld ? 0 : this.speed;
    this.acc += dt * speed;
    let steps = 0;
    while (this.acc >= TICK && steps < 600) { this.sim.step(); this.acc -= TICK; steps++; }
    if (steps >= 600) this.acc = 0;
    this.cam.update(dt);
    this.updateGhost();
    this.r.update(dt, t, this.acc / TICK, speed);
    this.r.render();
    if (t - this.lastSave > 10) { this.lastSave = t; this.save(); }
  }
}

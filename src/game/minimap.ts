import { ITEMS } from "../sim/data";
import { Terrain } from "../sim/world";
import { Game } from "./game";

const T_COL: Record<Terrain, string> = {
  [Terrain.Water]: "#2f7fae", [Terrain.Sand]: "#e3d39b", [Terrain.Grass]: "#7fb069", [Terrain.Rock]: "#9b9486", [Terrain.Cliff]: "#5f5a53",
};
const hex = (c: number) => "#" + c.toString(16).padStart(6, "0");

/** Top-down map: terrain, ore, buildings and the camera. Click or drag to move the camera. */
export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private base: HTMLCanvasElement | null = null;
  private seed = "";
  private drag = false;

  constructor(private g: Game, private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
    const go = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const n = g.sim.world.size;
      g.cam.focus(((e.clientX - r.left) / r.width) * n, ((e.clientY - r.top) / r.height) * n);
    };
    canvas.addEventListener("pointerdown", (e) => { this.drag = true; canvas.setPointerCapture(e.pointerId); go(e); });
    canvas.addEventListener("pointermove", (e) => { if (this.drag) go(e); });
    canvas.addEventListener("pointerup", () => { this.drag = false; });
  }

  private drawBase() {
    const w = this.g.sim.world, n = w.size;
    const c = document.createElement("canvas");
    c.width = c.height = n;
    const x = c.getContext("2d")!;
    for (let i = 0; i < n * n; i++) {
      const o = w.ore[i];
      x.fillStyle = o ? hex(ITEMS[o].color) : T_COL[w.terrain[i] as Terrain];
      x.fillRect(i % n, Math.floor(i / n), 1, 1);
    }
    this.base = c;
  }

  draw() {
    const g = this.g, sim = g.sim, n = sim.world.size;
    if (sim.seed !== this.seed || !this.base) { this.seed = sim.seed; this.drawBase(); }
    const ctx = this.ctx, S = this.canvas.width / n;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.base!, 0, 0, this.canvas.width, this.canvas.height);
    for (const b of sim.buildings.values()) {
      ctx.fillStyle = b.kind === "spire" ? "#ffd84a" : b.kind === "belt" ? "#2b2f36" : "#f2f4f7";
      const size = b.kind === "spire" ? 3 : 1;
      ctx.fillRect(b.x * S, b.y * S, size * S, size * S);
    }
    // Camera: a marker and a view direction line.
    const t = g.cam.target;
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5;
    const r = Math.max(6, g.cam.dist * 0.5) * S;
    ctx.strokeRect(t.x * S - r, t.z * S - r * 0.7, r * 2, r * 1.4);
    ctx.beginPath();
    ctx.moveTo(t.x * S, t.z * S);
    ctx.lineTo(t.x * S - Math.sin(g.cam.yaw) * r, t.z * S - Math.cos(g.cam.yaw) * r);
    ctx.stroke();
  }
}

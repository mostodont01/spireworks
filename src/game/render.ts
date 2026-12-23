import * as THREE from "three";
import { BUILDINGS, BuildingKind, ITEMS, ItemId, RECIPE_BY_ID, isMachine } from "../sim/data";
import { Building, DX, DY, STEPS, Sim, Status, isConveyor } from "../sim/sim";
import { Terrain, mulberry32, hashSeed } from "../sim/world";
import { ModelParts, beltTexture, buildModel, mat, splitModel } from "./models";

const TERRAIN_COLORS: Record<Terrain, number> = {
  [Terrain.Water]: 0xc9b98a, [Terrain.Sand]: 0xe3d39b, [Terrain.Grass]: 0x7fb069,
  [Terrain.Rock]: 0x9b9486, [Terrain.Cliff]: 0x6f6a62,
};
const ORE_ROCK: Record<string, number> = {
  iron_ore: 0x9a5b4a, copper_ore: 0x2fb58f, coal: 0x24242a, limestone: 0xeae4cc, quartz: 0xe7a8ff,
};
const STATUS_COLOR: Record<Status, number> = {
  working: 0x3ddc6a, starved: 0xffc23d, blocked: 0xff5b4a, "no-recipe": 0x6a6a6a, idle: 0x6a6a6a, "no-ore": 0xff5b4a,
};

interface View { obj: THREE.Group; parts: ModelParts; b: Building; }

export class Renderer {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  sim!: Sim;
  terrain!: THREE.InstancedMesh;
  private oreRocks!: THREE.InstancedMesh;
  private trees: THREE.InstancedMesh[] = [];
  private treeTiles: number[] = [];
  private sea!: THREE.Mesh;
  private seaBase!: Float32Array;
  private belts: THREE.InstancedMesh;
  private beltTex: THREE.Texture;
  private items: THREE.InstancedMesh;
  private views = new Map<number, View>();
  private statics = new Map<BuildingKind, THREE.InstancedMesh>();
  private staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.75, metalness: 0.12 });
  private worldGroup = new THREE.Group();
  private builtVersion = -1;
  private sun: THREE.DirectionalLight;
  ghost = new THREE.Group();
  private ghostCache = new Map<string, THREE.Group>();
  private ghostMatOk = new THREE.MeshBasicMaterial({ color: 0x5dff8a, transparent: true, opacity: 0.45, depthWrite: false });
  private ghostMatBad = new THREE.MeshBasicMaterial({ color: 0xff4a4a, transparent: true, opacity: 0.45, depthWrite: false });
  private selBox: THREE.LineSegments;
  private rangeMarks: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private color = new THREE.Color();
  private spireLight: THREE.PointLight;
  private beam: THREE.Mesh;

  low = false;
  private frameNo = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    const pref = localStorage.getItem("spireworks.gfx");
    this.low = pref ? pref === "low" : Renderer.isSoftware(this.renderer);
    this.renderer.setPixelRatio(this.low ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.low;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
    this.scene.background = new THREE.Color(0x9fd3e6);
    this.scene.fog = new THREE.Fog(0x9fd3e6, 70, 160);
    this.scene.add(new THREE.HemisphereLight(0xdff3ff, 0x5b6b4a, 1.6));
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 150;
    this.sun.shadow.bias = -0.0008;
    this.scene.add(this.sun, this.sun.target);
    this.scene.add(this.worldGroup, this.ghost);

    this.beltTex = beltTexture();
    const beltGeo = new THREE.BoxGeometry(1, 0.07, 0.86);
    this.belts = new THREE.InstancedMesh(beltGeo, new THREE.MeshStandardMaterial({ map: this.beltTex, roughness: 0.9 }), 8192);
    this.belts.count = 0;
    this.belts.receiveShadow = true;
    this.belts.frustumCulled = false;
    this.scene.add(this.belts);

    this.items = new THREE.InstancedMesh(new THREE.BoxGeometry(0.26, 0.2, 0.26),
      new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.6 }), 8192);
    this.items.count = 0;
    this.items.castShadow = true;
    this.items.frustumCulled = false;
    this.scene.add(this.items);

    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.selBox = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xffffff }));
    this.selBox.visible = false;
    this.scene.add(this.selBox);

    this.rangeMarks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.04, 0.3),
      new THREE.MeshBasicMaterial({ color: 0xffd84a, transparent: true, opacity: 0.6 }), 8);
    this.rangeMarks.count = 0;
    this.scene.add(this.rangeMarks);

    this.spireLight = new THREE.PointLight(0xffc040, 0, 30, 1.5);
    this.scene.add(this.spireLight);
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 60, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
    this.beam.visible = false;
    this.scene.add(this.beam);
  }

  /** Software renderers (no GPU) get the low graphics preset by default. */
  static isSoftware(r: THREE.WebGLRenderer): boolean {
    const gl = r.getContext();
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    return /swiftshader|llvmpipe|software|softpipe/i.test(name);
  }

  setLow(low: boolean) {
    localStorage.setItem("spireworks.gfx", low ? "low" : "high");
    location.reload();
  }

  /** World position of a tile's centre, on top of the ground. */
  tilePos(x: number, y: number): THREE.Vector3 {
    return new THREE.Vector3(x + 0.5, this.groundAt(x, y), y + 0.5);
  }
  groundAt(x: number, y: number): number {
    const n = this.sim.world.size;
    if (x < 0 || y < 0 || x >= n || y >= n) return 0;
    return Math.max(0, this.sim.world.height[y * n + x]);
  }

  setSim(sim: Sim) {
    this.sim = sim;
    for (const v of this.views.values()) this.worldGroup.remove(v.obj);
    this.views.clear();
    this.builtVersion = -1;
    this.buildTerrain();
  }

  private buildTerrain() {
    for (const o of [this.terrain, this.oreRocks, this.sea, ...this.trees]) if (o) { this.scene.remove(o); }
    this.treeOrig = null;
    const w = this.sim.world, n = w.size;
    const rand = mulberry32(hashSeed("look:" + w.seed));
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.terrain = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 }), n * n);
    this.terrain.receiveShadow = true;
    this.terrain.castShadow = true;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const h = w.height[i];
      this.dummy.position.set(x + 0.5, (h - 2) / 2, y + 0.5);
      this.dummy.scale.set(1, h + 2, 1);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.terrain.setMatrixAt(i, this.dummy.matrix);
      const t = w.terrain[i] as Terrain;
      this.color.setHex(TERRAIN_COLORS[t]);
      const j = (rand() - 0.5) * 0.06;
      this.color.offsetHSL(0, 0, j);
      if (w.ore[i]) this.color.lerp(new THREE.Color(ORE_ROCK[w.ore[i]!]), 0.25);
      this.terrain.setColorAt(i, this.color);
    }
    this.scene.add(this.terrain);

    // Ore rocks: a few chunky rocks on each ore tile; more and bigger when purer.
    const oreTiles = w.ore.map((o, i) => (o ? i : -1)).filter((i) => i >= 0);
    this.oreRocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0),
      new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.7, metalness: 0.15 }), oreTiles.length * 4);
    let k = 0;
    for (const i of oreTiles) {
      const x = i % n, y = Math.floor(i / n), pur = w.purity[i];
      for (let r = 0; r < 2 + pur; r++) {
        const s = 0.18 + rand() * 0.14 + pur * 0.05;
        this.dummy.position.set(x + 0.2 + rand() * 0.6, w.height[i] + s * 0.3, y + 0.2 + rand() * 0.6);
        this.dummy.scale.set(s, s * (0.7 + rand() * 0.6), s);
        this.dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
        this.dummy.updateMatrix();
        this.oreRocks.setMatrixAt(k, this.dummy.matrix);
        this.color.setHex(ORE_ROCK[w.ore[i]!]);
        if (pur === 2) this.color.offsetHSL(0, 0.1, 0.08);
        this.oreRocks.setColorAt(k, this.color);
        k++;
      }
    }
    this.oreRocks.count = k;
    this.oreRocks.castShadow = true;
    this.scene.add(this.oreRocks);

    // Trees on some grass / rock tiles.
    this.treeTiles = [];
    for (let i = 0; i < n * n; i++) {
      const t = w.terrain[i];
      if (w.ore[i]) continue;
      const sx = i % n, sy = Math.floor(i / n);
      if (sx >= w.spire.x - 2 && sx <= w.spire.x + 4 && sy >= w.spire.y - 2 && sy <= w.spire.y + 4) continue;
      if ((t === Terrain.Grass && rand() < 0.09) || (t === Terrain.Rock && rand() < 0.05)) this.treeTiles.push(i);
    }
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.09, 0.4, 5), mat(0x6b4a2f), this.treeTiles.length);
    const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(0.32, 0.8, 6),
      new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9 }), this.treeTiles.length);
    this.treeTiles.forEach((i, j) => {
      const x = i % n, y = Math.floor(i / n), h = w.height[i];
      const ox = 0.25 + rand() * 0.5, oz = 0.25 + rand() * 0.5, s = 0.7 + rand() * 0.6;
      this.dummy.rotation.set(0, rand() * 6, 0);
      this.dummy.scale.set(s, s, s);
      this.dummy.position.set(x + ox, h + 0.2 * s, y + oz); this.dummy.updateMatrix();
      trunk.setMatrixAt(j, this.dummy.matrix);
      this.dummy.position.set(x + ox, h + 0.75 * s, y + oz); this.dummy.updateMatrix();
      crown.setMatrixAt(j, this.dummy.matrix);
      this.color.setHex(w.terrain[i] === Terrain.Rock ? 0x3f6b4a : 0x4f8a3c).offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.1);
      crown.setColorAt(j, this.color);
    });
    trunk.castShadow = crown.castShadow = true;
    this.trees = [trunk, crown];
    this.scene.add(trunk, crown);

    // Low-poly sea, gently waving.
    const sg = new THREE.PlaneGeometry(n * 3, n * 3, 90, 90);
    sg.rotateX(-Math.PI / 2);
    sg.translate(n / 2, -0.06, n / 2);
    this.seaBase = Float32Array.from(sg.attributes.position.array as Float32Array);
    this.sea = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({
      color: 0x2f8fbf, transparent: true, opacity: 0.82, flatShading: true, roughness: 0.3, metalness: 0.1,
    }));
    this.sea.receiveShadow = true;
    this.scene.add(this.sea);

    this.sun.position.set(n / 2 + 30, 60, n / 2 + 15);
    this.sun.target.position.set(n / 2, 0, n / 2);
    const s = w.spire;
    this.spireLight.position.set(s.x + 1.5, 6, s.y + 1.5);
    this.beam.position.set(s.x + 1.5, 35, s.y + 1.5);
  }

  private syncBuildings() {
    const sim = this.sim;
    const seen = new Set<number>();
    for (const b of sim.buildings.values()) {
      if (b.kind === "belt") continue;
      seen.add(b.id);
      let v = this.views.get(b.id);
      if (!v || v.b !== b) {
        if (v) this.worldGroup.remove(v.obj);
        const { group, parts } = splitModel(b.kind);
        v = { obj: group, parts, b };
        this.views.set(b.id, v);
        this.worldGroup.add(group);
      }
      const size = BUILDINGS[b.kind].size;
      const p = this.tilePos(b.x + (size - 1) / 2, b.y + (size - 1) / 2);
      if (size > 1) p.y = this.groundAt(b.x + 1, b.y + 1);
      v.obj.position.copy(p);
      v.obj.rotation.y = -b.dir * Math.PI / 2;
      if (v.parts.icon) {
        const out = b.recipe ? (b.kind === "miner" ? (b.recipe as ItemId) : RECIPE_BY_ID[b.recipe]?.output[0]) : null;
        v.parts.icon.visible = !!out;
        if (out) (v.parts.icon.material as THREE.MeshStandardMaterial).color.setHex(ITEMS[out].color);
      }
    }
    for (const [id, v] of this.views) if (!seen.has(id)) { this.worldGroup.remove(v.obj); this.views.delete(id); }

    // Static parts of every building, one instanced mesh per kind.
    const byKind = new Map<BuildingKind, View[]>();
    for (const v of this.views.values()) { const l = byKind.get(v.b.kind) ?? []; l.push(v); byKind.set(v.b.kind, l); }
    for (const [kind, mesh] of this.statics) if (!byKind.has(kind)) mesh.count = 0;
    for (const [kind, list] of byKind) {
      let mesh = this.statics.get(kind);
      if (!mesh || mesh.instanceMatrix.count < list.length) {
        const geo = splitModel(kind).staticGeo;
        if (!geo) continue;
        if (mesh) this.scene.remove(mesh);
        mesh = new THREE.InstancedMesh(geo, this.staticMat, Math.max(64, list.length * 2));
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        this.statics.set(kind, mesh);
        this.scene.add(mesh);
      }
      list.forEach((v, i) => { v.obj.updateMatrix(); mesh!.setMatrixAt(i, v.obj.matrix); });
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
    }

    // Belts as one instanced mesh.
    let k = 0;
    for (const b of sim.buildings.values()) {
      if (b.kind !== "belt") continue;
      const p = this.tilePos(b.x, b.y);
      this.dummy.position.set(p.x, p.y + 0.035, p.z);
      this.dummy.rotation.set(0, -b.dir * Math.PI / 2, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.belts.setMatrixAt(k++, this.dummy.matrix);
    }
    this.belts.count = k;
    this.belts.instanceMatrix.needsUpdate = true;

    // Hide trees under buildings.
    const n = sim.world.size;
    const [trunk, crown] = this.trees;
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    this.treeTiles.forEach((i, j) => {
      const occupied = sim.grid[i] >= 0;
      const m = new THREE.Matrix4();
      if (occupied) { trunk.setMatrixAt(j, hidden); crown.setMatrixAt(j, hidden); return; }
      // restore: recompute from deterministic layout is costly; store originals once
      if (!this.treeOrig) return;
      m.fromArray(this.treeOrig[0], j * 16); trunk.setMatrixAt(j, m);
      m.fromArray(this.treeOrig[1], j * 16); crown.setMatrixAt(j, m);
    });
    void n;
    trunk.instanceMatrix.needsUpdate = crown.instanceMatrix.needsUpdate = true;
    this.builtVersion = sim.version;
  }
  private treeOrig: [Float32Array, Float32Array] | null = null;

  /** Per-frame update. alpha = fraction of the way to the next sim tick (for smooth items). */
  update(dt: number, t: number, alpha: number, speed: number) {
    const sim = this.sim;
    const running = speed > 0;
    if (!this.treeOrig && this.trees.length) {
      this.treeOrig = [Float32Array.from(this.trees[0].instanceMatrix.array), Float32Array.from(this.trees[1].instanceMatrix.array)];
    }
    if (sim.version !== this.builtVersion) this.syncBuildings();
    this.beltTex.offset.x -= dt * 2 * speed;

    // Items on conveyors.
    let k = 0;
    for (const b of sim.buildings.values()) {
      if (!isConveyor(b.kind) || !b.item) continue;
      if (b.kind === "tunnel_in" && b.p >= STEPS) continue;
      const moving = running && b.p < STEPS;
      const f = Math.min(1, (b.p + (moving ? alpha : 0)) / STEPS);
      const base = this.tilePos(b.x, b.y);
      const along = f - 0.5;
      const px = base.x + DX[b.dir] * along, pz = base.z + DY[b.dir] * along;
      const def = ITEMS[b.item];
      this.dummy.position.set(px, base.y + 0.17, pz);
      this.dummy.rotation.set(0, -b.dir * Math.PI / 2, 0);
      const sh = def.shape;
      if (sh === "plate") this.dummy.scale.set(1.2, 0.45, 1.2);
      else if (sh === "rod") this.dummy.scale.set(1.6, 0.5, 0.5);
      else if (sh === "bar") this.dummy.scale.set(1.25, 0.65, 0.8);
      else if (sh === "coil") this.dummy.scale.set(0.9, 0.9, 0.9);
      else if (sh === "chunk") this.dummy.scale.set(0.95, 0.95, 0.95);
      else this.dummy.scale.set(1.05, 1.05, 1.05);
      this.dummy.updateMatrix();
      this.items.setMatrixAt(k, this.dummy.matrix);
      this.color.setHex(def.color);
      this.items.setColorAt(k, this.color);
      k++;
      if (k >= 8192) break;
    }
    this.items.count = k;
    this.items.instanceMatrix.needsUpdate = true;
    if (this.items.instanceColor) this.items.instanceColor.needsUpdate = true;

    // Machine animation + status lamps.
    for (const v of this.views.values()) {
      const b = v.b;
      const working = running && b.status === "working";
      if (b.kind === "spire") continue;
      if (v.parts.spin && working) v.parts.spin.rotation.y += dt * (b.kind === "miner" ? 8 : 2.5);
      if (v.parts.bob) v.parts.bob.position.y = 0.62 + (working ? Math.abs(Math.sin(t * 5)) * 0.14 : 0);
      if (v.parts.glow) {
        const m = v.parts.glow.material as THREE.MeshStandardMaterial;
        m.emissive.setHex(b.status === "working" ? 0xff7a20 : 0x000000);
        m.emissiveIntensity = 1.5 + Math.sin(t * 7 + b.id) * 0.3;
      }
      if (v.parts.lamp) {
        const m = v.parts.lamp.material as THREE.MeshStandardMaterial;
        const c = isMachine(b.kind) || b.kind === "miner" ? STATUS_COLOR[b.status] : 0x6a6a6a;
        m.color.setHex(c); m.emissive.setHex(c); m.emissiveIntensity = 0.6;
      }
      if (v.parts.icon && v.parts.icon.visible) v.parts.icon.rotation.y = t * 1.2;
    }

    // The Spire glows brighter with each contract.
    const sv = [...this.views.values()].find((v) => v.b.kind === "spire");
    if (sv) {
      const frac = sim.contract / sim.contracts.length;
      const g = sv.parts.glow!;
      const m = g.material as THREE.MeshStandardMaterial;
      m.emissiveIntensity = 0.2 + frac * 2.5 + Math.sin(t * 2) * 0.1 * (frac + 0.2);
      g.rotation.y = t * 0.4;
      g.position.y = 5.4 + Math.sin(t * 1.3) * 0.1;
      sv.parts.spin!.children.forEach((c, i) => { c.visible = i < sim.contract; });
      sv.parts.spin!.rotation.y = -t * 0.8;
      this.spireLight.intensity = frac * 40;
      this.beam.visible = sim.done;
      if (sim.done) (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.25 + Math.sin(t * 2) * 0.08;
    }

    // Sea waves (every frame on high, every 6th on low).
    if (this.low && this.frameNo++ % 6) return;
    const pos = this.sea.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array, base = this.seaBase;
    for (let i = 0; i < arr.length; i += 3) {
      const x = base[i], z = base[i + 2];
      arr[i + 1] = base[i + 1] + Math.sin(x * 0.6 + t * 1.1) * 0.05 + Math.cos(z * 0.7 + t * 0.8) * 0.05;
    }
    pos.needsUpdate = true;
    this.sea.geometry.computeVertexNormals();
  }

  /** Show a ghost building at a tile. */
  setGhost(kind: BuildingKind | null, tiles: { x: number; y: number; dir: number; ok: boolean }[]) {
    this.ghost.clear();
    if (!kind) return;
    for (const tl of tiles) {
      const key = `${kind}|${tl.ok}`;
      let tpl = this.ghostCache.get(key);
      if (!tpl) {
        if (kind === "belt") {
          tpl = new THREE.Group();
          tpl.add(new THREE.Mesh(new THREE.BoxGeometry(1, 0.08, 0.86), tl.ok ? this.ghostMatOk : this.ghostMatBad));
          const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.4, 4), tl.ok ? this.ghostMatOk : this.ghostMatBad);
          arrow.rotation.z = -Math.PI / 2; arrow.position.set(0.15, 0.1, 0);
          tpl.add(arrow);
        } else {
          tpl = buildModel(kind).group;
          tpl.traverse((o) => { if ((o as THREE.Mesh).isMesh) { (o as THREE.Mesh).material = tl.ok ? this.ghostMatOk : this.ghostMatBad; o.castShadow = false; } });
        }
        this.ghostCache.set(key, tpl);
      }
      const g = tpl.clone();
      g.position.copy(this.tilePos(tl.x, tl.y));
      g.rotation.y = -tl.dir * Math.PI / 2;
      this.ghost.add(g);
    }
  }

  setRangeMarks(tiles: { x: number; y: number }[]) {
    tiles.forEach((tl, i) => {
      const p = this.tilePos(tl.x, tl.y);
      this.dummy.position.set(p.x, p.y + 0.05, p.z);
      this.dummy.rotation.set(0, 0, 0); this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.rangeMarks.setMatrixAt(i, this.dummy.matrix);
    });
    this.rangeMarks.count = tiles.length;
    this.rangeMarks.instanceMatrix.needsUpdate = true;
  }

  /** Outline a rectangle of tiles (selection, demolish area). */
  setSelection(r: { x: number; y: number; w: number; h: number; color: number } | null) {
    this.selBox.visible = !!r;
    if (!r) return;
    const h = Math.max(1.2, this.groundAt(r.x, r.y) + 1.2);
    this.selBox.position.set(r.x + r.w / 2, h / 2 - 0.1, r.y + r.h / 2);
    this.selBox.scale.set(r.w + 0.04, h, r.h + 0.04);
    (this.selBox.material as THREE.LineBasicMaterial).color.setHex(r.color);
  }

  render() { this.renderer.render(this.scene, this.camera); }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Tile under a screen point (normalised device coords), or null. */
  pick(ndc: THREE.Vector2): { x: number; y: number } | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = ray.intersectObject(this.terrain, false)[0];
    if (hit && hit.instanceId !== undefined) {
      const n = this.sim.world.size;
      return { x: hit.instanceId % n, y: Math.floor(hit.instanceId / n) };
    }
    // Fallback: ground plane (lets you drag off the island's edge).
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.1);
    const p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(plane, p)) return null;
    return { x: Math.floor(p.x), y: Math.floor(p.z) };
  }
}

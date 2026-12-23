// Low-poly building models, built from primitives. Every model faces +X (dir 0).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BuildingKind } from "../sim/data";

const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: number, opts: { emissive?: number; metal?: number; rough?: number } = {}) {
  const key = `${color}|${opts.emissive ?? 0}|${opts.metal ?? 0}|${opts.rough ?? 0.8}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color, flatShading: true, metalness: opts.metal ?? 0.1, roughness: opts.rough ?? 0.8,
      emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.emissive ? 1.2 : 0,
    });
    matCache.set(key, m);
  }
  return m;
}

const geo = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
  cone: new THREE.ConeGeometry(0.5, 1, 6),
  sphere: new THREE.IcosahedronGeometry(0.5, 0),
  dodec: new THREE.DodecahedronGeometry(0.5, 0),
};

function part(g: THREE.BufferGeometry, m: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(g, m);
  mesh.scale.set(sx, sy, sz);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export interface ModelParts {
  spin?: THREE.Object3D;
  bob?: THREE.Object3D;
  glow?: THREE.Mesh;
  lamp?: THREE.Mesh;
  icon?: THREE.Mesh;
}

/** Arrow on the output side, so you can always tell which way a building faces. */
function outArrow(g: THREE.Group, y: number) {
  const a = part(geo.cone, mat(0xffd84a, { emissive: 0x403000 }), 0.16, 0.22, 0.16, 0.47, y, 0);
  a.rotation.z = -Math.PI / 2;
  a.castShadow = false;
  g.add(a);
}

function lamp(g: THREE.Group, parts: ModelParts, y: number) {
  const m = new THREE.MeshStandardMaterial({ color: 0x777777, emissive: 0x000000, flatShading: true });
  const l = part(geo.sphere, m, 0.13, 0.13, 0.13, -0.3, y, -0.3);
  l.castShadow = false;
  g.add(l);
  parts.lamp = l;
}

function icon(g: THREE.Group, parts: ModelParts, y: number) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true, emissive: 0x000000 });
  const ic = part(geo.box, m, 0.2, 0.2, 0.2, 0, y, 0);
  ic.castShadow = false;
  ic.visible = false;
  g.add(ic);
  parts.icon = ic;
}

const staticGeo = new Map<BuildingKind, THREE.BufferGeometry | null>();

/**
 * The model split in two: one merged, vertex-coloured geometry of all parts that never move
 * (shared by every building of this kind, drawn instanced) and a group with only the moving parts.
 */
export function splitModel(kind: BuildingKind): { group: THREE.Group; parts: ModelParts; staticGeo: THREE.BufferGeometry | null } {
  const { group, parts } = buildModel(kind);
  const dynamic = new Set<THREE.Object3D>([parts.spin, parts.bob, parts.glow, parts.lamp, parts.icon].filter(Boolean) as THREE.Object3D[]);
  const statics = group.children.filter((c) => !dynamic.has(c) && (c as THREE.Mesh).isMesh) as THREE.Mesh[];
  if (!staticGeo.has(kind)) {
    const geos = statics.map((m) => {
      let g = m.geometry.clone();
      if (g.index) g = g.toNonIndexed();
      g.deleteAttribute("uv");
      m.updateMatrix();
      g.applyMatrix4(m.matrix);
      const mm = m.material as THREE.MeshStandardMaterial;
      const c = mm.color.clone();
      if (mm.emissiveIntensity > 0) c.add(mm.emissive.clone().multiplyScalar(0.6));
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      return g;
    });
    staticGeo.set(kind, geos.length ? mergeGeometries(geos) : null);
  }
  for (const m of statics) group.remove(m);
  return { group, parts, staticGeo: staticGeo.get(kind)! };
}

export function buildModel(kind: BuildingKind): { group: THREE.Group; parts: ModelParts } {
  const g = new THREE.Group();
  const parts: ModelParts = {};
  const dark = mat(0x3b4048), steel = mat(0x8c95a1, { metal: 0.4, rough: 0.5 });
  switch (kind) {
    case "miner": {
      g.add(part(geo.box, dark, 0.86, 0.22, 0.86, 0, 0.11, 0));
      g.add(part(geo.box, mat(0xe0a030), 0.18, 0.9, 0.18, -0.2, 0.6, -0.2));
      g.add(part(geo.box, mat(0xe0a030), 0.18, 0.9, 0.18, -0.2, 0.6, 0.2));
      g.add(part(geo.box, mat(0xe0a030), 0.18, 0.16, 0.6, -0.2, 1.05, 0));
      const spin = new THREE.Group();
      spin.add(part(geo.cyl, steel, 0.3, 0.5, 0.3, 0, 0, 0));
      spin.add(part(geo.cone, steel, 0.3, 0.3, 0.3, 0, -0.38, 0));
      spin.children[1].rotation.x = Math.PI;
      spin.position.set(-0.2, 0.55, 0);
      g.add(spin); parts.spin = spin;
      g.add(part(geo.box, dark, 0.3, 0.2, 0.3, 0.28, 0.32, 0));
      outArrow(g, 0.35); lamp(g, parts, 0.32); icon(g, parts, 1.35);
      break;
    }
    case "smelter": {
      g.add(part(geo.box, mat(0x8a4b32), 0.86, 0.55, 0.86, 0, 0.28, 0));
      g.add(part(geo.box, mat(0x5a3022), 0.92, 0.1, 0.92, 0, 0.6, 0));
      g.add(part(geo.cyl, mat(0x4a4a4a), 0.2, 0.6, 0.2, -0.2, 0.9, 0.2));
      const glow = part(geo.box, mat(0x401808, { emissive: 0x000000 }).clone(), 0.04, 0.22, 0.4, 0.44, 0.28, 0);
      g.add(glow); parts.glow = glow;
      outArrow(g, 0.45); lamp(g, parts, 0.72); icon(g, parts, 1.0);
      break;
    }
    case "constructor": {
      g.add(part(geo.box, mat(0x2f7f86), 0.86, 0.4, 0.86, 0, 0.2, 0));
      g.add(part(geo.box, dark, 0.15, 0.6, 0.86, -0.36, 0.6, 0));
      g.add(part(geo.box, dark, 0.86, 0.12, 0.2, 0, 0.84, 0));
      const bob = part(geo.box, steel, 0.4, 0.2, 0.4, 0, 0.62, 0);
      g.add(bob); parts.bob = bob;
      outArrow(g, 0.3); lamp(g, parts, 0.95); icon(g, parts, 1.15);
      break;
    }
    case "foundry": {
      g.add(part(geo.box, mat(0x6e2a2a), 0.9, 0.62, 0.9, 0, 0.31, 0));
      g.add(part(geo.cyl, mat(0x3a3a3a), 0.22, 0.8, 0.22, -0.22, 1.0, -0.22));
      g.add(part(geo.cyl, mat(0x3a3a3a), 0.22, 0.6, 0.22, -0.22, 0.9, 0.22));
      const glow = part(geo.box, mat(0x401808).clone(), 0.04, 0.3, 0.5, 0.46, 0.3, 0);
      g.add(glow); parts.glow = glow;
      outArrow(g, 0.5); lamp(g, parts, 0.7); icon(g, parts, 1.5);
      break;
    }
    case "assembler": {
      g.add(part(geo.box, mat(0x4a5d8a), 0.88, 0.45, 0.88, 0, 0.23, 0));
      g.add(part(geo.cyl, dark, 0.2, 0.4, 0.2, 0, 0.65, 0));
      const spin = new THREE.Group();
      spin.add(part(geo.box, mat(0xe0a030), 0.6, 0.08, 0.1, 0.2, 0, 0));
      spin.add(part(geo.box, steel, 0.08, 0.2, 0.08, 0.48, -0.1, 0));
      spin.position.set(0, 0.85, 0);
      g.add(spin); parts.spin = spin;
      outArrow(g, 0.3); lamp(g, parts, 0.5); icon(g, parts, 1.15);
      break;
    }
    case "manufacturer": {
      g.add(part(geo.box, mat(0x5b3f8a), 0.94, 0.6, 0.94, 0, 0.3, 0));
      g.add(part(geo.sphere, mat(0x9fe3ff, { metal: 0.3, rough: 0.2 }), 0.6, 0.45, 0.6, 0, 0.65, 0));
      const spin = new THREE.Group();
      for (let k = 0; k < 3; k++) {
        const r = part(geo.box, mat(0xffd84a, { emissive: 0x302000 }), 0.06, 0.06, 0.72, 0, 0, 0);
        r.rotation.y = (k * Math.PI) / 3;
        spin.add(r);
      }
      spin.position.set(0, 0.7, 0);
      g.add(spin); parts.spin = spin;
      outArrow(g, 0.4); lamp(g, parts, 0.66); icon(g, parts, 1.25);
      break;
    }
    case "splitter": {
      g.add(part(geo.box, mat(0x2a2e35), 0.9, 0.12, 0.9, 0, 0.06, 0));
      g.add(part(geo.box, mat(0xe0a030), 0.5, 0.18, 0.5, 0, 0.18, 0));
      for (const [ax, az, rot] of [[0.38, 0, -Math.PI / 2], [0, 0.38, 0], [0, -0.38, Math.PI]] as const) {
        const a = part(geo.cone, mat(0xffd84a, { emissive: 0x403000 }), 0.14, 0.2, 0.14, ax, 0.2, az);
        if (ax) a.rotation.z = rot; else a.rotation.x = az > 0 ? Math.PI / 2 : -Math.PI / 2;
        g.add(a);
      }
      break;
    }
    case "tunnel_in":
    case "tunnel_out": {
      g.add(part(geo.box, mat(0x2a2e35), 0.9, 0.12, 0.9, 0, 0.06, 0));
      const hood = part(geo.box, mat(kind === "tunnel_in" ? 0x6c4f2e : 0x2e5a6c), 0.55, 0.5, 0.9, 0, 0.25, 0);
      hood.position.x = kind === "tunnel_in" ? 0.18 : -0.18;
      g.add(hood);
      g.add(part(geo.box, mat(0x111111), 0.05, 0.36, 0.7, kind === "tunnel_in" ? -0.1 : 0.1, 0.2, 0));
      outArrow(g, 0.2);
      break;
    }
    case "spire": {
      // 3x3 footprint, centred on the middle tile.
      const stone = mat(0xd8d2bd), trim = mat(0xc9a227, { metal: 0.6, rough: 0.4 });
      g.add(part(geo.box, stone, 2.9, 0.3, 2.9, 0, 0.15, 0));
      g.add(part(geo.box, mat(0xb9b29b), 2.3, 0.8, 2.3, 0, 0.7, 0));
      g.add(part(geo.box, trim, 2.4, 0.08, 2.4, 0, 1.12, 0));
      g.add(part(geo.cyl, stone, 1.3, 1.6, 1.3, 0, 1.9, 0));
      g.add(part(geo.cyl, trim, 1.4, 0.08, 1.4, 0, 2.72, 0));
      g.add(part(geo.cyl, stone, 0.8, 1.4, 0.8, 0, 3.4, 0));
      g.add(part(geo.cone, stone, 0.9, 0.7, 0.9, 0, 4.45, 0));
      for (let k = 0; k < 4; k++) {
        const pil = part(geo.box, stone, 0.3, 2.2, 0.3, 0, 1.4, 0);
        const a = (k * Math.PI) / 2 + Math.PI / 4;
        pil.position.set(Math.cos(a) * 1.25, 1.4, Math.sin(a) * 1.25);
        g.add(pil);
        g.add(part(geo.sphere, trim, 0.32, 0.32, 0.32, Math.cos(a) * 1.25, 2.6, Math.sin(a) * 1.25));
      }
      const glow = part(geo.dodec, new THREE.MeshStandardMaterial({
        color: 0xffd84a, emissive: 0xffb000, emissiveIntensity: 0.2, flatShading: true, metalness: 0.2, roughness: 0.3,
      }), 0.9, 1.3, 0.9, 0, 5.4, 0);
      glow.castShadow = false;
      g.add(glow); parts.glow = glow;
      const spin = new THREE.Group();
      for (let k = 0; k < 5; k++) {
        const s = part(geo.sphere, trim, 0.16, 0.16, 0.16, 0, 0, 0);
        const a = (k * Math.PI * 2) / 5;
        s.position.set(Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9);
        s.visible = false;
        spin.add(s);
      }
      spin.position.y = 5.4;
      g.add(spin); parts.spin = spin;
      break;
    }
    case "belt":
      break;
  }
  return { group: g, parts };
}

/** Chevron texture for belts; scrolling its offset animates them. */
export function beltTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 64; c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#2b2f36"; x.fillRect(0, 0, 64, 64);
  x.fillStyle = "#1d2025"; x.fillRect(0, 0, 64, 6); x.fillRect(0, 58, 64, 6);
  x.strokeStyle = "#5b636e"; x.lineWidth = 7;
  x.beginPath(); x.moveTo(18, 14); x.lineTo(40, 32); x.lineTo(18, 50); x.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}

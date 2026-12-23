import * as THREE from "three";

/** Orbit-style strategy camera: a target on the ground, distance, yaw and pitch. */
export class CameraCtl {
  target = new THREE.Vector3();
  dist = 26;
  yaw = Math.PI * 0.25;
  pitch = 0.95;
  private keys = new Set<string>();
  bounds = 72;

  constructor(public camera: THREE.PerspectiveCamera) {
    window.addEventListener("keydown", (e) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      this.keys.add(e.code);
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => this.keys.clear());
  }

  focus(x: number, z: number) { this.target.set(x, 0, z); }

  rotate(dyaw: number, dpitch: number) {
    this.yaw += dyaw;
    this.pitch = Math.min(1.45, Math.max(0.35, this.pitch + dpitch));
  }

  zoom(factor: number) { this.dist = Math.min(90, Math.max(6, this.dist * factor)); }

  /** Pan by screen-space pixels. */
  panPixels(dx: number, dy: number, viewportH: number) {
    const s = (this.dist * 1.0) / viewportH;
    this.pan(-dx * s, dy * s);
  }

  /** Pan in camera-relative ground directions (right, forward). */
  pan(right: number, fwd: number) {
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    this.target.x += rx * right + fx * fwd;
    this.target.z += rz * right + fz * fwd;
    this.target.x = Math.min(this.bounds, Math.max(0, this.target.x));
    this.target.z = Math.min(this.bounds, Math.max(0, this.target.z));
  }

  update(dt: number) {
    const k = this.keys;
    const sp = this.dist * 0.9 * dt;
    let r = 0, f = 0;
    if (k.has("KeyA") || k.has("ArrowLeft")) r -= sp;
    if (k.has("KeyD") || k.has("ArrowRight")) r += sp;
    if (k.has("KeyW") || k.has("ArrowUp")) f += sp;
    if (k.has("KeyS") || k.has("ArrowDown")) f -= sp;
    if (r || f) this.pan(r, f);
    if (k.has("KeyQ")) this.rotate(dt * 1.6, 0);
    if (k.has("KeyE")) this.rotate(-dt * 1.6, 0);
    const c = this.camera;
    const h = Math.sin(this.pitch) * this.dist, flat = Math.cos(this.pitch) * this.dist;
    c.position.set(this.target.x + Math.sin(this.yaw) * flat, this.target.y + h, this.target.z + Math.cos(this.yaw) * flat);
    c.lookAt(this.target);
  }
}

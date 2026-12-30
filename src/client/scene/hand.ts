import * as THREE from "three";
import type { Look } from "../../shared/protocol.js";
import { SHIRT_COLORS, SKIN_TONES } from "../../shared/protocol.js";
import { roundedBox, tone, toon, toonUnique } from "./toon.js";

/**
 * Your arm in first person, always there in the lower right like in Minecraft,
 * in your shirt and skin colors: it sways as you walk, trails a little as you
 * look round, swings when you click or use something, and holds a coffee while
 * the boost lasts. It hangs off the camera and draws over the world, so it
 * never clips into a wall you're standing against.
 */
export class Hand {
  readonly group = new THREE.Group();
  private arm = new THREE.Group();
  private sleeve: THREE.MeshToonMaterial;
  private skin: THREE.MeshToonMaterial;
  private cup: THREE.Group;
  private swingT = 1;
  private walkT = 0;
  private sway = 0;
  private lastYaw = 0;
  private turn = 0;
  private lastPitch = 0;
  private nod = 0;
  private idleT = 0;

  constructor(look: Look) {
    this.sleeve = toonUnique(SHIRT_COLORS[look.shirt]);
    this.skin = toonUnique(SKIN_TONES[look.skin]);
    // The arm points forward and up into the view from the bottom-right corner.
    // (Drawn in this order, each over the last: see below.)
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      this.arm.add(m);
      return m;
    };
    part(roundedBox(0.092, 0.088, 0.34, 0.04), this.sleeve, 0, 0, 0.13);
    part(roundedBox(0.104, 0.1, 0.045, 0.02), this.sleeve, 0, 0, -0.035);
    // Curled fingers, then the back of the hand over them, and the thumb along its side.
    for (let i = 0; i < 4; i++) {
      const f = part(new THREE.CapsuleGeometry(0.0135, 0.04, 4, 10), this.skin, 0.034 - i * 0.0225, -0.012 - (i === 0 || i === 3 ? 0.003 : 0), -0.147 + Math.abs(i - 1.6) * 0.005);
      f.rotation.x = 0.45;
    }
    part(roundedBox(0.09, 0.062, 0.1, 0.034), this.skin, 0, 0.002, -0.096);
    const thumb = part(new THREE.CapsuleGeometry(0.0165, 0.042, 4, 10), this.skin, -0.047, 0.006, -0.112);
    thumb.rotation.set(1.25, 0, -0.3);

    // A coffee cup, held while the coffee boost lasts.
    this.cup = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.055, 0.15, 14), toon("#fffaf3"));
    const sleeveBand = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.064, 0.06, 14), toon("#c98b5a"));
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.074, 0.025, 14), toon("#3d405b"));
    lid.position.y = 0.085;
    this.cup.add(body, sleeveBand, lid);
    this.cup.position.set(-0.02, 0.075, -0.13);
    this.cup.scale.setScalar(0.6);
    this.cup.visible = false;
    this.arm.add(this.cup);

    this.arm.scale.setScalar(1.18);
    this.group.add(this.arm);
    this.group.position.set(0.26, -0.24, -0.46);
    // Draw last and over everything so it never sinks into walls — but write its
    // depth, so the glass drawn after it stays behind it.
    const meshes: THREE.Mesh[] = [];
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    meshes.forEach((m, i) => {
      const mat = m.material as THREE.Material;
      const own = mat === this.sleeve || mat === this.skin ? mat : mat.clone();
      own.depthFunc = THREE.AlwaysDepth;
      m.material = own;
      m.renderOrder = 1000 + i;
      m.frustumCulled = false;
    });
  }

  setLook(look: Look): void {
    this.sleeve.color.copy(tone(SHIRT_COLORS[look.shirt]));
    this.skin.color.copy(tone(SKIN_TONES[look.skin]));
  }

  /** Click or use something: a quick swing. (One at a time: a new click waits for most of the last.) */
  swing(): void {
    if (this.swingT > 0.5) this.swingT = 0;
  }

  update(dt: number, speed: number, yaw: number, pitch: number, holding: boolean, bob: boolean): void {
    this.cup.visible = holding;
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    // Walking sways the arm in a little figure-eight; standing, it just breathes.
    this.walkT += dt * speed * 2.1;
    this.idleT += dt * 1.6;
    this.sway += ((bob ? Math.min(1, speed / 5.5) : 0) - this.sway) * ease(8);
    // Looking round drags the arm behind the view a touch.
    const dy = Math.atan2(Math.sin(yaw - this.lastYaw), Math.cos(yaw - this.lastYaw));
    const dp = pitch - this.lastPitch;
    this.lastYaw = yaw;
    this.lastPitch = pitch;
    const rate = (d: number) => THREE.MathUtils.clamp(d / Math.max(dt, 1e-3), -6, 6) * 0.011;
    this.turn += (rate(dy) - this.turn) * ease(12);
    this.nod += (rate(dp) - this.nod) * ease(12);

    // Out fast, back slower.
    this.swingT = Math.min(1, this.swingT + dt * 3.6);
    const s = Math.sin(Math.sqrt(this.swingT) * Math.PI);
    this.group.position.set(
      0.27 + Math.cos(this.walkT) * 0.018 * this.sway + this.turn - s * 0.11,
      -0.225 - Math.abs(Math.sin(this.walkT)) * 0.02 * this.sway + Math.sin(this.idleT) * 0.003 - this.nod + s * 0.05,
      -0.44 - s * 0.1,
    );
    this.arm.rotation.set(0.42 - s * 0.75, 0.3 + s * 0.4, 0.05 + this.turn * 2);
  }
}

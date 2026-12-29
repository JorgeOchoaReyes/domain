import * as THREE from "three";
import type { Look } from "../../shared/protocol.js";
import { SHIRT_COLORS, SKIN_TONES } from "../../shared/protocol.js";
import { roundedBox, toon, toonUnique } from "./toon.js";

/**
 * Your arm in first person: a sleeve with a cuff and a cartoon hand in the
 * lower right of the view, in your shirt and skin colors. It sways as you
 * walk, swings when you use something, and holds a coffee while the boost
 * lasts. It hangs off the camera and draws over the world, so it never
 * clips into a wall you're standing against.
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

    this.arm.rotation.set(0.35, 0.28, 0.05);
    this.group.add(this.arm);
    this.group.position.set(0.26, -0.24, -0.46);
    // Draw last and over everything so it never sinks into walls — but write its
    // depth, so the outlines and glass drawn after it stay behind it. Each part
    // gets its own ink shell: its back faces, a touch bigger, drawn before any part.
    const ink = new THREE.MeshBasicMaterial({ color: "#2b2d42", side: THREE.BackSide, depthFunc: THREE.AlwaysDepth });
    ink.userData.outlineParameters = { visible: false };
    const meshes: THREE.Mesh[] = [];
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    meshes.forEach((m, i) => {
      const mat = m.material as THREE.Material;
      const own = mat === this.sleeve || mat === this.skin ? mat : mat.clone();
      own.depthFunc = THREE.AlwaysDepth;
      own.userData.outlineParameters = { visible: false };
      m.material = own;
      m.renderOrder = 1000 + i;
      m.frustumCulled = false;
      const shell = new THREE.Mesh(m.geometry, ink);
      // The same few millimetres of ink all round, whatever the part's size.
      m.geometry.computeBoundingBox();
      const size = m.geometry.boundingBox!.getSize(new THREE.Vector3());
      shell.scale.set(1 + 0.007 / size.x, 1 + 0.007 / size.y, 1 + 0.007 / size.z);
      shell.renderOrder = 999;
      shell.frustumCulled = false;
      m.add(shell);
    });
  }

  setLook(look: Look): void {
    this.sleeve.color.set(SHIRT_COLORS[look.shirt]);
    this.skin.color.set(SKIN_TONES[look.skin]);
  }

  /** Use something: a quick punch-forward swing. */
  swing(): void {
    this.swingT = 0;
  }

  update(dt: number, speed: number, yaw: number, holding: boolean, bob: boolean): void {
    this.cup.visible = holding;
    // Walking sways the arm in a little figure-eight.
    const moving = Math.min(1, speed / 5.5);
    this.walkT += dt * (4 + speed * 1.6);
    this.sway = THREE.MathUtils.lerp(this.sway, bob ? moving : 0, Math.min(1, dt * 8));
    // Turning drags the arm behind the view a touch.
    const dy = Math.atan2(Math.sin(yaw - this.lastYaw), Math.cos(yaw - this.lastYaw));
    this.lastYaw = yaw;
    this.turn = THREE.MathUtils.lerp(this.turn, THREE.MathUtils.clamp(dy / Math.max(dt, 1e-3), -6, 6) * 0.012, Math.min(1, dt * 10));

    this.swingT = Math.min(1, this.swingT + dt * 4.2);
    const s = Math.sin(this.swingT * Math.PI);
    this.group.position.set(
      0.26 + Math.cos(this.walkT) * 0.016 * this.sway + this.turn - s * 0.05,
      -0.24 - Math.abs(Math.sin(this.walkT)) * 0.02 * this.sway + s * 0.04,
      -0.46 - s * 0.12,
    );
    this.arm.rotation.set(0.35 - s * 0.9, 0.28 + s * 0.35, 0.05 + this.turn * 2);
  }
}

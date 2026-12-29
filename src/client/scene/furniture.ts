import * as THREE from "three";
import { WALL_HEIGHT } from "../../shared/layout.js";
import { box, INK, lathe, mesh, roundedBox, smooth, textSprite, toon, tube } from "./toon.js";

/**
 * The office's furniture, made in code: desks, chairs, sofas, lamps, plants,
 * trees, books and mugs. One of each, used everywhere (the work floor, your
 * office, the kitchen, the floors upstairs, the west wing), so a better
 * chair is better in every room. Everything stands on y = 0 and faces +z
 * unless it says otherwise; it's all static, so it's drawn merged (see
 * mergeStatic) and a few more pieces cost next to nothing.
 */

export const PALETTE = {
  floor: "#f2d7b0",
  floorAlt: "#e9c89a",
  seam: "#d9b88c",
  wall: "#fff6ea",
  trim: "#e8a87c",
  ceiling: "#f4e7d3",
  desk: "#f7f3ea",
  deskLeg: "#8d99ae",
  wood: "#c98b5a",
  woodDark: "#8a5a3b",
  chairs: ["#ff8a5b", "#5bc0eb", "#9bc53d", "#b388eb", "#ffb400", "#f7aef8"],
  plant: "#5fb760",
  plantDark: "#3f8f45",
  pot: "#e76f51",
  metal: "#9aa3b2",
};

const cyl = (top: number, bottom: number, h: number, sides = 14) => new THREE.CylinderGeometry(top, bottom, h, sides);

/** A color a little darker (k < 1) or lighter (k > 1): seams, cushions, undersides. */
export function shade(color: string, k: number): string {
  const c = new THREE.Color(color);
  return `#${(k <= 1 ? c.multiplyScalar(k) : c.lerp(new THREE.Color("#ffffff"), k - 1)).getHexString()}`;
}

// ---------------------------------------------------------------------------
// Seats
// ---------------------------------------------------------------------------

/** An office chair: a contoured seat and back, armrests, a gas lift and five feet on casters. */
export function chair(color: string): THREE.Group {
  const g = new THREE.Group();
  const cloth = toon(color);
  const shell = toon(shade(color, 0.72));
  const dark = toon("#3d405b");
  const metal = toon("#aab2c0");
  g.add(mesh(roundedBox(0.6, 0.06, 0.56, 0.14), shell, 0, 0.45, 0));
  g.add(mesh(roundedBox(0.6, 0.12, 0.56, 0.16), cloth, 0, 0.52, 0));
  // The back: a shell behind, a padded front, a lumbar cushion.
  const back = new THREE.Group();
  back.position.set(0, 0.62, 0.27);
  back.rotation.x = 0.13;
  const slab = (w: number, h: number, d: number, r: number, mat: THREE.Material, y: number, z: number) => {
    const m = mesh(roundedBox(w, d, h, r), mat, 0, y, z);
    m.rotation.x = Math.PI / 2;
    back.add(m);
  };
  slab(0.56, 0.6, 0.05, 0.16, shell, 0.3, 0.045);
  slab(0.52, 0.56, 0.09, 0.16, cloth, 0.3, 0);
  slab(0.4, 0.14, 0.06, 0.06, toon(shade(color, 1.18)), 0.16, -0.045);
  back.add(mesh(box(0.1, 0.3, 0.04), dark, 0, -0.06, 0.08, false));
  g.add(back);
  for (const s of [-1, 1]) {
    g.add(mesh(tube([[s * 0.27, 0.44, 0.06], [s * 0.36, 0.5, 0.06], [s * 0.36, 0.72, 0.04]], 0.018, 8, 6), dark, 0, 0, 0, false));
    g.add(mesh(roundedBox(0.075, 0.045, 0.3, 0.035), dark, s * 0.36, 0.735, 0.0));
  }
  g.add(mesh(cyl(0.028, 0.028, 0.18, 10), metal, 0, 0.36, 0, false));
  g.add(mesh(cyl(0.045, 0.055, 0.2, 12), dark, 0, 0.2, 0));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const foot = mesh(roundedBox(0.055, 0.045, 0.3, 0.025), dark, Math.sin(a) * 0.15, 0.105, Math.cos(a) * 0.15);
    foot.rotation.set(0.12, a, 0, "YXZ");
    g.add(foot);
    const wheel = mesh(cyl(0.035, 0.035, 0.04, 10), toon(INK), Math.sin(a) * 0.28, 0.035, Math.cos(a) * 0.28, false);
    wheel.rotation.set(0, a, Math.PI / 2, "YXZ");
    g.add(wheel);
  }
  return g;
}

/** A cushion: a rounded box, plump on top, with a piped seam round its middle. */
function cushion(g: THREE.Group, color: string, w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0): void {
  const c = mesh(roundedBox(w, h, d, Math.min(0.14, w / 3, d / 3)), toon(color), x, y, z);
  c.rotation.x = tilt;
  g.add(c);
}

/** A throw pillow, leaning back. */
function pillow(g: THREE.Group, color: string, x: number, y: number, z: number, turn = 0): void {
  const p = mesh(smooth(new THREE.SphereGeometry(0.25, 14, 10), 2), toon(color), x, y, z);
  p.scale.set(1, 0.92, 0.42);
  p.rotation.set(-0.28, turn, turn * 0.6);
  g.add(p);
}

/** A sofa `w` wide: seat and back cushions side by side, rolled arms, wooden feet, two pillows. */
export function sofa(color: string, w = 3.2, seats = 3, pillows: readonly [string, string] = ["#ffd166", "#118ab2"]): THREE.Group {
  const g = new THREE.Group();
  const frame = shade(color, 0.86);
  const depth = 0.98;
  const arm = 0.26;
  const inner = w - arm * 2;
  g.add(mesh(roundedBox(w, 0.26, depth, 0.1), toon(frame), 0, 0.25, 0));
  g.add(mesh(roundedBox(w - 0.06, 0.74, 0.22, 0.1), toon(frame), 0, 0.6, -depth / 2 + 0.11));
  const each = inner / seats;
  for (let i = 0; i < seats; i++) {
    const x = -inner / 2 + each * (i + 0.5);
    cushion(g, color, each - 0.02, 0.2, 0.74, x, 0.46, 0.09);
    cushion(g, shade(color, 1.08), each - 0.03, 0.46, 0.2, x, 0.74, -0.24, -0.16);
  }
  for (const s of [-1, 1]) {
    g.add(mesh(roundedBox(arm, 0.42, depth, 0.1), toon(color), (s * (w - arm)) / 2, 0.42, 0));
    const roll = mesh(new THREE.CapsuleGeometry(arm * 0.56, depth - arm * 1.1, 4, 10), toon(color), (s * (w - arm)) / 2, 0.64, 0);
    roll.rotation.x = Math.PI / 2;
    g.add(roll);
    for (const z of [-1, 1]) g.add(mesh(cyl(0.045, 0.03, 0.13, 8), toon(PALETTE.woodDark), s * (w / 2 - 0.16), 0.065, z * (depth / 2 - 0.12)));
  }
  pillow(g, pillows[0], -inner / 2 + 0.3, 0.72, -0.05, 0.25);
  pillow(g, pillows[1], inner / 2 - 0.3, 0.72, -0.05, -0.25);
  return g;
}

/** An armchair: one plump seat between rolled arms, a winged back. */
export function armchair(color: string): THREE.Group {
  const g = new THREE.Group();
  const frame = shade(color, 0.86);
  g.add(mesh(roundedBox(0.98, 0.24, 0.92, 0.12), toon(frame), 0, 0.26, 0));
  g.add(mesh(roundedBox(0.96, 0.8, 0.2, 0.1), toon(frame), 0, 0.68, -0.37));
  cushion(g, color, 0.62, 0.2, 0.74, 0, 0.45, 0.07);
  cushion(g, shade(color, 1.08), 0.62, 0.52, 0.18, 0, 0.78, -0.2, -0.14);
  for (const s of [-1, 1]) {
    g.add(mesh(roundedBox(0.2, 0.36, 0.88, 0.09), toon(color), s * 0.42, 0.44, 0.02));
    const roll = mesh(new THREE.CapsuleGeometry(0.115, 0.66, 4, 10), toon(color), s * 0.42, 0.62, 0.02);
    roll.rotation.x = Math.PI / 2;
    g.add(roll);
    g.add(mesh(roundedBox(0.12, 0.4, 0.26, 0.05), toon(frame), s * 0.43, 0.88, -0.28));
    for (const z of [-1, 1]) g.add(mesh(cyl(0.035, 0.024, 0.15, 8), toon(PALETTE.woodDark), s * 0.38, 0.075, z * 0.34));
  }
  return g;
}

/** A soft round pouf with piping and a button. */
export function pouf(color: string): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0, 0], [0.42, 0], [0.49, 0.05], [0.52, 0.2], [0.49, 0.36], [0.4, 0.43], [0.1, 0.45], [0, 0.42]], 26), toon(color), 0, 0, 0));
  g.add(mesh(new THREE.TorusGeometry(0.505, 0.018, 6, 30).rotateX(Math.PI / 2), toon(shade(color, 0.75)), 0, 0.28, 0, false));
  g.add(mesh(new THREE.SphereGeometry(0.04, 10, 6), toon(shade(color, 0.7)), 0, 0.435, 0, false));
  return g;
}

/** A round table with a turned foot: `r` across, `h` high. */
export function roundTable(r: number, h: number, top = PALETTE.wood, foot = "#3d405b"): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0, h - 0.055], [r * 0.9, h - 0.055], [r, h - 0.03], [r, h - 0.012], [r - 0.012, h], [0, h]], 32), toon(top), 0, 0, 0));
  const f = Math.max(0.2, r * 0.52);
  g.add(mesh(lathe([[0, 0], [f, 0], [f, 0.02], [f * 0.8, 0.045], [0.07, 0.08], [0.045, 0.16], [0.045, h - 0.16], [0.1, h - 0.06], [0, h - 0.05]], 20), toon(foot), 0, 0, 0));
  return g;
}

// ---------------------------------------------------------------------------
// On the desk
// ---------------------------------------------------------------------------

export function mug(color: string): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0, 0], [0.05, 0], [0.058, 0.012], [0.062, 0.12], [0.054, 0.12], [0.052, 0.1], [0, 0.1]], 16), toon(color), 0, 0, 0));
  g.add(mesh(new THREE.CircleGeometry(0.052, 14).rotateX(-Math.PI / 2), toon("#6f4518"), 0, 0.103, 0, false));
  g.add(mesh(new THREE.TorusGeometry(0.034, 0.011, 5, 10), toon(color), 0.068, 0.062, 0));
  return g;
}

export function succulent(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0, 0], [0.058, 0], [0.08, 0.09], [0.088, 0.09], [0.088, 0.11], [0.07, 0.11], [0.07, 0.095], [0, 0.095]], 14), toon(PALETTE.pot), 0, 0, 0));
  // Two rings of fat leaves round a bud.
  const leaf = new THREE.SphereGeometry(0.042, 6, 4);
  for (const [n, tilt, r, y, mat] of [
    [7, 1.05, 0.05, 0.118, toon(PALETTE.plantDark)],
    [5, 0.55, 0.026, 0.145, toon(PALETTE.plant)],
  ] as const) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const l = mesh(leaf, mat, Math.sin(a) * r, y, Math.cos(a) * r, false);
      l.scale.set(0.62, 1.25, 0.38);
      l.rotation.set(tilt, a, 0, "YXZ");
      g.add(l);
    }
  }
  g.add(mesh(new THREE.SphereGeometry(0.018, 8, 6), toon("#ffd1dc"), 0, 0.175, 0, false));
  return g;
}

const COVERS = ["#e63946", "#457b9d", "#f4a261", "#2a9d8f", "#9b5de5", "#ffd166"];

/** A little stack of books: two flat, one leaning. */
export function books(i: number): THREE.Group {
  const g = new THREE.Group();
  const book = (w: number, h: number, d: number, color: string): THREE.Group => {
    const b = new THREE.Group();
    b.add(mesh(box(w - 0.012, h - 0.012, d - 0.012), toon("#fffaf0"), 0.006, 0, 0, false));
    for (const s of [-1, 1]) b.add(mesh(box(w, 0.007, d), toon(color), 0, (s * h) / 2, 0));
    b.add(mesh(box(0.008, h, d), toon(shade(color, 0.85)), -w / 2, 0, 0, false));
    return b;
  };
  for (let k = 0; k < 2; k++) {
    const b = book(0.2 - k * 0.02, 0.04, 0.26 - k * 0.03, COVERS[(i + k) % COVERS.length]);
    b.position.set(0, 0.022 + k * 0.047, 0);
    b.rotation.y = (k ? -0.2 : 0.12) + (i % 3) * 0.05;
    g.add(b);
  }
  return g;
}

/** An articulated desk lamp, its shade out over the desk (toward +z). */
export function deskLamp(color: string): THREE.Group {
  const g = new THREE.Group();
  const paint = toon(color);
  const metal = toon("#aab2c0");
  g.add(mesh(lathe([[0, 0], [0.085, 0], [0.085, 0.018], [0.03, 0.035], [0, 0.035]], 18), paint, 0, 0, 0));
  g.add(mesh(tube([[0, 0.03, 0], [0, 0.2, -0.06], [0, 0.24, -0.065]], 0.009, 6, 6), metal, 0, 0, 0, false));
  g.add(mesh(tube([[0, 0.24, -0.065], [0, 0.4, 0.09]], 0.009, 4, 6), metal, 0, 0, 0, false));
  g.add(mesh(new THREE.SphereGeometry(0.018, 8, 6), paint, 0, 0.24, -0.065, false));
  const head = new THREE.Group();
  head.position.set(0, 0.4, 0.1);
  head.rotation.x = -0.5;
  head.add(mesh(lathe([[0.075, -0.09], [0.08, -0.085], [0.035, 0.0], [0.028, 0.03], [0, 0.035]], 16), paint, 0, 0, 0));
  head.add(mesh(new THREE.CircleGeometry(0.068, 14).rotateX(Math.PI / 2), toon("#fff7d6", { emissive: "#ffe08a" }), 0, -0.078, 0, false));
  g.add(head);
  return g;
}

/** A pinboard photo, sticky notes on the desk: small flat things that say someone works here. */
export function stickies(): THREE.Group {
  const g = new THREE.Group();
  ["#ffd166", "#ff8fab", "#b5e48c"].forEach((c, i) => {
    const n = mesh(box(0.085, 0.004, 0.085), toon(c), i * 0.07 - 0.07, 0.002 + i * 0.003, (i % 2) * 0.05, false);
    n.rotation.y = 0.2 - i * 0.25;
    g.add(n);
  });
  return g;
}

// ---------------------------------------------------------------------------
// Lamps
// ---------------------------------------------------------------------------

/** A pendant lamp hanging from the ceiling with its shade `drop` meters down. */
export function pendant(x: number, z: number, drop: number): THREE.Group {
  return pendantAt(x, z, WALL_HEIGHT, drop);
}

/** The pool of light a lamp makes on whatever's under it: one soft disc, shared. */
let poolMat: THREE.MeshBasicMaterial | null = null;
function lightPool(): THREE.MeshBasicMaterial {
  if (poolMat) return poolMat;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  r.addColorStop(0, "rgba(255,226,150,.5)");
  r.addColorStop(0.5, "rgba(255,214,130,.2)");
  r.addColorStop(1, "rgba(255,214,130,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  poolMat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide });
  poolMat.userData.outlineParameters = { visible: false };
  return poolMat;
}

export function pendantAt(x: number, z: number, ceiling: number, drop: number): THREE.Group {
  const lamp = new THREE.Group();
  lamp.position.set(x, ceiling - drop, z);
  const brass = toon("#d9a441");
  lamp.add(mesh(cyl(0.008, 0.008, drop - 0.2, 5), toon(INK), 0, 0.2 + (drop - 0.2) / 2, 0, false));
  lamp.add(mesh(cyl(0.07, 0.07, 0.03, 12), brass, 0, drop - 0.015, 0, false));
  lamp.add(mesh(lathe([[0.05, 0.12], [0.05, 0.2], [0.02, 0.23], [0, 0.23]], 12), brass, 0, 0, 0, false));
  // A dome with a rolled lip, white inside.
  lamp.add(mesh(lathe([[0.4, -0.14], [0.415, -0.13], [0.4, -0.1], [0.34, 0.02], [0.2, 0.11], [0.05, 0.14]], 24), toon("#ffd166"), 0, 0, 0, false));
  lamp.add(mesh(lathe([[0.045, 0.12], [0.19, 0.095], [0.325, 0.01], [0.385, -0.1], [0.4, -0.14]], 24), toon("#fff7e0", { emissive: "#8a6a2a" }), 0, 0, 0, false));
  lamp.add(mesh(new THREE.SphereGeometry(0.1, 10, 7), toon("#fff7d6", { emissive: "#ffe08a" }), 0, -0.05, 0, false));
  // A halo below it.
  const halo = new THREE.Mesh(new THREE.CircleGeometry(0.62, 20).rotateX(Math.PI / 2), lightPool());
  halo.position.y = -0.16;
  lamp.add(halo);
  return lamp;
}

// ---------------------------------------------------------------------------
// Plants and trees
// ---------------------------------------------------------------------------

/** A leaf: a pointed oval, folded a little along its rib and drooping at the tip. It grows along +z from the origin. */
export function leafGeometry(len: number, width: number, droop = 0.3): THREE.BufferGeometry {
  const N = 6;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const w = Math.sin(Math.PI * Math.pow(t, 0.75)) * width * 0.5;
    const y = -droop * len * t * t;
    pos.push(-w, y + w * 0.35, t * len, 0, y, t * len, w, y + w * 0.35, t * len);
    if (i < N) {
      const a = i * 3;
      idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
    }
  }
  // Both faces: leaves are seen from every side.
  const n = idx.length;
  for (let i = 0; i < n; i += 3) idx.push(idx[i] , idx[i + 2], idx[i + 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  return smooth(g, 1.2);
}
let monstera: THREE.BufferGeometry | null = null;
let blade: THREE.BufferGeometry | null = null;

/** A pot with a rim, on a saucer: `r` across the top, `h` tall. */
export function pot(color: string, r = 0.29, h = 0.5): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0, 0], [r * 0.95, 0], [r * 1.0, 0.025], [r * 0.9, 0.03], [0, 0.03]], 20), toon(shade(color, 0.8)), 0, 0, 0));
  g.add(mesh(lathe([[0, 0.02], [r * 0.68, 0.02], [r * 0.93, h * 0.84], [r * 1.02, h * 0.84], [r * 1.04, h], [r * 0.92, h], [r * 0.9, h - 0.05], [0, h - 0.05]], 20), toon(color), 0, 0, 0));
  g.add(mesh(new THREE.CircleGeometry(r * 0.9, 18).rotateX(-Math.PI / 2), toon("#6b4226"), 0, h - 0.045, 0, false));
  return g;
}

/** A potted floor plant: 0 a leafy monstera, 1 a snake plant, 2 a little tree. */
export function plant(kind: number, scale: number): THREE.Group {
  const g = new THREE.Group();
  g.add(pot(kind === 1 ? "#8ecae6" : kind === 2 ? "#f4f1de" : PALETTE.pot));
  const light = toon(PALETTE.plant);
  const dark = toon(PALETTE.plantDark);
  const fresh = toon("#7ccf6b");
  if (kind === 1) {
    // Upright blades, two greens, a few taller in the middle.
    blade ??= leafGeometry(1, 0.17, -0.06);
    for (let i = 0; i < 12; i++) {
      const a = i * 2.4;
      const ring = i < 4 ? 0.05 : 0.15;
      const l = mesh(blade, i % 3 === 0 ? fresh : i % 2 ? light : dark, Math.sin(a) * ring, 0.44, Math.cos(a) * ring);
      l.scale.setScalar(i < 4 ? 1.02 - i * 0.05 : 0.62 + (i % 4) * 0.09);
      l.rotation.set(-Math.PI / 2 + (i < 4 ? 0.06 : 0.2), a, 0, "YXZ");
      g.add(l);
    }
  } else if (kind === 2) {
    g.add(mesh(tube([[0, 0.42, 0], [0.03, 0.8, 0.02], [-0.02, 1.15, 0], [0.02, 1.4, 0]], 0.035, 10, 7), toon(PALETTE.woodDark), 0, 0, 0));
    foliage(g, [
      [0, 1.55, 0, 0.36],
      [0.24, 1.34, 0.1, 0.25],
      [-0.23, 1.38, -0.08, 0.27],
      [0.03, 1.36, -0.24, 0.23],
      [-0.05, 1.32, 0.25, 0.22],
      [0.05, 1.83, -0.03, 0.23],
    ]);
  } else {
    monstera ??= leafGeometry(0.52, 0.42, 0.35);
    for (let i = 0; i < 11; i++) {
      const a = i * 2.4;
      const up = i < 4;
      const lean = up ? 0.35 : 0.75 + (i % 3) * 0.12;
      const len = up ? 0.72 - i * 0.05 : 0.42 + (i % 3) * 0.06;
      const tip: [number, number, number] = [Math.sin(a) * Math.sin(lean) * len, 0.46 + Math.cos(lean) * len, Math.cos(a) * Math.sin(lean) * len];
      g.add(mesh(tube([[0, 0.44, 0], [tip[0] * 0.4, 0.46 + (tip[1] - 0.46) * 0.6, tip[2] * 0.4], tip], 0.012, 6, 5), dark, 0, 0, 0, false));
      const l = mesh(monstera, i % 3 === 0 ? fresh : i % 2 ? light : dark, ...tip);
      l.scale.setScalar(up ? 0.95 : 0.85);
      l.rotation.set(up ? -0.35 : 0.08, a, 0, "YXZ");
      g.add(l);
    }
  }
  g.scale.setScalar(scale);
  return g;
}

const puffs = new Map<number, THREE.BufferGeometry>();
/** A clump of foliage: a ball with bumps, smooth-shaded, so many together read as leaves. `detail` 1 for the trees out on the lawn, of which there are many. */
export function puffGeometry(detail = 2): THREE.BufferGeometry {
  const hit = puffs.get(detail);
  if (hit) return hit;
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const bump = Math.sin(v.x * 7.1 + v.y * 3.3) * Math.sin(v.y * 6.3 + v.z * 4.1) * Math.sin(v.z * 7.7 + v.x * 2.2);
    v.multiplyScalar(1 + bump * 0.13);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  const out = smooth(g, 1.4);
  puffs.set(detail, out);
  return out;
}

/** Clumps of leaves at [x, y, z, radius], the high ones lighter where the sun gets them. */
export function foliage(g: THREE.Object3D, clumps: readonly (readonly [number, number, number, number])[]): void {
  const top = Math.max(...clumps.map((c) => c[1]));
  const bottom = Math.min(...clumps.map((c) => c[1]));
  clumps.forEach(([x, y, z, r], i) => {
    const t = (y - bottom) / Math.max(0.01, top - bottom);
    const m = mesh(puffGeometry(), toon(t > 0.7 ? "#7ccf6b" : t > 0.25 ? PALETTE.plant : PALETTE.plantDark), x, y, z);
    m.scale.set(r, r * 0.88, r);
    m.rotation.y = i * 1.7;
    g.add(m);
  });
}

// ---------------------------------------------------------------------------
// Shelves and the jukebox
// ---------------------------------------------------------------------------

export function bookshelf(): THREE.Group {
  const g = new THREE.Group();
  const wood = toon(PALETTE.wood);
  const W = 1.7;
  const H = 2.3;
  const D = 0.42;
  for (const sx of [-1, 1]) g.add(mesh(box(0.06, H, D), wood, (sx * (W - 0.06)) / 2, H / 2, 0));
  g.add(mesh(box(W, H, 0.04), toon(PALETTE.woodDark), 0, H / 2, -D / 2 + 0.02, false));
  g.add(mesh(roundedBox(W + 0.1, 0.07, D + 0.08, 0.04), wood, 0, H + 0.02, 0));
  g.add(mesh(box(W, 0.09, D - 0.04), toon(PALETTE.woodDark), 0, 0.045, 0));
  for (let s = 0; s < 5; s++) {
    const y = 0.09 + s * 0.51;
    if (s < 5) g.add(mesh(box(W - 0.1, 0.035, D - 0.02), wood, 0, y, 0, false));
    if (s === 4) break;
    let x = -W / 2 + 0.1;
    let k = s * 3;
    while (x < W / 2 - 0.16) {
      const bw = 0.05 + ((k * 7) % 4) * 0.014;
      const bh = 0.28 + ((k * 5) % 4) * 0.035;
      // Now and then a gap with something in it, or a book leaning into it.
      if ((k * 11) % 13 === 4) {
        const m = mug(COVERS[k % COVERS.length]);
        m.position.set(x + 0.08, y + 0.018, 0.04);
        g.add(m);
        x += 0.2;
      } else {
        const color = COVERS[(k * 5) % COVERS.length];
        const b = mesh(box(bw, bh, 0.26), toon(color), x + bw / 2, y + 0.018 + bh / 2, 0.02, false);
        if ((k * 7) % 9 === 5) {
          b.rotation.z = -0.13;
          x += 0.03;
        }
        g.add(b);
        g.add(mesh(box(bw * 0.7, 0.02, 0.004), toon(shade(color, 1.5)), x + bw / 2, y + bh * 0.8, 0.152, false));
        x += bw + 0.01;
      }
      k++;
    }
  }
  const sign = textSprite("📚 Docs", { bg: "#fffaf3", size: 30 });
  sign.position.set(0, H + 0.35, 0);
  g.add(sign);
  return g;
}

/** A red jukebox, facing +z: an arched cabinet with glowing tubes, a record window and a speaker grille. */
export function jukebox(): THREE.Group {
  const g = new THREE.Group();
  const red = toon("#d62828");
  const chrome = toon("#dfe4ec");
  g.add(mesh(roundedBox(1.3, 1.4, 0.7, 0.12), red, 0, 0.7, 0));
  g.add(mesh(roundedBox(1.38, 0.12, 0.76, 0.1), chrome, 0, 0.06, 0));
  const arch = mesh(new THREE.CylinderGeometry(0.65, 0.65, 0.7, 32, 1, false, -Math.PI / 2, Math.PI), red, 0, 1.4, 0);
  arch.rotation.x = Math.PI / 2;
  g.add(arch);
  // Light tubes round the arch, one inside the other.
  for (const [r, c, e] of [
    [0.58, "#ffd166", "#c98a00"],
    [0.49, "#4cc9f0", "#1b7fa3"],
  ] as const) {
    g.add(mesh(new THREE.TorusGeometry(r, 0.03, 8, 28, Math.PI), toon(c, { emissive: e }), 0, 1.4, 0.36, false));
    for (const s of [-1, 1]) g.add(mesh(cyl(0.03, 0.03, 0.85, 8), toon(c, { emissive: e }), s * r, 0.97, 0.36, false));
  }
  g.add(mesh(new THREE.CircleGeometry(0.4, 28, 0, Math.PI), toon("#2b1a3f"), 0, 1.4, 0.355, false));
  const record = mesh(cyl(0.24, 0.24, 0.015, 26).rotateX(Math.PI / 2), toon("#1b1d2e"), 0, 1.52, 0.37, false);
  g.add(record);
  g.add(mesh(cyl(0.08, 0.08, 0.018, 16).rotateX(Math.PI / 2), toon("#ff8a5b"), 0, 1.52, 0.372, false));
  g.add(mesh(roundedBox(0.86, 0.16, 0.08, 0.05), toon("#fff7e0", { emissive: "#7a5a20" }), 0, 1.24, 0.37, false));
  for (let i = 0; i < 7; i++) g.add(mesh(box(0.07, 0.07, 0.03), toon(["#ef476f", "#ffd166", "#06d6a0"][i % 3]), -0.33 + i * 0.11, 1.24, 0.42, false));
  for (let i = 0; i < 6; i++) g.add(mesh(roundedBox(0.78, 0.035, 0.05, 0.02), chrome, 0, 0.36 + i * 0.12, 0.36, false));
  return g;
}

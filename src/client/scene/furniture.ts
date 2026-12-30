import * as THREE from "three";
import { WALL_HEIGHT } from "../../shared/layout.js";
import { studio, surface, slab as board } from "./studio.js";
import { box, INK, lathe, mesh, roundedBox, smooth, textSprite, toon, tube } from "./toon.js";

/**
 * The office's furniture: sofas, armchairs, tables, lamps and plants are
 * studio models (see studio.ts); desk chairs, shelves, books, mugs and trees
 * are made here in code. One of each, used everywhere (the work floor, your
 * office, the kitchen, the floors upstairs, the west wing), so a better
 * chair is better in every room. Everything stands on y = 0 and faces +z
 * unless it says otherwise; it's all static, so it's drawn merged (see
 * mergeStatic) and a few more pieces cost next to nothing.
 */

export const PALETTE = {
  wall: "#f6f2ea",
  trim: "#a58460",
  ceiling: "#ece8e0",
  desk: "#f3f0ea",
  deskLeg: "#3b3a37",
  wood: "#b98a5c",
  woodDark: "#6b4a33",
  chairs: ["#4a4d4b", "#6d6a62", "#4b5b53", "#4a4d4b", "#7a6a58", "#46525f"],
  plant: "#5f8d57",
  plantDark: "#41693f",
  pot: "#b5694a",
  metal: "#9b9a95",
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

/** An office chair: a contoured seat and back, armrests, a gas lift and five feet on casters. `tall`: how high its back is. */
export function chair(color: string, tall = 0.6): THREE.Group {
  const g = new THREE.Group();
  const cloth = toon(color);
  const shell = toon(shade(color, 0.72));
  const dark = toon("#2b2a28");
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
  slab(0.56, tall, 0.05, Math.min(0.16, tall * 0.45), shell, tall / 2, 0.045);
  slab(0.52, tall - 0.04, 0.09, Math.min(0.16, tall * 0.4), cloth, tall / 2, 0);
  if (tall > 0.4) slab(0.4, 0.14, 0.06, 0.06, toon(shade(color, 1.18)), 0.16, -0.045);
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

/** A buttoned leather sofa about `w` wide (two side by side when it's long). */
export function sofa(w = 3.2): THREE.Group {
  const g = new THREE.Group();
  const n = Math.max(1, Math.round(w / 2));
  for (let i = 0; i < n; i++) g.add(studio("sofa_02", { x: (i - (n - 1) / 2) * (w / n), z: 0.06, scale: [(w / n / 1.81) * 0.99, 1.14, 1.14] }));
  return g;
}

/** An armchair: 0 oak and black leather, 1 a swivel lounge chair in tan. */
export function armchair(kind = 0): THREE.Group {
  const g = new THREE.Group();
  g.add(kind ? studio("mid_century_lounge_chair", { z: 0.05, scale: 0.92 }) : studio("modern_arm_chair_01", { z: 0.08, scale: 1.02 }));
  return g;
}

/** A leather footstool to sit on. */
export function pouf(): THREE.Group {
  const g = new THREE.Group();
  g.add(studio("Ottoman_01", { scale: [0.95, 0.76, 1.1] }));
  return g;
}

/** A round table `r` across and `h` high: a low one's marble on steel, a tall one's turned wood. */
export function roundTable(r: number, h: number): THREE.Group {
  const g = new THREE.Group();
  g.add(h < 0.6 ? studio("coffee_table_round_01", { scale: [r / 0.65, h / 0.49, r / 0.65] }) : studio("round_wooden_table_01", { scale: [r / 0.7, h, r / 0.7] }));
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

/** An aloe in a white pot. */
export function succulent(): THREE.Group {
  const g = new THREE.Group();
  g.add(studio("potted_plant_04", { scale: 0.95 }));
  return g;
}

const COVERS = ["#8c3f36", "#3e566b", "#c9a26b", "#4c6656", "#e4dccb", "#2f2f33"];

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

/** A sprung desk lamp, its shade out over the desk (toward +z). */
export function deskLamp(): THREE.Group {
  const g = new THREE.Group();
  g.add(studio("desk_lamp_arm_01", { y: 0.04, scale: 0.68, shadow: false }));
  return g;
}

/** A pinboard photo, sticky notes on the desk: small flat things that say someone works here. */
export function stickies(): THREE.Group {
  const g = new THREE.Group();
  ["#f0d97a", "#e8b6a0", "#cfd8a8"].forEach((c, i) => {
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
  r.addColorStop(0, "rgba(255,232,196,.28)");
  r.addColorStop(0.5, "rgba(255,224,180,.1)");
  r.addColorStop(1, "rgba(255,224,180,0)");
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
  lamp.add(mesh(cyl(0.008, 0.008, Math.max(0.05, drop - 0.8), 5), toon(INK), 0, drop - Math.max(0.05, drop - 0.8) / 2, 0, false));
  // Steel over opal glass; the model carries the last of its cord.
  lamp.add(studio("modern_ceiling_lamp_01", { y: -0.44, scale: [1.5, 1.3, 1.5], shadow: false }));
  lamp.add(mesh(new THREE.SphereGeometry(0.1, 12, 8), toon("#fff7e6", { emissive: "#ffe3b0" }), 0, -0.06, 0, false));
  // A halo below it.
  const halo = new THREE.Mesh(new THREE.CircleGeometry(0.62, 20).rotateX(Math.PI / 2), lightPool());
  halo.position.y = -0.18;
  lamp.add(halo);
  return lamp;
}

// ---------------------------------------------------------------------------
// Plants and trees
// ---------------------------------------------------------------------------

/** A potted floor plant: 0 a broad-leafed one, 1 and 2 a taller, bushy one. `scale` 1 is about a meter and a quarter. */
export function plant(kind: number, scale: number): THREE.Group {
  const g = new THREE.Group();
  g.add(kind === 0 ? studio("potted_plant_02", { scale: 1.45, x: 0.07, z: 0.1 }) : studio("potted_plant_01", { rotY: kind * 2.1, scale: 1.02 }));
  g.scale.setScalar(scale);
  return g;
}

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
    const m = mesh(puffGeometry(), toon(t > 0.7 ? "#7da468" : t > 0.25 ? PALETTE.plant : PALETTE.plantDark), x, y, z);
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
  const wood = surface("walnut_veneer", 0.9);
  const W = 1.7;
  const H = 2.3;
  const D = 0.42;
  for (const sx of [-1, 1]) g.add(mesh(board(0.06, H, D), wood, (sx * (W - 0.06)) / 2, H / 2, 0));
  g.add(mesh(box(W, H, 0.04), toon(PALETTE.woodDark), 0, H / 2, -D / 2 + 0.02, false));
  g.add(mesh(board(W + 0.04, 0.05, D + 0.03), wood, 0, H + 0.02, 0));
  g.add(mesh(box(W, 0.09, D - 0.04), toon(PALETTE.woodDark), 0, 0.045, 0));
  for (let s = 0; s < 5; s++) {
    const y = 0.09 + s * 0.51;
    if (s < 5) g.add(mesh(board(W - 0.1, 0.035, D - 0.02), wood, 0, y, 0, false));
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
  const red = toon("#7c2f2a");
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

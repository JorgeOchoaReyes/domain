import * as THREE from "three";
import { ATRIUM, DOOR_HEIGHT, FLOOR, MISSION, WALL_HEIGHT, WALL_T, WEST, WEST_DOORS, WEST_PASS, WEST_SPLIT_Z, WEST_WINDOWS, glassWalls } from "../../shared/layout.js";
import { LANES } from "../../shared/pipeline.js";
import type { Collider, LiveBoard } from "./office.js";
import { PALETTE, chair, foliage, leafGeometry, mug, pendant, plant, roundTable } from "./furniture.js";
import { INK, box, lathe, mesh, noOutline, roundedBox, textPlane, toon, tube } from "./toon.js";

/**
 * The west wing: Mission control (the pipeline on a wall-sized screen, a
 * table with the same thing standing on it as light, and a rocket fuelled by
 * how far along the goal is — it flies when the goal ships) and the atrium,
 * a glass room with a tree, a pond and café tables, the campus all round it.
 * Its solid walls and doors are built with everyone else's in rooms.ts.
 */
export interface WestWing {
  group: THREE.Group;
  mission: THREE.Group;
  atrium: THREE.Group;
  colliders: Collider[];
  /** The glass, which stops you but isn't furniture. */
  glass: Collider[];
  /** Stands in for the work floor, seen through the glass from far off (shown when it isn't drawn). */
  shut: THREE.Group;
  wall: LiveBoard;
  rocket: THREE.Group;
  /** How far along the goal is (0–1) and how many tasks are in each lane. */
  setPipeline(progress: number, lanes: readonly number[]): void;
  /** The goal shipped: the rocket flies. */
  launch(): void;
  update(dt: number, now: number): void;
}

const H = WALL_HEIGHT;
const T = WALL_T;
const NAVY = "#232a4d";

export function buildWestWing(): WestWing {
  const group = new THREE.Group();
  const mission = new THREE.Group();
  const atrium = new THREE.Group();
  group.add(mission, atrium);
  mission.userData.mergeCell = atrium.userData.mergeCell = 8;
  const colliders: Collider[] = [];
  const solid = (x: number, z: number, hw: number, hd: number) => colliders.push({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd });

  const control = buildMission(mission, solid);
  const ripple = buildAtrium(atrium, solid);
  buildGlass(atrium, mission);
  // From out on the lawn the work floor isn't drawn: its doors and windows into the wing show a warm lit wall instead.
  const shut = new THREE.Group();
  shut.userData.dynamic = true;
  for (const [z0, z1, y0, y1] of [
    ...Object.values(WEST_DOORS).map((d) => [d.z0, d.z1, 0, DOOR_HEIGHT] as const),
    ...WEST_WINDOWS.map((w) => [w.z0, w.z1, 0.9, 3.2] as const),
  ]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(z1 - z0, y1 - y0), new THREE.MeshBasicMaterial({ color: "#e9cfa6", side: THREE.DoubleSide }));
    m.rotation.y = -Math.PI / 2;
    m.position.set(FLOOR.minX - 0.04, (y0 + y1) / 2, (z0 + z1) / 2);
    shut.add(m);
  }
  group.add(shut);
  noOutline(group);

  return {
    group,
    mission,
    atrium,
    colliders,
    glass: glassWalls().map(({ minX, maxX, minZ, maxZ }) => ({ minX, maxX, minZ, maxZ })),
    shut,
    wall: control.wall,
    rocket: control.rocket,
    setPipeline: control.setPipeline,
    launch: control.launch,
    update(dt, now) {
      control.update(dt, now);
      ripple(now);
    },
  };
}

function plane(add: THREE.Group, minX: number, maxX: number, minZ: number, maxZ: number, y: number, mat: THREE.Material, down = false): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(maxX - minX, maxZ - minZ), mat);
  m.rotation.x = down ? Math.PI / 2 : -Math.PI / 2;
  m.position.set((minX + maxX) / 2, y, (minZ + maxZ) / 2);
  m.receiveShadow = !down;
  add.add(m);
  return m;
}

function texture(size: number, repeat: [number, number], draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  return t;
}
const mapped = (map: THREE.Texture) => new THREE.MeshToonMaterial({ map, gradientMap: toon("#fff").gradientMap });

// ---------------------------------------------------------------------------
// The glass
// ---------------------------------------------------------------------------

function buildGlass(atrium: THREE.Group, mission: THREE.Group): void {
  const wall = toon(PALETTE.wall);
  const white = toon("#ffffff");
  const pane = new THREE.MeshBasicMaterial({ color: "#dff4ff", transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide });
  pane.userData.outlineParameters = { visible: false };
  glassWalls().forEach((r, i) => {
    const outer = i < 2;
    const to = outer || r.minZ > WEST_SPLIT_Z ? atrium : mission;
    const w = r.maxX - r.minX;
    const d = r.maxZ - r.minZ;
    const cx = (r.minX + r.maxX) / 2;
    const cz = (r.minZ + r.maxZ) / 2;
    const alongX = w > d;
    to.add(mesh(box(w, r.sill, d), wall, cx, r.sill / 2, cz));
    to.add(mesh(box(w, H - r.head, d), wall, cx, (H + r.head) / 2, cz));
    // A ledge you could put a plant on, a head rail, and bars every couple of meters.
    const over = 0.12;
    to.add(mesh(alongX ? box(w, 0.07, d + over) : box(w + over, 0.07, d), white, cx, r.sill + 0.03, cz, false));
    to.add(mesh(alongX ? box(w, 0.1, 0.16) : box(0.16, 0.1, d), white, cx, r.head - 0.05, cz, false));
    const len = alongX ? w : d;
    const n = Math.max(1, Math.round(len / 2));
    for (let k = 0; k <= n; k++) {
      const u = -len / 2 + 0.05 + ((len - 0.1) * k) / n;
      to.add(mesh(box(0.1, r.head - r.sill, 0.1), white, alongX ? cx + u : cx, (r.head + r.sill) / 2, alongX ? cz : cz + u));
    }
    if (outer) to.add(mesh(alongX ? box(w, 0.07, 0.09) : box(0.09, 0.07, d), white, cx, 3.1, cz, false));
    const g = new THREE.Mesh(new THREE.PlaneGeometry(len, r.head - r.sill), pane);
    g.position.set(cx, (r.head + r.sill) / 2, cz);
    if (!alongX) g.rotation.y = Math.PI / 2;
    to.add(g);
  });
  // The atrium's roof: beams with glass between, open to the sky.
  const minX = WEST.minX - T;
  const maxX = WEST.maxX;
  const z0 = WEST_SPLIT_Z + T / 2;
  const z1 = WEST.maxZ + T;
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(maxX - minX, z1 - z0), pane);
  roof.rotation.x = Math.PI / 2;
  roof.position.set((minX + maxX) / 2, H + 0.1, (z0 + z1) / 2);
  atrium.add(roof);
  for (let i = 0; i <= 5; i++) atrium.add(mesh(box(0.14, 0.26, z1 - z0), white, minX + 0.07 + ((maxX - minX - 0.14) * i) / 5, H + 0.06, (z0 + z1) / 2));
  for (let i = 0; i <= 3; i++) atrium.add(mesh(box(maxX - minX, 0.16, 0.1), white, (minX + maxX) / 2, H + 0.08, z0 + 0.05 + ((z1 - z0 - 0.1) * i) / 3));
}

// ---------------------------------------------------------------------------
// Mission control
// ---------------------------------------------------------------------------

function buildMission(g: THREE.Group, solid: (x: number, z: number, hw: number, hd: number) => void) {
  const { minX, maxX, minZ } = WEST;
  const maxZ = WEST_SPLIT_Z - T / 2;
  // A dark carpet with a grid of thin lines, and a ceiling of stars.
  plane(g, minX, FLOOR.minX, minZ, WEST_SPLIT_Z, 0.002, mapped(texture(256, [(maxX - minX) / 2, (maxZ - minZ) / 2], (c) => {
    c.fillStyle = "#39427a";
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = "#343c70";
    c.fillRect(0, 0, 128, 128);
    c.fillRect(128, 128, 128, 128);
    c.strokeStyle = "rgba(120,190,255,.35)";
    c.lineWidth = 3;
    c.strokeRect(0, 0, 256, 256);
  })));
  plane(g, minX, maxX, minZ, maxZ, H, new THREE.MeshBasicMaterial({ map: texture(512, [2.2, 2.2], (c) => {
    c.fillStyle = "#1a2040";
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 70; i++) {
      c.fillStyle = i % 5 ? "rgba(200,220,255,.7)" : "#ffe9a8";
      c.beginPath();
      c.arc((i * 197 + 31) % 512, (i * 131 + 77) % 512, 1 + (i % 4) * 0.7, 0, Math.PI * 2);
      c.fill();
    }
  }) }), true);

  // Navy panels on the walls, with a line of light over them.
  const navy = toon(NAVY);
  const panel = toon("#2d3560");
  const light = toon("#6fe3ff", { emissive: "#2a9fc4" });
  const top = 4.7;
  const clad = (x0: number, z0: number, x1: number, z1: number, y0 = 0) => {
    const w = Math.max(0.03, x1 - x0);
    const d = Math.max(0.03, z1 - z0);
    g.add(mesh(box(w, top - y0, d), navy, (x0 + x1) / 2, (top + y0) / 2, (z0 + z1) / 2, false));
    g.add(mesh(box(Math.max(w, 0.06), 0.06, Math.max(d, 0.06)), light, (x0 + x1) / 2, top + 0.03, (z0 + z1) / 2, false));
    // Raised panels, one every two meters or so.
    const len = Math.max(w, d);
    const n = Math.floor(len / 2);
    if (y0 || n < 1) return;
    for (let i = 0; i < n; i++) {
      const u = -len / 2 + (len * (i + 0.5)) / n;
      const wide = len / n - 0.24;
      g.add(mesh(w > d ? box(wide, 3.6, 0.07) : box(0.07, 3.6, wide), panel, (x0 + x1) / 2 + (w > d ? u : 0), 2.3, (z0 + z1) / 2 + (w > d ? 0 : u), false));
    }
  };
  clad(minX, minZ + 0.015, maxX, minZ + 0.015);
  clad(minX + 0.015, minZ, minX + 0.015, maxZ);
  clad(minX, maxZ - 0.015, WEST_PASS.x0 - 0.06, maxZ - 0.015);
  clad(WEST_PASS.x1 + 0.06, maxZ - 0.015, maxX, maxZ - 0.015);
  const e = maxX - 0.015;
  const win = WEST_WINDOWS[0];
  clad(e, minZ, e, win.z0);
  clad(e, win.z0, e, win.z1, 3.2);
  clad(e, win.z1, e, WEST_DOORS.mission.z0 - 0.06);
  clad(e, WEST_DOORS.mission.z1 + 0.06, e, maxZ);

  // The pipeline, across the whole north wall.
  const W = MISSION.wall;
  const frame = mesh(roundedBox(W.width + 0.3, 0.14, W.height + 0.3, 0.12), toon("#0f1328"), W.x, W.y, W.z + 0.02, false);
  frame.rotation.x = Math.PI / 2;
  g.add(frame);
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = Math.round((2048 * W.height) / W.width);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(W.width, W.height), new THREE.MeshBasicMaterial({ map: tex }));
  face.position.set(W.x, W.y, W.z + 0.1);
  g.add(face);
  const label = textPlane("🛰 Mission control", { bg: "#ffd166", size: 64 });
  label.position.set(W.x, W.y + W.height / 2 + 0.45, W.z + 0.12);
  g.add(label);

  // The table: a dark drum with a lit rim, the lanes standing on it as columns of light.
  const t = MISSION.table;
  const table = new THREE.Group();
  table.position.set(t.x, 0, t.z);
  table.add(mesh(lathe([[0, 0], [0.75, 0], [0.8, 0.08], [0.62, 0.2], [0.58, 0.6], [t.r - 0.1, 0.78], [t.r, 0.82], [t.r, 0.9], [t.r - 0.06, 0.93], [0, 0.93]], 40), toon("#1b2142"), 0, 0, 0));
  table.add(mesh(new THREE.TorusGeometry(t.r + 0.005, 0.022, 6, 48).rotateX(Math.PI / 2), light, 0, 0.86, 0, false));
  table.add(mesh(new THREE.TorusGeometry(0.6, 0.018, 6, 40).rotateX(Math.PI / 2), light, 0, 0.4, 0, false));
  table.add(mesh(new THREE.RingGeometry(0.98, 1.02, 48).rotateX(-Math.PI / 2), light, 0, 0.937, 0, false));
  g.add(table);
  solid(t.x, t.z, t.r * 0.86, t.r * 0.86);
  const bars = LANES.map((l, i) => {
    const bar = mesh(roundedBox(0.2, 1, 0.2, 0.05), toon(l.color, { emissive: l.color, opacity: 0.82 }), t.x + (i - 2) * 0.33, 0, t.z, false);
    bar.userData.dynamic = true;
    g.add(bar);
    return { bar, h: 0.04, to: 0.04 };
  });
  const orbit = new THREE.Group();
  orbit.userData.dynamic = true;
  orbit.position.set(t.x, 1.25, t.z);
  orbit.add(mesh(new THREE.TorusGeometry(1.08, 0.012, 5, 56).rotateX(Math.PI / 2), light, 0, 0, 0, false));
  for (let i = 0; i < 3; i++) orbit.add(mesh(new THREE.SphereGeometry(0.045, 10, 8), toon("#ffffff", { emissive: "#9be7ff" }), Math.cos(i * 2.1) * 1.08, 0, Math.sin(i * 2.1) * 1.08, false));
  g.add(orbit);

  // Two consoles, sloping desks with their own little screens, and a chair at each.
  for (const [i, c] of MISSION.consoles.entries()) {
    const d = new THREE.Group();
    d.position.set(c.x, 0, c.z);
    d.add(mesh(roundedBox(1.9, 0.74, 0.62, 0.08), toon("#3b4578"), 0, 0.37, 0));
    const top = mesh(roundedBox(1.96, 0.07, 0.74, 0.06), toon("#5662a3"), 0, 0.79, 0.02);
    top.rotation.x = 0.12;
    d.add(top);
    for (let k = 0; k < 3; k++) {
      const s = mesh(roundedBox(0.56, 0.04, 0.38, 0.03), toon("#11152c"), (k - 1) * 0.62, 1.08, -0.2);
      s.rotation.x = Math.PI / 2 - 0.22;
      d.add(s);
      const glow = mesh(new THREE.PlaneGeometry(0.5, 0.32), toon(["#59d4ff", "#7cf29a", "#ffd166"][(k + i) % 3], { emissive: ["#1f7da0", "#2d8a4a", "#9a7420"][(k + i) % 3] }), (k - 1) * 0.62, 1.085, -0.172, false);
      glow.rotation.x = -0.22;
      d.add(glow);
      for (let b = 0; b < 4; b++) d.add(mesh(box(0.05, 0.025, 0.05), toon(["#ef476f", "#ffd166", "#06d6a0", "#8ecae6"][(b + k) % 4]), (k - 1) * 0.62 - 0.15 + b * 0.1, 0.835, 0.12, false));
    }
    const m = mug("#ff8a5b");
    m.position.set(0.86, 0.81, 0.18);
    d.add(m);
    g.add(d);
    solid(c.x, c.z, 0.95, 0.34);
    const ch = chair(i ? "#5bc0eb" : "#ff8a5b");
    ch.position.set(c.x + (i ? -0.25 : 0.25), 0, c.z + 0.95);
    ch.rotation.y = i ? 0.3 : -0.25;
    g.add(ch);
  }

  const { rocket, flame, fuel } = buildRocket(g);
  const R = MISSION.rocket;
  solid(R.x, R.z, R.r, R.r);

  let level = 0;
  let levelTo = 0;
  /** Seconds since it took off (Infinity: standing on its pad). */
  let flight = Infinity;
  return {
    wall: { canvas, texture: tex } satisfies LiveBoard,
    rocket,
    setPipeline(progress: number, lanes: readonly number[]) {
      levelTo = progress;
      bars.forEach((b, i) => (b.to = 0.04 + Math.min(1, (lanes[i] ?? 0) * 0.17)));
    },
    launch() {
      if (flight > FLIGHT) flight = 0;
    },
    update(dt: number, now: number) {
      const k = Math.min(1, dt * 3);
      level += (levelTo - level) * k;
      fuel.scale.y = Math.max(0.001, level);
      fuel.position.y = 0.35 + level * 1.15;
      for (const b of bars) {
        b.h += (b.to - b.h) * k;
        b.bar.scale.y = b.h;
        b.bar.position.y = 0.94 + b.h / 2;
      }
      orbit.rotation.y = now * 0.0004;
      orbit.position.y = 1.25 + Math.sin(now * 0.0012) * 0.05;
      if (flight <= FLIGHT) flight += dt;
      const f = flight;
      // It shakes, climbs to the ceiling, hangs there, and comes back down on its flame.
      const up = f > FLIGHT ? 0 : THREE.MathUtils.smootherstep(f, 0.9, 3.4) * (1 - THREE.MathUtils.smootherstep(f, 5, 7.8));
      const burning = f < FLIGHT - 0.2;
      const shake = burning ? Math.sin(now * 0.07) * 0.012 : 0;
      rocket.position.set(R.x + shake, 0.2 + up * 2.75, R.z);
      rocket.rotation.y = up * 1.2;
      flame.visible = burning;
      if (burning) flame.scale.set(1, (0.55 + up * 0.7) * (1 + Math.sin(now * 0.05) * 0.18), 1);
    },
  };
}
const FLIGHT = 8;

function buildRocket(g: THREE.Group): { rocket: THREE.Group; flame: THREE.Object3D; fuel: THREE.Mesh } {
  const R = MISSION.rocket;
  const steel = toon("#8d97b8");
  // The pad: a striped ring, a gantry, and the fuel gauge the goal fills.
  const pad = new THREE.Group();
  pad.position.set(R.x, 0, R.z);
  pad.add(mesh(lathe([[0, 0], [0.92, 0], [0.92, 0.12], [0.84, 0.16], [0, 0.16]], 32), toon("#4a5488"), 0, 0, 0));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const s = mesh(box(0.2, 0.012, 0.1), toon(i % 2 ? INK : "#ffd166"), Math.sin(a) * 0.72, 0.165, Math.cos(a) * 0.72, false);
    s.rotation.y = a;
    pad.add(s);
  }
  for (const z of [-0.16, 0.16]) pad.add(mesh(box(0.07, 3.0, 0.07), toon("#e76f51"), -0.8, 1.5, z));
  for (let i = 0; i < 7; i++) pad.add(mesh(box(0.05, 0.05, 0.36), toon("#e76f51"), -0.8, 0.35 + i * 0.42, 0, false));
  // The gauge stands beside it, toward the room.
  pad.add(mesh(lathe([[0, 0], [0.17, 0], [0.17, 0.3], [0.12, 0.34], [0, 0.34]], 18), steel, 0.98, 0, 0.62));
  pad.add(mesh(lathe([[0.12, 2.66], [0.17, 2.7], [0.1, 2.8], [0, 2.82]], 18), steel, 0.98, 0, 0.62));
  const tubeGlass = mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.34, 18, 1, true), toon("#cfefff", { opacity: 0.3 }), 0.98, 1.5, 0.62, false);
  pad.add(tubeGlass);
  const tag = textPlane("⛽ Goal fuel", { bg: "#fffaf3", size: 40 });
  tag.position.set(0.98, 3.05, 0.62);
  tag.rotation.y = 0.75;
  pad.add(tag);
  g.add(pad);
  const fuel = mesh(new THREE.CylinderGeometry(0.095, 0.095, 2.3, 16), toon("#7cf29a", { emissive: "#2d9d55" }), R.x + 0.98, 0.35, R.z + 0.62, false);
  fuel.userData.dynamic = true;
  g.add(fuel);

  const rocket = new THREE.Group();
  rocket.userData.dynamic = true;
  rocket.position.set(R.x, 0.2, R.z);
  rocket.add(mesh(lathe([[0, 0.42], [0.24, 0.42], [0.36, 0.7], [0.43, 1.15], [0.42, 1.65], [0.36, 2.02], [0.3, 2.22]], 28), toon("#fffaf3"), 0, 0, 0));
  rocket.add(mesh(lathe([[0.3, 2.22], [0.2, 2.48], [0.1, 2.68], [0, 2.78]], 28), toon("#ef476f"), 0, 0, 0));
  rocket.add(mesh(lathe([[0.435, 1.02], [0.45, 1.05], [0.45, 1.13], [0.435, 1.16]], 28), toon("#ef476f"), 0, 0, 0, false));
  rocket.add(mesh(lathe([[0.27, 0.2], [0.29, 0.22], [0.2, 0.42], [0, 0.44]], 22), toon("#59618c"), 0, 0, 0));
  // A porthole each side of the room it's seen from.
  for (const a of [0.8, 0.8 + Math.PI]) {
    const w = new THREE.Group();
    w.position.set(Math.sin(a) * 0.405, 1.6, Math.cos(a) * 0.405);
    w.rotation.y = a;
    w.add(mesh(new THREE.TorusGeometry(0.14, 0.035, 8, 22), steel, 0, 0, 0));
    w.add(mesh(new THREE.CircleGeometry(0.14, 20), toon("#59d4ff", { emissive: "#1f7da0" }), 0, 0, 0.01, false));
    rocket.add(w);
  }
  for (let i = 0; i < 3; i++) {
    const s = new THREE.Shape();
    s.moveTo(0, 0.95);
    s.quadraticCurveTo(0.36, 0.7, 0.4, 0.02);
    s.lineTo(0.26, 0.02);
    s.quadraticCurveTo(0.2, 0.32, -0.08, 0.42);
    s.closePath();
    const fin = new THREE.Group();
    fin.rotation.y = (i / 3) * Math.PI * 2 + 0.3;
    fin.add(mesh(new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 8 }).translate(0.32, 0, -0.025), toon("#118ab2"), 0, 0, 0));
    rocket.add(fin);
  }
  const flame = new THREE.Group();
  flame.position.y = 0.22;
  for (const [r, h, c, em] of [
    [0.22, 1.2, "#ff8a3d", "#d9480f"],
    [0.12, 0.8, "#fff3b0", "#ffb703"],
  ] as const) {
    flame.add(mesh(new THREE.ConeGeometry(r, h, 14).rotateX(Math.PI).translate(0, -h / 2, 0), toon(c, { emissive: em }), 0, 0, 0, false));
  }
  flame.visible = false;
  rocket.add(flame);
  g.add(rocket);
  return { rocket, flame, fuel };
}

// ---------------------------------------------------------------------------
// The atrium
// ---------------------------------------------------------------------------

function buildAtrium(g: THREE.Group, solid: (x: number, z: number, hw: number, hd: number) => void): (now: number) => void {
  // Pale stone flags, each a slightly different shade.
  plane(g, WEST.minX, FLOOR.minX, WEST_SPLIT_Z, WEST.maxZ, 0.002, mapped(texture(512, [(WEST.maxX - WEST.minX) / 4, (WEST.maxZ - WEST_SPLIT_Z) / 4], (c) => {
    c.fillStyle = "#cfc6b6";
    c.fillRect(0, 0, 512, 512);
    const shades = ["#ece5d8", "#e6decf", "#f0eadf", "#e2dacb"];
    for (let y = 0; y < 4; y++) for (let x = -1; x < 4; x++) {
      c.fillStyle = shades[(((x + 4) % 4) * 3 + y * 5) % 4];
      c.beginPath();
      c.roundRect(x * 128 + (y % 2) * 64 + 3, y * 128 + 3, 122, 122, 10);
      c.fill();
      if (x === 3 && y % 2) {
        c.beginPath();
        c.roundRect(-64 + 3, y * 128 + 3, 122, 122, 10);
        c.fill();
      }
    }
  })));

  // The tree, in a round planter with a bench built round it.
  const t = ATRIUM.tree;
  const tree = new THREE.Group();
  tree.position.set(t.x, 0, t.z);
  const stone = toon("#d9d2c5");
  tree.add(mesh(lathe([[0.98, 0], [1.08, 0], [1.08, 0.5], [1.12, 0.52], [1.12, 0.6], [0.94, 0.6], [0.94, 0.5]], 40), stone, 0, 0, 0));
  tree.add(mesh(new THREE.CircleGeometry(0.96, 32).rotateX(-Math.PI / 2), toon("#6b4226"), 0, 0.52, 0, false));
  const wood = toon(PALETTE.wood);
  for (const r of [1.2, 1.34, 1.48]) tree.add(mesh(lathe([[r - 0.055, 0.42], [r + 0.055, 0.42], [r + 0.055, 0.47], [r - 0.055, 0.47], [r - 0.055, 0.42]], 48), wood, 0, 0, 0));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const leg = mesh(box(0.06, 0.42, 0.34), toon(INK), Math.sin(a) * 1.33, 0.21, Math.cos(a) * 1.33, false);
    leg.rotation.y = a;
    tree.add(leg);
  }
  const bark = toon(PALETTE.woodDark);
  tree.add(mesh(tube([[0.05, 0.4, 0], [-0.06, 1.2, 0.05], [0.08, 2.1, -0.04], [0, 3.1, 0]], 0.17, 16, 10), bark, 0, 0, 0));
  tree.add(mesh(tube([[0.03, 1.9, 0], [0.5, 2.5, 0.25], [0.95, 3.1, 0.35]], 0.08, 10, 8), bark, 0, 0, 0));
  tree.add(mesh(tube([[0.02, 2.0, 0], [-0.45, 2.7, -0.3], [-0.85, 3.2, -0.5]], 0.075, 10, 8), bark, 0, 0, 0));
  foliage(tree, [
    [0, 3.9, 0, 1.15], [1.05, 3.5, 0.4, 0.85], [-0.95, 3.6, -0.55, 0.9], [0.25, 3.45, -1.0, 0.8], [-0.35, 3.4, 0.95, 0.82],
    [0.5, 4.6, 0.25, 0.8], [-0.45, 4.7, -0.2, 0.75], [0.05, 5.15, 0.05, 0.6], [1.45, 3.15, 0.5, 0.5], [-1.4, 3.2, -0.7, 0.52],
  ]);
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9 + 0.4;
    tree.add(mesh(new THREE.SphereGeometry(0.075, 10, 8), toon(["#ff8fab", "#ffd166", "#ffffff"][i % 3]), Math.sin(a) * 0.74, 0.58, Math.cos(a) * 0.74, false));
  }
  g.add(tree);
  solid(t.x, t.z, t.r, t.r);

  // The pond: a rim of stones, lily pads, reeds at the back.
  const p = ATRIUM.pond;
  const pond = new THREE.Group();
  pond.position.set(p.x, 0, p.z);
  const water = mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), toon("#4cc9f0"), 0, 0.1, 0, false);
  water.scale.set(p.rx - 0.08, 1, p.rz - 0.08);
  pond.add(water);
  const deep = mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), toon("#2ba8d8"), 0.05, 0.104, 0.03, false);
  deep.scale.set(p.rx * 0.62, 1, p.rz * 0.6);
  pond.add(deep);
  const pebble = new THREE.SphereGeometry(0.2, 10, 8);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const s = mesh(pebble, toon(["#c9c2b4", "#b5ae9f", "#ded7ca"][i % 3]), Math.cos(a) * p.rx * 0.97, 0.08, Math.sin(a) * p.rz * 0.97);
    s.scale.set(1.15 + (i % 3) * 0.12, 0.8 + (i % 2) * 0.2, 1);
    s.rotation.y = a * 3;
    pond.add(s);
  }
  for (const [x, z, r] of [[-0.5, 0.35, 0.2], [0.45, 0.5, 0.16], [-0.15, -0.35, 0.18], [0.75, -0.2, 0.15]]) {
    const pad = mesh(new THREE.CircleGeometry(r, 18, 0.3, Math.PI * 1.8).rotateX(-Math.PI / 2), toon("#5fb760"), x, 0.125, z, false);
    pad.rotation.y = x * 7;
    pond.add(pad);
  }
  pond.add(mesh(new THREE.SphereGeometry(0.075, 10, 8), toon("#ff9fc8"), -0.5, 0.17, 0.35, false));
  const reed = leafGeometry(1, 0.09, -0.05);
  for (let i = 0; i < 9; i++) {
    const r = mesh(reed, toon(i % 2 ? PALETTE.plant : PALETTE.plantDark), -p.rx * 0.95 - (i % 3) * 0.1, 0.05, -0.6 + i * 0.16);
    r.scale.setScalar(0.8 + (i % 4) * 0.13);
    r.rotation.set(-Math.PI / 2 + 0.12, i * 1.9, 0, "YXZ");
    pond.add(r);
  }
  const rings = [0, 1].map((i) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.4, depthWrite: false }));
    m.material.userData.outlineParameters = { visible: false };
    m.userData.dynamic = true;
    m.position.set(0.2, 0.115 + i * 0.001, 0.05);
    pond.add(m);
    return m;
  });
  g.add(pond);
  solid(p.x, p.z, p.rx * 0.95, p.rz * 0.95);

  // Café tables, a chair each side, and plants along the glass.
  ATRIUM.tables.forEach((a, i) => {
    const tb = roundTable(0.55, 0.76, "#fffaf3");
    tb.position.set(a.x, 0, a.z);
    const m = mug(i ? "#06d6a0" : "#ffd166");
    m.position.set(-0.25, 0.76, 0.1);
    tb.add(m);
    g.add(tb);
    solid(a.x, a.z, 0.5, 0.5);
    for (const s of [1, -1]) {
      const c = chair(i ? "#9bc53d" : "#ff8a5b");
      c.position.set(a.x, 0, a.z + s * 1.0);
      if (s < 0) c.rotation.y = Math.PI;
      g.add(c);
    }
    g.add(pendant(a.x, a.z, 2.8));
  });
  for (const [x, z, kind, k] of [
    [-31.4, 8.2, 1, 1.2], [-31.4, 3.75, 0, 1.4], [-27.4, 12.4, 2, 1.25], [-24.6, 12.45, 0, 1.15], [-22.6, 12.4, 1, 1.1], [-18.9, 3.85, 2, 1.25], [-18.95, 8.5, 0, 1.05],
  ] as const) {
    const pl = plant(kind, k);
    pl.position.set(x, 0, z);
    pl.rotation.y = x;
    g.add(pl);
    solid(x, z, 0.3 * k, 0.3 * k);
  }

  return (now) => {
    rings.forEach((r, i) => {
      const k = (now * 0.0002 + i * 0.5) % 1;
      r.scale.set(0.15 + k * 0.9, 1, 0.15 + k * 0.75);
      (r.material as THREE.MeshBasicMaterial).opacity = 0.45 * (1 - k);
    });
  };
}

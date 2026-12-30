import * as THREE from "three";
import {
  BUILDING,
  FLOOR,
  FOUNTAIN,
  FRONT_DOOR,
  HALL,
  KITCHEN,
  LOBBY,
  OFFICE_HALL_DOORS,
  PARTITIONS_X,
  PICNIC,
  PITCH,
  PLAZA,
  ROOM_DOORS,
  SIDEWALK,
  STANDUP,
  STREET,
  WALL_HEIGHT,
  WALL_T,
  WEST,
  WEST_DOORS,
  WEST_PASS,
  WEST_SPLIT_Z,
  WING_ROOMS_Z,
  WORLD_BOUNDS,
  wallRects,
  type Rect,
  DOOR_HEIGHT,
  FRONT_AWNING,
  FRONT_DOOR_HEIGHT,
  LOBBY_OPENING_HEIGHT,
} from "../../shared/layout.js";
import type { Collider, LiveBoard } from "./office.js";
import { PALETTE, pendant, plant, puffGeometry, mug, roundTable, sofa, succulent } from "./furniture.js";
import { flat, rug, slab, studio, surface } from "./studio.js";
import { box, DISPLAY, INK, lathe, mesh, noOutline, roundedBox, textPlane, toon, tube } from "./toon.js";

/**
 * Builds everything outside the open office: every wall of the building (from
 * the shared floor plan), the hallway and the wing's rooms — kitchen,
 * stand-up room and lobby (the game room is built in gameroom.ts) — the roof,
 * and the grounds round the building: plaza and fountain, the pitch, picnic
 * tables, trees, the street and its parked cars.
 */

export interface Rooms {
  group: THREE.Group;
  /** The areas, each its own group (walls and the roof are always drawn). */
  areas: Record<"hall" | "kitchen" | "standup" | "lobby" | "grounds", THREE.Group>;
  /** Walls (tall: true, one per wallRects() rect) plus furniture, trees, cars, etc. */
  colliders: Collider[];
  /** The stand-up room's big screen on its south wall, facing north (-z). */
  standupScreen: LiveBoard;
  /** The idea board on the stand-up room's east wall. */
  standupIdeas: LiveBoard;
  /** Per frame: the front doors slide open as you come near, the fountain plays. */
  update(dt: number, now: number, player: { x: number; z: number }): void;
}

type Add = (o: THREE.Object3D) => void;

let onFrontDoors: ((opening: boolean) => void) | null = null;
/** Hear the front doors: called as they start to open (true) or close (false). */
export function listenToFrontDoors(cb: (opening: boolean) => void): void {
  onFrontDoors = cb;
}

const H = WALL_HEIGHT;
const T = WALL_T;
const DOOR_H = DOOR_HEIGHT;

export function buildRooms(): Rooms {
  const group = new THREE.Group();
  const colliders: Collider[] = [];
  // Each area in its own group, so the world can skip drawing the ones you can't see.
  const areas = {
    hall: new THREE.Group(),
    kitchen: new THREE.Group(),
    standup: new THREE.Group(),
    lobby: new THREE.Group(),
    grounds: new THREE.Group(),
  };
  for (const g of Object.values(areas)) group.add(g);
  const into =
    (g: THREE.Group): Add =>
    (o) =>
      g.add(o);
  const add: Add = (o) => group.add(o);
  const solid = (x: number, z: number, hw: number, hd: number) =>
    colliders.push({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd });

  buildWalls(add, colliders);
  buildRoof(add);
  buildHall(into(areas.hall));
  buildKitchen(into(areas.kitchen), solid);
  const { screen: standupScreen, ideaBoard: standupIdeas } = buildStandup(into(areas.standup), solid);
  const door = buildLobby(into(areas.lobby), solid);
  const fountain = buildGrounds(into(areas.grounds), solid);

  noOutline(group);
  return {
    group,
    areas,
    colliders,
    standupScreen,
    standupIdeas,
    update(dt, now, player) {
      door(dt, player);
      fountain(now);
    },
  };
}

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

const gradientMap = () => toon("#fff").gradientMap;

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  return tex;
}

function mapped(tex: THREE.Texture): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ map: tex, gradientMap: gradientMap() });
}

/** A flat floor over a rect, at a hair above y = 0. */
function floor(add: Add, r: Rect, mat: THREE.Material, y = 0.002): THREE.Mesh {
  // (A real surface's texture is laid in metres; a drawn one is stretched to fit.)
  const real = (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial;
  const m = new THREE.Mesh(real ? flat(r.minX, r.minZ, r.maxX, r.maxZ) : new THREE.PlaneGeometry(r.maxX - r.minX, r.maxZ - r.minZ), mat);
  if (real) m.position.y = y;
  else {
    m.rotation.x = -Math.PI / 2;
    m.position.set((r.minX + r.maxX) / 2, y, (r.minZ + r.maxZ) / 2);
  }
  m.receiveShadow = true;
  add(m);
  return m;
}

let tileCanvas: HTMLCanvasElement | null = null;
/** Ceiling tiles, like the open office's. */
function ceiling(add: Add, r: Rect): void {
  if (!tileCanvas) {
    tileCanvas = document.createElement("canvas");
    tileCanvas.width = tileCanvas.height = 128;
    const g = tileCanvas.getContext("2d")!;
    g.fillStyle = PALETTE.ceiling;
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = "#dcd6ca";
    g.lineWidth = 3;
    g.strokeRect(2, 2, 124, 124);
  }
  const w = r.maxX - r.minX;
  const d = r.maxZ - r.minZ;
  const tex = new THREE.CanvasTexture(tileCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(w / 1.2, d / 1.2);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: tex }));
  m.rotation.x = Math.PI / 2;
  m.position.set((r.minX + r.maxX) / 2, H, (r.minZ + r.maxZ) / 2);
  add(m);
}

/** A framed live canvas: the group sits on a wall, its face toward the group's +z. */
function screenBoard(add: Add, s: { x: number; y: number; z: number; width: number; height: number }, rotY: number, label: string): LiveBoard {
  const g = new THREE.Group();
  g.position.set(s.x, s.y, s.z);
  g.rotation.y = rotY;
  const frame = mesh(roundedBox(s.width + 0.3, 0.12, s.height + 0.3, 0.1), toon("#1b1d2e"), 0, 0, 0, false);
  frame.rotation.x = Math.PI / 2;
  g.add(frame);
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = Math.round((1024 * s.height) / s.width);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(s.width, s.height), new THREE.MeshBasicMaterial({ map: texture }));
  face.position.z = 0.07;
  g.add(face);
  const tag = textPlane(label, { bg: "#fffaf3", size: 64 });
  tag.position.set(0, s.height / 2 + 0.42, 0.12);
  g.add(tag);
  add(g);
  return { canvas, texture };
}

/** A sign on a wall: a text plane whose face points along `rotY`. */
function sign(add: Add, text: string, x: number, y: number, z: number, rotY: number, size = 56, bg = "#fffaf3"): THREE.Mesh {
  const p = textPlane(text, { bg, size });
  p.position.set(x, y, z);
  p.rotation.y = rotY;
  add(p);
  return p;
}

// ---------------------------------------------------------------------------
// Walls, door frames, outside windows and the roof
// ---------------------------------------------------------------------------

function buildWalls(add: Add, colliders: Collider[]): void {
  const wallMat = toon(PALETTE.wall);
  const trimMat = toon(PALETTE.trim);
  for (const r of wallRects()) {
    const w = r.maxX - r.minX;
    const d = r.maxZ - r.minZ;
    const cx = (r.minX + r.maxX) / 2;
    const cz = (r.minZ + r.maxZ) / 2;
    add(mesh(box(w, H, d), wallMat, cx, H / 2, cz, false));
    colliders.push({ ...r, tall: true });
    // Baseboard and picture rail, standing proud of both faces.
    const alongX = w >= d;
    for (const [y, h] of [
      [0.07, 0.14],
      [3.6, 0.04],
    ]) {
      // Where two walls meet, their trims overlap in the corner: the ones along z
      // sit a hair lower and thinner so the two never share a face (no flicker).
      add(mesh(alongX ? box(w, h, d + 0.05) : box(w + 0.05, h - 0.006, d), trimMat, cx, alongX ? y : y - 0.002, cz, false));
    }
  }

  // Door frames, and the wall over each door.
  const doorway = (g: { x0: number; x1: number }, z: number, height = DOOR_H) => {
    const w = g.x1 - g.x0;
    const cx = (g.x0 + g.x1) / 2;
    // The wall over the door starts a little above the opening, inside the
    // trim: if both bottoms sat at the same height they'd flicker as you move.
    const lift = 0.05;
    add(mesh(box(w, H - height - lift, T), wallMat, cx, (H + height + lift) / 2, z, false));
    add(mesh(box(w + 0.24, 0.14, T + 0.14), trimMat, cx, height + 0.07, z, false));
    // The picture rail carries on over the door (the walls either side only have it up to the opening).
    if (height < 3.6 - 0.1) add(mesh(box(w, 0.04, T + 0.05), trimMat, cx, 3.6, z, false));
    for (const x of [g.x0, g.x1]) add(mesh(box(0.12, height, T + 0.14), trimMat, x, height / 2, z, false));
  };
  const officeWallZ = FLOOR.maxZ + T / 2;
  const hallWallZ = HALL.maxZ + T / 2;
  for (const g of OFFICE_HALL_DOORS) {
    doorway(g, officeWallZ);
    const cx = (g.x0 + g.x1) / 2;
    sign(add, "🚪 Hallway · Kitchen · Stand-up · Game room", cx, DOOR_H + 0.5, FLOOR.maxZ - 0.03, Math.PI, 40);
    sign(add, "🖥 Work floor", cx, DOOR_H + 0.5, FLOOR.maxZ + T + 0.03, 0, 48);
  }
  const roomSigns: Record<keyof typeof ROOM_DOORS, string> = {
    kitchen: "☕ Kitchen",
    standup: "☀️ Stand-up",
    lobby: "🛎 Lobby · Way out",
    game: "🕹 Game room",
  };
  for (const [id, g] of Object.entries(ROOM_DOORS) as [keyof typeof ROOM_DOORS, { x0: number; x1: number }][]) {
    doorway(g, hallWallZ, id === "lobby" ? LOBBY_OPENING_HEIGHT : DOOR_H);
    sign(add, roomSigns[id], (g.x0 + g.x1) / 2, (id === "lobby" ? LOBBY_OPENING_HEIGHT : DOOR_H) + 0.5, HALL.maxZ - 0.03, Math.PI, 56);
  }
  doorway(FRONT_DOOR, FRONT_DOOR.z, FRONT_DOOR_HEIGHT);
  // The west wing: a door each to Mission control and the atrium, and the opening between them.
  const westX = FLOOR.minX - T / 2;
  for (const [id, g] of Object.entries(WEST_DOORS) as [keyof typeof WEST_DOORS, { z0: number; z1: number }][]) {
    const w = g.z1 - g.z0;
    const cz = (g.z0 + g.z1) / 2;
    add(mesh(box(T, H - DOOR_H - 0.05, w), wallMat, westX, (H + DOOR_H + 0.05) / 2, cz, false));
    add(mesh(box(T + 0.14, 0.14, w + 0.24), trimMat, westX, DOOR_H + 0.07, cz, false));
    for (const z of [g.z0, g.z1]) add(mesh(box(T + 0.14, DOOR_H, 0.12), trimMat, westX, DOOR_H / 2, z, false));
    sign(add, id === "mission" ? "🛰 Mission control" : "🌿 Atrium", FLOOR.minX + 0.03, DOOR_H + 0.5, cz, Math.PI / 2, 52);
    sign(add, "🖥 Work floor", FLOOR.minX - T - 0.05, DOOR_H + 0.5, cz, -Math.PI / 2, 48);
  }
  doorway(WEST_PASS, WEST_SPLIT_Z, LOBBY_OPENING_HEIGHT);
  sign(add, "🌿 Atrium", (WEST_PASS.x0 + WEST_PASS.x1) / 2, LOBBY_OPENING_HEIGHT + 0.5, WEST_SPLIT_Z - T / 2 - 0.05, Math.PI, 48);
  sign(add, "🛰 Mission control", (WEST_PASS.x0 + WEST_PASS.x1) / 2, LOBBY_OPENING_HEIGHT + 0.5, WEST_SPLIT_Z + T / 2 + 0.03, 0, 48);

  buildOutsideWindows(add);
}

/** Decorative windows on the building's outside faces, so it isn't a blank box from the grounds. */
function buildOutsideWindows(add: Add): void {
  const slots: { x: number; z: number; rot: number }[] = [];
  const S = BUILDING.maxZ + T;
  const N = BUILDING.minZ - T;
  const W = BUILDING.minX - T;
  const E = BUILDING.maxX + T;
  for (const x of [-15.5, -12, -8.5, -5, -1.5, 7.5, 11, 14.5]) slots.push({ x, z: S, rot: 0 });
  for (const x of [-15, -10, -5, 0, 5, 12, 16]) slots.push({ x, z: N, rot: Math.PI });
  for (const z of [-10, -5, 0, 5, 10, 19, 24]) {
    // (The west wing covers the work floor's side.)
    if (z > WEST.maxZ) slots.push({ x: W, z, rot: -Math.PI / 2 });
    slots.push({ x: E, z, rot: Math.PI / 2 });
  }
  for (const x of [-29, -25, -21]) slots.push({ x, z: WEST.minZ - T, rot: Math.PI });
  for (const z of [-8, -4, 0]) slots.push({ x: WEST.minX - T, z, rot: -Math.PI / 2 });
  const rows = [2.3, 4.75];
  const count = slots.length * rows.length;
  const frames = new THREE.InstancedMesh(box(2.4, 1.8, 0.08), toon("#ffffff"), count);
  const panes = new THREE.InstancedMesh(box(2.12, 1.52, 0.06), toon("#9fd3f5"), count);
  const sills = new THREE.InstancedMesh(box(2.6, 0.12, 0.22), toon(PALETTE.trim), count);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  let i = 0;
  for (const s of slots) {
    q.setFromAxisAngle(up, s.rot);
    const nx = Math.sin(s.rot);
    const nz = Math.cos(s.rot);
    for (const y of rows) {
      m.compose(new THREE.Vector3(s.x + nx * 0.04, y, s.z + nz * 0.04), q, one);
      frames.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(s.x + nx * 0.09, y, s.z + nz * 0.09), q, one);
      panes.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(s.x + nx * 0.11, y - 0.95, s.z + nz * 0.11), q, one);
      sills.setMatrixAt(i, m);
      i++;
    }
  }
  for (const im of [frames, panes, sills]) add(im);
}

function buildRoof(add: Add): void {
  const minX = BUILDING.minX - T;
  const maxX = BUILDING.maxX + T;
  const minZ = BUILDING.minZ - T;
  const maxZ = BUILDING.maxZ + T;
  const w = maxX - minX;
  const d = maxZ - minZ;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  add(mesh(box(w + 0.2, 0.3, d + 0.2), toon("#9aa3b2"), cx, H + 0.05 + 0.15, cz, false));
  // A fascia round the top edge hides the seam between the walls and the roof.
  const fascia = toon(PALETTE.trim);
  add(mesh(box(w + 0.4, 0.7, 0.2), fascia, cx, H + 0.05, minZ - 0.1, false));
  add(mesh(box(w + 0.4, 0.7, 0.2), fascia, cx, H + 0.05, maxZ + 0.1, false));
  add(mesh(box(0.2, 0.7, d + 0.4), fascia, minX - 0.1, H + 0.05, cz, false));
  add(mesh(box(0.2, 0.7, d + 0.4), fascia, maxX + 0.1, H + 0.05, cz, false));
  // The west wing's: solid over Mission control, a rim round the atrium's glass.
  const wx0 = WEST.minX - T;
  const wx1 = minX - 0.2;
  const wz0 = WEST.minZ - T;
  const wz1 = WEST.maxZ + T;
  add(mesh(box(wx1 - wx0 + 0.1, 0.3, WEST_SPLIT_Z + T / 2 - wz0 + 0.1), toon("#9aa3b2"), (wx0 + wx1) / 2 - 0.05, H + 0.2, (wz0 + WEST_SPLIT_Z + T / 2) / 2 - 0.05, false));
  add(mesh(box(wx1 - wx0 + 0.2, 0.7, 0.2), fascia, (wx0 + wx1) / 2 - 0.1, H + 0.05, wz0 - 0.1, false));
  add(mesh(box(wx1 - wx0 + 0.2, 0.7, 0.2), fascia, (wx0 + wx1) / 2 - 0.1, H + 0.05, wz1 + 0.1, false));
  add(mesh(box(0.2, 0.7, wz1 - wz0 + 0.4), fascia, wx0 - 0.1, H + 0.05, (wz0 + wz1) / 2, false));
  // A dish on Mission control.
  add(mesh(new THREE.CylinderGeometry(0.09, 0.14, 1.1, 8), toon("#9aa3b2"), -27, H + 0.9, -6));
  const dish = mesh(new THREE.SphereGeometry(1.1, 22, 8, 0, Math.PI * 2, 0, 1.05), new THREE.MeshToonMaterial({ color: "#eef1f6", gradientMap: gradientMap(), side: THREE.DoubleSide }), -27, H + 2.2, -6);
  dish.rotation.set(Math.PI - 0.75, 0.5, 0);
  add(dish);
  // Air handlers on the roof.
  const unit = toon("#c9ced8");
  for (const [x, z] of [
    [-8, -4],
    [6, 2],
    [-2, 20],
  ]) {
    add(mesh(roundedBox(2.4, 1.2, 1.6, 0.1), unit, x, H + 0.95, z));
    add(mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.1, 16), toon("#3d405b"), x + 0.5, H + 1.6, z, false));
  }
}

// ---------------------------------------------------------------------------
// The hallway
// ---------------------------------------------------------------------------

function buildHall(add: Add): void {
  floor(add, { minX: HALL.minX, maxX: HALL.maxX, minZ: FLOOR.maxZ, maxZ: WING_ROOMS_Z }, surface("herringbone_parquet", 2.6, { roughness: 0.55, tint: "#f3e3cf" }));
  // A runner down the middle.
  const midZ = (HALL.minZ + HALL.maxZ) / 2;
  add(rug((HALL.minX + HALL.maxX) / 2, midZ, (HALL.maxX - HALL.minX) / 2 - 1, 0.8, "#6f7f72", { square: true, y: 0.006 }));
  ceiling(add, HALL);

  // Framed posters on both walls.
  const posters: [string, string, string][] = [
    ["🚀", "SHIP IT", "#c4573a"],
    ["🧪", "STAY CURIOUS", "#3e566b"],
    ["🐛", "SQUASH BUGS", "#6f7f4a"],
    ["🎯", "ONE GOAL", "#8c3f36"],
    ["☕", "REFUEL", "#c08a3a"],
    ["🤝", "REVIEW KINDLY", "#4c6656"],
    ["🎮", "PLAY HARD", "#2f2f33"],
  ];
  const spots: [number, number, number][] = [
    [-16, HALL.minZ + 0.03, 0],
    [-6.5, HALL.minZ + 0.03, 0],
    [8, HALL.minZ + 0.03, 0],
    [14, HALL.minZ + 0.03, 0],
    [-10.5, HALL.maxZ - 0.03, Math.PI],
    [-1.6, HALL.maxZ - 0.03, Math.PI],
    [16, HALL.maxZ - 0.03, Math.PI],
  ];
  const frameMat = toon(PALETTE.woodDark);
  spots.forEach(([x, z, rot], i) => {
    const [icon, text, color] = posters[i % posters.length];
    const tex = canvasTexture(240, 320, (g) => {
      // A two-color print: a cream sheet, one ink.
      g.fillStyle = "#f3ecdd";
      g.fillRect(0, 0, 240, 320);
      g.fillStyle = color;
      g.fillRect(16, 16, 208, 222);
      g.fillStyle = "#f3ecdd";
      g.font = `120px ${DISPLAY}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(icon, 120, 132);
      g.fillStyle = color;
      g.font = `800 26px ${DISPLAY}`;
      g.fillText(text, 120, 278);
    });
    const p = new THREE.Group();
    p.position.set(x, 1.9, z);
    p.rotation.y = rot;
    p.add(mesh(box(1.1, 1.42, 0.05), frameMat, 0, 0, 0.02, false));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 1.28), new THREE.MeshBasicMaterial({ map: tex }));
    face.position.z = 0.05;
    p.add(face);
    add(p);
  });

  for (const x of [-17.4, 17.4]) {
    const p = plant(1, 1.1);
    p.position.set(x, 0, midZ);
    add(p);
  }
  for (const x of [-14, -6, 2, 10]) add(pendant(x, midZ, 2.4));
}

// ---------------------------------------------------------------------------
// The kitchen
// ---------------------------------------------------------------------------

function buildKitchen(add: Add, solid: (x: number, z: number, hw: number, hd: number) => void): void {
  const room: Rect = { minX: BUILDING.minX, maxX: PARTITIONS_X[0], minZ: WING_ROOMS_Z, maxZ: BUILDING.maxZ };
  floor(add, room, surface("marble_01", 2.4, { roughness: 0.35, bump: 0.25, tint: "#f4efe6" }));
  ceiling(add, { ...room, maxX: room.maxX - T / 2 });

  // The counter along the west wall, the fridge at its south end: green cabinets with brass
  // pulls under a marble top, tiles behind it, an oak shelf over it, the stove set in.
  const c = KITCHEN.counter;
  const TOP = 0.93;
  const fridgeZ0 = KITCHEN.fridge.z - 0.55;
  const cx = (c.minX + c.maxX) / 2;
  const deep = c.maxX - c.minX;
  const units = 10;
  const wide = (fridgeZ0 - c.minZ) / units;
  const STOVE = 1;
  const green = toon("#4a5d50");
  const greenLight = toon("#55695b");
  const brass = toon("#b08d57");
  const marble = surface("marble_01", 1.6, { roughness: 0.3, bump: 0.2 });
  for (let i = 0; i < units; i++) {
    const z = c.minZ + wide * (i + 0.5);
    if (i === STOVE) {
      add(studio("electric_stove", { x: cx, z, rotY: Math.PI / 2, scale: [(wide / 0.5) * 0.96, TOP / 0.86, 0.95] }));
      continue;
    }
    add(mesh(box(deep - 0.08, TOP - 0.14, wide - 0.004), green, cx - 0.04, 0.1 + (TOP - 0.14) / 2, z));
    add(mesh(box(deep - 0.16, 0.1, wide), toon("#2e2d2a"), cx - 0.08, 0.05, z, false));
    // A drawer over a door, or three drawers.
    const fronts: [number, number][] = i % 3 === 2 ? [[0.25, 0.26], [0.52, 0.24], [0.77, 0.2]] : [[0.38, 0.52], [0.77, 0.2]];
    for (const [y, h] of fronts) {
      add(mesh(box(0.02, h, wide - 0.03), greenLight, c.maxX - 0.07, y, z, false));
      add(mesh(box(0.02, 0.014, 0.16), brass, c.maxX - 0.045, y + h / 2 - 0.05, z, false));
    }
  }
  const tops: [number, number][] = [[c.minZ, c.minZ + wide * STOVE], [c.minZ + wide * (STOVE + 1), fridgeZ0]];
  for (const [z0, z1] of tops) add(mesh(slab(deep + 0.02, 0.04, z1 - z0), marble, cx, TOP - 0.02, (z0 + z1) / 2));
  add(mesh(slab(0.02, 0.62, fridgeZ0 - c.minZ), marble, c.minX + 0.01, TOP + 0.31, (c.minZ + fridgeZ0) / 2, false));
  // The sink, under a bent brass tap.
  const sinkZ = c.minZ + wide * 2.5;
  add(mesh(box(0.42, 0.012, 0.6), toon("#8b8d8f"), cx + 0.02, TOP + 0.002, sinkZ, false));
  add(mesh(box(0.36, 0.006, 0.54), toon("#5c5e60"), cx + 0.02, TOP + 0.008, sinkZ, false));
  add(mesh(tube([[0, 0, 0], [0, 0.26, 0], [0.08, 0.34, 0], [0.17, 0.3, 0], [0.18, 0.24, 0]], 0.013, 14, 8), brass, c.minX + 0.12, TOP, sinkZ, false));
  // The hood, and the shelf with what a kitchen collects.
  const hoodZ = c.minZ + wide * (STOVE + 0.5);
  add(mesh(box(0.5, 0.1, wide), toon("#b9bab8"), c.minX + 0.26, 1.82, hoodZ));
  add(mesh(box(0.28, 1.6, 0.3), toon("#c6c7c4"), c.minX + 0.15, 2.65, hoodZ, false));
  const oak = surface("oak_veneer_01", 1.1);
  const shelfZ0 = c.minZ + wide * (STOVE + 1) + 0.15;
  for (const y of [1.78, 2.2]) {
    add(mesh(slab(0.26, 0.035, fridgeZ0 - shelfZ0 - 0.1), oak, c.minX + 0.14, y, (shelfZ0 + fridgeZ0 - 0.1) / 2));
    for (let z = shelfZ0 + 0.2; z < fridgeZ0 - 0.2; z += 1.25) add(mesh(box(0.2, 0.16, 0.02), brass, c.minX + 0.11, y - 0.09, z, false));
  }
  const jars = [toon("#d8cdb8"), toon("#8c6b4c"), toon("#e9e4d8"), toon("#5c6b5f"), toon("#a8604a")];
  for (let i = 0; i < 17; i++) {
    const z = shelfZ0 + 0.25 + i * ((fridgeZ0 - shelfZ0 - 0.6) / 17);
    const upper = i % 2;
    const y = (upper ? 2.2 : 1.78) + 0.018;
    if (i % 5 === 3) {
      const s = succulent();
      s.position.set(c.minX + 0.14, y, z);
      add(s);
    } else if (i % 4 === 1) {
      // Bowls, stacked.
      for (let k = 0; k < 3; k++) add(mesh(lathe([[0, 0], [0.05, 0], [0.1, 0.05], [0.094, 0.05], [0, 0.012]], 18), jars[(i + k) % 3], c.minX + 0.14, y + k * 0.028, z, false));
    } else {
      const h = 0.14 + (i % 3) * 0.035;
      add(mesh(lathe([[0, 0], [0.055, 0], [0.06, 0.01], [0.06, h - 0.02], [0.045, h], [0, h]], 16), jars[i % jars.length], c.minX + 0.14, y, z, false));
      add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.022, 14), brass, c.minX + 0.14, y + h + 0.01, z, false));
    }
  }
  // The fridge: brushed steel, two doors.
  const fr = KITCHEN.fridge;
  add(mesh(roundedBox(0.72, 1.92, 0.98, 0.03), toon("#a9aba9"), fr.x, 0.96, fr.z));
  for (const [y, h] of [[0.42, 0.72], [1.36, 1.08]] as const) {
    add(mesh(roundedBox(0.03, h, 0.94, 0.012), toon("#c3c5c2"), fr.x + 0.37, y, fr.z, false));
    add(mesh(box(0.03, h * 0.5, 0.022), toon("#6f716f"), fr.x + 0.415, y, fr.z - 0.36, false));
  }
  solid(cx, (c.minZ + c.maxZ) / 2, (c.maxX - c.minX) / 2, (c.maxZ - c.minZ) / 2);

  // The coffee machine: red and chrome, a cup under the spout.
  const cm = new THREE.Group();
  cm.position.set(KITCHEN.coffee.x + 0.05, 0.93, KITCHEN.coffee.z);
  cm.rotation.y = Math.PI / 2; // front faces +x, into the room
  cm.add(mesh(roundedBox(0.62, 0.72, 0.5, 0.05), toon("#2f2f2e"), 0, 0.36, -0.05));
  cm.add(mesh(roundedBox(0.66, 0.1, 0.54, 0.05), toon("#c9ced8"), 0, 0.77, -0.05));
  cm.add(mesh(box(0.44, 0.06, 0.3), toon("#c9ced8"), 0, 0.03, 0.2, false));
  cm.add(mesh(box(0.12, 0.12, 0.12), toon(PALETTE.metal), 0, 0.5, 0.24, false));
  cm.add(mesh(new THREE.CircleGeometry(0.07, 14), toon("#1b1d2e", { emissive: "#06d6a0" }), -0.18, 0.6, 0.205, false));
  const cup = new THREE.Group();
  cup.position.set(0, 0.06, 0.24);
  cup.add(mesh(new THREE.CylinderGeometry(0.07, 0.055, 0.14, 12), toon("#ffffff"), 0, 0.07, 0));
  cup.add(mesh(new THREE.CircleGeometry(0.062, 12).rotateX(-Math.PI / 2), toon("#6f4518"), 0, 0.135, 0, false));
  cm.add(cup);
  add(cm);
  sign(add, "☕ Coffee", KITCHEN.coffee.x + 0.15, 1.95, KITCHEN.coffee.z, Math.PI / 2, 48, "#fbf8f1");

  // Two round tables with leather chairs (the south side's clear: a laptop goes there).
  KITCHEN.tables.forEach((t, ti) => {
    const tb = roundTable(0.72, 0.78);
    tb.position.set(t.x, 0, t.z);
    const s = succulent();
    s.position.set(-0.05, 0.78, -0.1);
    tb.add(s);
    for (const [dx, dz] of ti ? [[0.42, -0.1], [-0.4, 0.05]] : [[-0.42, 0.02]]) {
      const m = mug(ti ? "#e9e4d8" : "#4c6656");
      m.position.set(dx, 0.78, dz);
      tb.add(m);
    }
    add(tb);
    for (const a of [0, 1, 2, 3]) {
      const turn = (a * Math.PI) / 2;
      add(studio("dining_chair_02", { x: t.x + Math.sin(turn) * 1.02, z: t.z + Math.cos(turn) * 1.02, rotY: turn + Math.PI, scale: [1.08, 0.98, 1] }));
    }
    solid(t.x, t.z, 1.3, 1.3);
    add(pendant(t.x, t.z, 2.9));
  });

  // Water cooler by the door.
  const wc = new THREE.Group();
  wc.position.set(PARTITIONS_X[0] - T / 2 - 0.4, 0, 18.0);
  wc.add(mesh(roundedBox(0.4, 1.0, 0.4, 0.05), toon("#f4f1ea"), 0, 0.5, 0));
  wc.add(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.48, 14), toon("#8ecae6", { opacity: 0.75 }), 0, 1.24, 0));
  wc.add(mesh(box(0.06, 0.08, 0.06), toon("#5bc0eb"), -0.21, 0.75, 0, false));
  add(wc);
  solid(wc.position.x, wc.position.z, 0.25, 0.25);

  // The menu board on the east wall.
  const menu = canvasTexture(512, 384, (g) => {
    g.fillStyle = "#2c2b28";
    g.fillRect(0, 0, 512, 384);
    g.fillStyle = "#fff";
    g.textAlign = "center";
    g.font = `900 44px ${DISPLAY}`;
    g.fillText("Today's menu", 256, 64);
    g.textAlign = "left";
    g.font = `700 32px ${DISPLAY}`;
    ["☕  Free coffee (speed boost!)", "🍩  Donuts", "🥗  Big salad", "🍕  Pizza Friday"].forEach((l, i) => g.fillText(l, 40, 140 + i * 58));
  });
  const mb = new THREE.Group();
  mb.position.set(PARTITIONS_X[0] - T / 2 - 0.03, 2.1, 23.5);
  mb.rotation.y = -Math.PI / 2;
  mb.add(mesh(box(2.1, 1.6, 0.05), toon(PALETTE.woodDark), 0, 0, 0, false));
  const mf = new THREE.Mesh(new THREE.PlaneGeometry(1.95, 1.45), new THREE.MeshBasicMaterial({ map: menu }));
  mf.position.z = 0.03;
  mb.add(mf);
  add(mb);

  const p = plant(0, 1.2);
  p.position.set(PARTITIONS_X[0] - 0.6, 0, BUILDING.maxZ - 0.6);
  add(p);
  solid(p.position.x, p.position.z, 0.35, 0.35);
}

// ---------------------------------------------------------------------------
// The stand-up room
// ---------------------------------------------------------------------------

function buildStandup(add: Add, solid: (x: number, z: number, hw: number, hd: number) => void): { screen: LiveBoard; ideaBoard: LiveBoard } {
  const room: Rect = { minX: PARTITIONS_X[0], maxX: PARTITIONS_X[1], minZ: WING_ROOMS_Z, maxZ: BUILDING.maxZ };
  floor(add, room, surface("laminate_floor_02", 2.4, { roughness: 0.6 }));
  ceiling(add, { ...room, minX: room.minX + T / 2, maxX: room.maxX - T / 2 });

  const screen = screenBoard(add, STANDUP.screen, Math.PI, "☀️ Stand-up");
  const g = screen.canvas.getContext("2d")!;
  g.fillStyle = "#1b1d2e";
  g.fillRect(0, 0, screen.canvas.width, screen.canvas.height);
  g.fillStyle = "#ffd166";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `900 72px ${DISPLAY}`;
  g.fillText("☀️ Stand-up", screen.canvas.width / 2, screen.canvas.height / 2 - 30);
  g.fillStyle = "#c9ced8";
  g.font = `700 36px ${DISPLAY}`;
  g.fillText("Set the goal and the tone for the session", screen.canvas.width / 2, screen.canvas.height / 2 + 40);
  screen.texture.needsUpdate = true;

  // The circle you stand in.
  const c = STANDUP.circle;
  add(rug(c.x, c.z, c.r, c.r, "#b98a4e"));
  // Footprints round the edge, where people stand.
  const foot = new THREE.MeshBasicMaterial({ color: "#8a6233" });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const f = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), foot);
    f.rotation.x = -Math.PI / 2;
    f.position.set(c.x + Math.sin(a) * (c.r - 0.45), 0.02, c.z + Math.cos(a) * (c.r - 0.45));
    add(f);
  }

  // Tall standing tables at the sides.
  for (const x of [room.minX + 1.0, room.maxX - 1.0]) {
    add(mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 20), toon(PALETTE.wood), x, 1.08, 19.8));
    add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.06, 8), toon(INK), x, 0.53, 19.8));
    add(mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 16), toon(INK), x, 0.015, 19.8, false));
    solid(x, 19.8, 0.45, 0.45);
  }

  // A sticky-note wall on the west partition.
  const corkX = room.minX + T / 2 + 0.04;
  const cork = mesh(box(0.05, 1.8, 6.4), toon("#b98f66"), corkX, 1.8, 23.2, false);
  add(cork);
  const noteColors = ["#f0d97a", "#e8b6a0", "#b9cdd0", "#cfd8a8", "#efe6d0"];
  const notes = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.28, 0.28), new THREE.MeshBasicMaterial({ color: "#ffffff" }), 48);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 48; i++) {
    const row = Math.floor(i / 12);
    const k = i % 12;
    q.setFromEuler(new THREE.Euler(0, Math.PI / 2, (rnd() - 0.5) * 0.3));
    m.compose(new THREE.Vector3(corkX + 0.03, 1.15 + row * 0.42 + (rnd() - 0.5) * 0.06, 20.4 + k * 0.5 + (rnd() - 0.5) * 0.08), q, new THREE.Vector3(1, 1, 1));
    notes.setMatrixAt(i, m);
    notes.setColorAt(i, col.set(noteColors[Math.floor(rnd() * noteColors.length)]));
  }
  add(notes);

  // The idea board on the east partition (drawn by paintIdeaBoard).
  const ideas = document.createElement("canvas");
  ideas.width = 1024;
  ideas.height = Math.round((1024 * 1.6) / 2.75);
  const wbTex = new THREE.CanvasTexture(ideas);
  wbTex.colorSpace = THREE.SRGBColorSpace;
  wbTex.anisotropy = 8;
  const wb = new THREE.Group();
  wb.position.set(room.maxX - T / 2 - 0.04, 1.85, STANDUP.circle.z);
  wb.rotation.y = -Math.PI / 2;
  wb.add(mesh(box(2.9, 1.75, 0.06), toon("#c9ced8"), 0, 0, 0, false));
  const wf = new THREE.Mesh(new THREE.PlaneGeometry(2.75, 1.6), new THREE.MeshBasicMaterial({ map: wbTex }));
  wf.position.z = 0.035;
  const wbTag = textPlane("💡 Idea board", { bg: "#fffaf3", size: 44 });
  wbTag.position.set(0, 1.12, 0.05);
  wb.add(wbTag);
  wb.add(wf);
  add(wb);
  const ideaBoard: LiveBoard = { canvas: ideas, texture: wbTex, faces: [wf] };

  for (const x of [room.minX + 0.7, room.maxX - 0.7]) {
    const p = plant(2, 1.1);
    p.position.set(x, 0, BUILDING.maxZ - 0.6);
    add(p);
    solid(x, BUILDING.maxZ - 0.6, 0.35, 0.35);
  }
  add(pendant(c.x - 1.6, c.z, 2.6));
  add(pendant(c.x + 1.6, c.z, 2.6));
  return { screen, ideaBoard };
}

// ---------------------------------------------------------------------------
// The lobby and the front doors
// ---------------------------------------------------------------------------

function buildLobby(add: Add, solid: (x: number, z: number, hw: number, hd: number) => void): (dt: number, p: { x: number; z: number }) => void {
  const room: Rect = { minX: PARTITIONS_X[1], maxX: PARTITIONS_X[2], minZ: WING_ROOMS_Z, maxZ: BUILDING.maxZ + T };
  floor(add, room, surface("marble_01", 2.4, { roughness: 0.35, bump: 0.25, tint: "#f4efe6" }));
  ceiling(add, { minX: room.minX + T / 2, maxX: room.maxX - T / 2, minZ: WING_ROOMS_Z, maxZ: BUILDING.maxZ });

  // Reception desk, long along z on the west side.
  const d = LOBBY.desk;
  const desk = new THREE.Group();
  desk.position.set(d.x, 0, d.z);
  desk.add(mesh(slab(0.8, 1.05, d.length), surface("walnut_veneer", 1.1, { roughness: 0.45 }), 0, 0.525, 0));
  desk.add(mesh(slab(0.95, 0.05, d.length + 0.1), surface("marble_01", 1.6, { roughness: 0.3, bump: 0.2 }), 0, 1.085, 0));
  desk.add(mesh(box(0.02, 0.02, d.length - 0.3), toon("#b08d57"), 0.41, 0.72, 0, false));
  // Monitor and a bell.
  desk.add(mesh(box(0.05, 0.36, 0.55), toon("#1b1d2e"), -0.2, 1.35, -0.4));
  desk.add(mesh(box(0.04, 0.12, 0.04), toon(INK), -0.2, 1.15, -0.4, false));
  desk.add(mesh(new THREE.SphereGeometry(0.08, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon("#ffd166"), 0.2, 1.11, 0.6));
  add(desk);
  solid(d.x, d.z, 0.48, d.length / 2 + 0.05);

  // The company sign behind the desk.
  sign(add, "🏢 domain", room.minX + T / 2 + 0.03, 3.2, d.z, Math.PI / 2, 110, "#fbf8f1");
  sign(add, "Make work fun — without faking it", room.minX + T / 2 + 0.03, 2.35, d.z, Math.PI / 2, 34);

  // A couch on the east side, facing west.
  const c = LOBBY.couch;
  const couch = sofa(2.1);
  couch.position.set(c.x, 0, c.z);
  couch.rotation.y = -Math.PI / 2;
  add(couch);
  add(rug(c.x - 1.1, c.z, 1.15, 1.7, "#a9604a"));
  solid(c.x, c.z, 0.47, 1.12);

  for (const [x, z, k] of [
    [room.minX + 0.6, BUILDING.maxZ - 0.6, 1],
    [room.maxX - 0.6, BUILDING.maxZ - 0.6, 2],
    [room.maxX - 0.55, 21.6, 0],
  ] as const) {
    const p = plant(k, 1.15);
    p.position.set(x, 0, z);
    add(p);
    solid(x, z, 0.35, 0.35);
  }

  // Welcome mat inside the doors.
  const matTex = canvasTexture(256, 128, (g) => {
    g.fillStyle = "#3f3a33";
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = "#c9b48f";
    g.lineWidth = 6;
    g.strokeRect(10, 10, 236, 108);
    g.fillStyle = "#c9b48f";
    g.font = `700 40px ${DISPLAY}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("WELCOME", 128, 66);
  });
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(2, 1), new THREE.MeshBasicMaterial({ map: matTex }));
  mat.rotation.x = -Math.PI / 2;
  mat.rotation.z = Math.PI; // reads from inside, walking in
  mat.position.set((FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2, 0.01, BUILDING.maxZ - 0.7);
  add(mat);
  add(pendant((room.minX + room.maxX) / 2, 22.5, 2.4));

  // Sliding glass doors.
  const glass = toon("#bfe3ff", { opacity: 0.4 });
  const edge = toon("#9aa3b2");
  const half = (FRONT_DOOR.x1 - FRONT_DOOR.x0) / 2;
  const cx = (FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2;
  const panel = () => {
    const g = new THREE.Group();
    g.add(mesh(box(half, 2.55, 0.05), glass, 0, 1.3, 0, false));
    g.add(mesh(box(half, 0.08, 0.08), edge, 0, 2.58, 0, false));
    g.add(mesh(box(half, 0.08, 0.08), edge, 0, 0.04, 0, false));
    g.add(mesh(box(0.06, 2.6, 0.08), edge, half / 2 - 0.03, 1.3, 0, false));
    g.add(mesh(box(0.06, 2.6, 0.08), edge, -half / 2 + 0.03, 1.3, 0, false));
    g.position.z = FRONT_DOOR.z;
    g.userData.dynamic = true;
    add(g);
    return g;
  };
  const left = panel();
  const right = panel();
  let open = 0;
  const place = () => {
    left.position.x = cx - half / 2 - open * (half - 0.08);
    right.position.x = cx + half / 2 + open * (half - 0.08);
  };
  place();
  let wasNear = false;
  return (dt, p) => {
    const near = Math.hypot(p.x - cx, p.z - FRONT_DOOR.z) < 3.2;
    if (near !== wasNear) {
      wasNear = near;
      onFrontDoors?.(near);
    }
    open += ((near ? 1 : 0) - open) * Math.min(1, dt * 6);
    place();
  };
}

// ---------------------------------------------------------------------------
// The grounds
// ---------------------------------------------------------------------------

function buildGrounds(add: Add, solid: (x: number, z: number, hw: number, hd: number) => void): (now: number) => void {
  // Grass to the horizon.
  const grass = new THREE.Mesh(flat(-240, -227, 240, 253), surface("grass_ground", 5, { tint: "#7d9354", roughness: 1, bump: 0.8 }));
  grass.position.y = -0.02;
  grass.receiveShadow = true;
  add(grass);

  // The plaza out front, a path to the street, and a round plaza for the fountain.
  const paving = surface("marble_01", 3, { roughness: 0.85, tint: "#d3d2ce" });
  floor(add, PLAZA, paving, 0.004);
  const path = { minX: FOUNTAIN.x - 1.3, maxX: FOUNTAIN.x + 1.3, minZ: PLAZA.maxZ, maxZ: SIDEWALK.minZ };
  floor(add, path, paving, 0.004);
  const round = new THREE.Mesh(new THREE.CircleGeometry(FOUNTAIN.r + 1.9, 40), toon("#dcd6cc"));
  round.rotation.x = -Math.PI / 2;
  round.position.set(FOUNTAIN.x, 0.006, FOUNTAIN.z);
  round.receiveShadow = true;
  add(round);

  // The fountain.
  const f = new THREE.Group();
  f.position.set(FOUNTAIN.x, 0, FOUNTAIN.z);
  const stoneMat = toon("#c8c3b8");
  f.add(mesh(new THREE.CylinderGeometry(FOUNTAIN.r, FOUNTAIN.r + 0.1, 0.55, 32, 1, true), stoneMat, 0, 0.275, 0));
  f.add(mesh(new THREE.TorusGeometry(FOUNTAIN.r, 0.12, 6, 32).rotateX(Math.PI / 2), stoneMat, 0, 0.55, 0));
  const water = new THREE.Mesh(new THREE.CircleGeometry(FOUNTAIN.r - 0.05, 32), toon("#7fa3a8"));
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.42;
  f.add(water);
  f.add(mesh(new THREE.CylinderGeometry(0.22, 0.32, 1.3, 14), stoneMat, 0, 0.9, 0));
  f.add(mesh(new THREE.CylinderGeometry(0.9, 0.35, 0.25, 20), stoneMat, 0, 1.6, 0));
  const top = new THREE.Mesh(new THREE.CircleGeometry(0.8, 20), toon("#a3bfc2"));
  top.rotation.x = -Math.PI / 2;
  top.position.y = 1.72;
  f.add(top);
  const spout = mesh(new THREE.ConeGeometry(0.16, 0.9, 10, 1, true), toon("#bfe3ff", { opacity: 0.7 }), 0, 2.15, 0, false);
  f.add(spout);
  const ripples: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const r = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 32), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.5 }));
    r.rotation.x = -Math.PI / 2;
    r.position.y = 0.43;
    f.add(r);
    ripples.push(r);
  }
  add(f);
  solid(FOUNTAIN.x, FOUNTAIN.z, FOUNTAIN.r + 0.05, FOUNTAIN.r + 0.05);

  // Sidewalk, curb and street.
  const wb = WORLD_BOUNDS;
  floor(add, { minX: wb.minX - 6, maxX: wb.maxX + 6, minZ: SIDEWALK.minZ, maxZ: SIDEWALK.maxZ }, toon("#e3ddd2"), 0.008);
  add(mesh(box(wb.maxX - wb.minX + 12, 0.12, 0.2), toon("#c4bcae"), 0, 0.06, SIDEWALK.maxZ, false));
  floor(add, { minX: wb.minX - 6, maxX: wb.maxX + 6, minZ: STREET.minZ, maxZ: STREET.maxZ }, toon("#4a4a49"), 0.005);
  const laneZ = (STREET.minZ + STREET.maxZ) / 2;
  const dashCount = Math.floor((wb.maxX - wb.minX + 12) / 3);
  const dashes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.6, 0.18).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#ffd166" }), dashCount);
  const m = new THREE.Matrix4();
  for (let i = 0; i < dashCount; i++) {
    m.makeTranslation(wb.minX - 6 + 1.5 + i * 3, 0.012, laneZ);
    dashes.setMatrixAt(i, m);
  }
  add(dashes);

  // The parked cars are in cars.ts (you can drive them).

  // The pitch: lighter grass, lines, and a goal at each end.
  const pw = PITCH.maxX - PITCH.minX;
  const pd = PITCH.maxZ - PITCH.minZ;
  const pitchTex = canvasTexture(1024, Math.round((1024 * pd) / pw), (g) => {
    const W = g.canvas.width;
    const Hh = g.canvas.height;
    for (let i = 0; i < 12; i++) {
      g.fillStyle = i % 2 ? "#86a15c" : "#93ad68";
      g.fillRect((i * W) / 12, 0, W / 12 + 1, Hh);
    }
    g.strokeStyle = "#ffffff";
    g.lineWidth = 8;
    g.strokeRect(10, 10, W - 20, Hh - 20);
    g.beginPath();
    g.moveTo(W / 2, 10);
    g.lineTo(W / 2, Hh - 10);
    g.stroke();
    g.beginPath();
    g.arc(W / 2, Hh / 2, Hh * 0.18, 0, Math.PI * 2);
    g.stroke();
    const bw = W * 0.14;
    const bh = Hh * 0.5;
    g.strokeRect(10, (Hh - bh) / 2, bw, bh);
    g.strokeRect(W - 10 - bw, (Hh - bh) / 2, bw, bh);
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.arc(W / 2, Hh / 2, 8, 0, Math.PI * 2);
    g.fill();
  });
  floor(add, PITCH, mapped(pitchTex), 0.006);
  const netTex = canvasTexture(128, 128, (g) => {
    g.clearRect(0, 0, 128, 128);
    g.strokeStyle = "#ffffff";
    g.lineWidth = 3;
    for (let i = 0; i <= 128; i += 16) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, 128);
      g.moveTo(0, i);
      g.lineTo(128, i);
      g.stroke();
    }
  }, [3, 2]);
  const netMat = new THREE.MeshBasicMaterial({ map: netTex, transparent: true, alphaTest: 0.1, side: THREE.DoubleSide });
  const postMat = toon("#ffffff");
  const midZ = (PITCH.minZ + PITCH.maxZ) / 2;
  const gw = PITCH.goalWidth;
  const GH = 1.8;
  const GD = 1.2;
  for (const [lineX, out] of [
    [PITCH.minX, -1],
    [PITCH.maxX, 1],
  ] as const) {
    const backX = lineX + out * GD;
    for (const z of [midZ - gw / 2, midZ + gw / 2]) {
      add(mesh(new THREE.CylinderGeometry(0.07, 0.07, GH, 8), postMat, lineX, GH / 2, z));
      solid(lineX, z, 0.1, 0.1);
      // Side nets.
      const side = new THREE.Mesh(new THREE.PlaneGeometry(GD, GH), netMat);
      side.position.set(lineX + (out * GD) / 2, GH / 2, z);
      add(side);
      colliders(lineX + (out * GD) / 2, z, GD / 2, 0.06);
    }
    const bar = mesh(new THREE.CylinderGeometry(0.07, 0.07, gw, 8), postMat, lineX, GH, midZ);
    bar.rotation.x = Math.PI / 2;
    add(bar);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(gw, GH), netMat);
    back.rotation.y = Math.PI / 2;
    back.position.set(backX, GH / 2, midZ);
    add(back);
    colliders(backX, midZ, 0.08, gw / 2);
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(GD, gw), netMat);
    roof.rotation.x = Math.PI / 2;
    roof.position.set(lineX + (out * GD) / 2, GH, midZ);
    add(roof);
  }
  function colliders(x: number, z: number, hw: number, hd: number) {
    solid(x, z, hw, hd);
  }

  // Picnic tables, one with a parasol.
  const wood = toon(PALETTE.wood);
  PICNIC.forEach((p, i) => {
    const t = new THREE.Group();
    t.position.set(p.x, 0, p.z);
    t.add(mesh(box(1.9, 0.08, 0.85), wood, 0, 0.76, 0));
    for (const s of [-1, 1]) {
      t.add(mesh(box(1.9, 0.06, 0.3), wood, 0, 0.44, s * 0.7));
      t.add(mesh(box(0.08, 0.76, 1.6), toon(PALETTE.woodDark), s * 0.75, 0.38, 0, false));
    }
    if (i === 1) {
      t.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 6), toon(INK), 0, 1.15, 0, false));
      t.add(mesh(new THREE.ConeGeometry(1.4, 0.5, 8), toon("#ef476f"), 0, 2.4, 0));
    }
    add(t);
    solid(p.x, p.z, 1.0, 0.9);
  });

  // Benches round the plaza and the fountain.
  const bench = (x: number, z: number, rot: number) => {
    const b = new THREE.Group();
    b.position.set(x, 0, z);
    b.rotation.y = rot;
    b.add(mesh(box(1.8, 0.07, 0.5), wood, 0, 0.45, 0));
    b.add(mesh(box(1.8, 0.4, 0.06), wood, 0, 0.75, 0.24));
    for (const s of [-1, 1]) b.add(mesh(box(0.08, 0.45, 0.5), toon(INK), s * 0.8, 0.22, 0, false));
    add(b);
    const across = Math.abs(Math.sin(rot)) > 0.5;
    solid(x, z, across ? 0.32 : 0.95, across ? 0.95 : 0.32);
  };
  bench(PLAZA.minX + 0.8, 34, Math.PI / 2);
  bench(PLAZA.maxX - 0.8, 34, -Math.PI / 2);
  bench(FOUNTAIN.x - FOUNTAIN.r - 1.5, FOUNTAIN.z, Math.PI / 2);
  bench(FOUNTAIN.x + FOUNTAIN.r + 1.5, FOUNTAIN.z, -Math.PI / 2);
  bench(PITCH.minX + pw / 2 - 4, PITCH.maxZ + 1.0, Math.PI);
  bench(PITCH.minX + pw / 2 + 4, PITCH.maxZ + 1.0, Math.PI);

  // Lamp posts along the sidewalk and at the plaza's corners.
  const lampPole = new THREE.CylinderGeometry(0.07, 0.1, 3.6, 8);
  const lampHead = new THREE.SphereGeometry(0.26, 12, 10);
  const poleMat = toon("#3d405b");
  const glowMat = toon("#fff7d6", { emissive: "#ffe08a" });
  const lamps: [number, number][] = [
    [PLAZA.minX + 0.3, PLAZA.maxZ - 0.3],
    [PLAZA.maxX - 0.3, PLAZA.maxZ - 0.3],
    [PLAZA.minX + 0.3, PLAZA.minZ + 1.5],
    [PLAZA.maxX - 0.3, PLAZA.minZ + 1.5],
  ];
  for (let x = -36; x <= 36; x += 12) lamps.push([x, SIDEWALK.minZ + 0.4]);
  for (const [x, z] of lamps) {
    add(mesh(lampPole, poleMat, x, 1.8, z));
    add(mesh(lampHead, glowMat, x, 3.7, z, false));
    solid(x, z, 0.15, 0.15);
  }

  // Flower beds along the front of the building, either side of the plaza.
  const soil = toon("#8a5a3b");
  const petals = ["#ef476f", "#ffd166", "#ff8fab", "#e0c3fc", "#ffffff"];
  const beds: [number, number][] = [
    [BUILDING.minX + 0.5, PLAZA.minX - 0.6],
    [PLAZA.maxX + 0.6, BUILDING.maxX - 0.5],
  ];
  const bedZ = BUILDING.maxZ + T + 0.6;
  let flowerCount = 0;
  for (const [x0, x1] of beds) flowerCount += Math.floor((x1 - x0) / 0.45);
  const flowers = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 8, 6), toonPlain(), flowerCount);
  const fc = new THREE.Color();
  let fi = 0;
  for (const [x0, x1] of beds) {
    add(mesh(box(x1 - x0, 0.22, 0.9), soil, (x0 + x1) / 2, 0.11, bedZ));
    add(mesh(box(x1 - x0 + 0.1, 0.26, 0.08), toon(PALETTE.trim), (x0 + x1) / 2, 0.13, bedZ + 0.47, false));
    solid((x0 + x1) / 2, bedZ, (x1 - x0) / 2, 0.45);
    for (let x = x0 + 0.25; x < x1 - 0.2 && fi < flowerCount; x += 0.45) {
      m.makeTranslation(x, 0.32 + (fi % 3) * 0.04, bedZ + ((fi % 2) - 0.5) * 0.4);
      flowers.setMatrixAt(fi, m);
      flowers.setColorAt(fi, fc.set(petals[fi % petals.length]));
      fi++;
    }
  }
  flowers.count = fi;
  add(flowers);

  // Trees all round, kept off the plaza, paths, pitch and street.
  const trees: [number, number][] = [
    [-36, -22], [-26, -28], [-16, -21], [-6, -27], [24, -22], [34, -27], [-31, -33], [0, -33], [29, -33], [-40, -12],
    [-37, -4], [-38, 4], [-37, 17], [-24, 20], [-38, 25], [-28, 28],
    [24, -10], [25, 7], [33, 14], [24, 22], [38, 26], [40, -12], [29, 29],
    [-8, 34], [-9, 44], [14, 33], [15, 47], [34, 34], [38, 46], [-41, 40], [-8, 48.5], [12, 41], [30, 48], [-41, 30],
  ];
  const trunkGeo = new THREE.LatheGeometry([[0.42, -0.9], [0.27, -0.7], [0.2, -0.2], [0.17, 0.9]].map(([r, y]) => new THREE.Vector2(r, y)), 10);
  const trunks = new THREE.InstancedMesh(trunkGeo, toon(PALETTE.woodDark), trees.length);
  const canopyGeo = puffGeometry(1);
  const canopyMats = [toon("#5fb760"), toon("#3f8f45"), toon("#7cc96b")];
  const canopies = canopyMats.map((mat) => new THREE.InstancedMesh(canopyGeo, mat, trees.length * 3));
  const counts = [0, 0, 0];
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const s = new THREE.Vector3();
  trees.forEach(([x, z], i) => {
    const k = 0.85 + ((i * 37) % 10) / 20;
    m.compose(v.set(x, 0.9 * k, z), q.identity(), s.set(k, k, k));
    trunks.setMatrixAt(i, m);
    const puffs: [number, number, number, number][] = [
      [0, 2.6, 0, 1.35],
      [0.6, 2.2, 0.3, 0.95],
      [-0.5, 2.3, -0.3, 1.0],
      [0.1, 3.35, -0.1, 0.85],
      [-0.1, 2.15, 0.65, 0.8],
      [0.45, 2.85, -0.55, 0.75],
    ];
    puffs.forEach(([px, py, pz, r], j) => {
      // Darker underneath, lighter on top, where the sun gets it.
      const which = py > 3 ? 2 : py < 2.35 ? 1 : 0;
      const im = canopies[which];
      if (counts[which] >= trees.length * 3) return;
      m.compose(v.set(x + px * k, py * k, z + pz * k), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i + j * 1.7), s.set(r * k, r * k * 0.88, r * k));
      im.setMatrixAt(counts[which]++, m);
    });
    solid(x, z, 0.35 * k, 0.35 * k);
  });
  canopies.forEach((im, i) => {
    im.count = counts[i];
    im.castShadow = true;
    add(im);
  });
  trunks.castShadow = true;
  add(trunks);

  // A hedge round the grounds and a fence beyond the street.
  const hedgeMat = toon("#4f9d4f");
  const hedge = (x: number, z: number, w: number, d: number) => {
    add(mesh(roundedBox(w, 1.1, d, 0.3), hedgeMat, x, 0.55, z));
    solid(x, z, w / 2, d / 2);
  };
  const hedgeEndZ = SIDEWALK.minZ - 0.4;
  hedge((wb.minX + wb.maxX) / 2, wb.minZ + 0.4, wb.maxX - wb.minX, 0.8);
  hedge(wb.minX + 0.4, (wb.minZ + hedgeEndZ) / 2, 0.8, hedgeEndZ - wb.minZ);
  hedge(wb.maxX - 0.4, (wb.minZ + hedgeEndZ) / 2, 0.8, hedgeEndZ - wb.minZ);
  const fenceZ = wb.maxZ - 0.3;
  const postCount = Math.floor((wb.maxX - wb.minX) / 2) + 1;
  const posts = new THREE.InstancedMesh(box(0.14, 1.1, 0.14), toon("#ffffff"), postCount);
  for (let i = 0; i < postCount; i++) {
    m.makeTranslation(wb.minX + i * 2, 0.55, fenceZ);
    posts.setMatrixAt(i, m);
  }
  add(posts);
  for (const y of [0.45, 0.9]) add(mesh(box(wb.maxX - wb.minX, 0.1, 0.06), toon("#ffffff"), (wb.minX + wb.maxX) / 2, y, fenceZ, false));
  colliders((wb.minX + wb.maxX) / 2, fenceZ, (wb.maxX - wb.minX) / 2, 0.1);

  // The building's name over the front doors, outside.
  sign(add, "🏢 domain HQ", (FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2, 4.6, BUILDING.maxZ + T + 0.05, 0, 120, "#fbf8f1");
  // An awning over the doors.
  const aw = FRONT_AWNING;
  add(mesh(box(aw.maxX - aw.minX, aw.thick, aw.maxZ - aw.minZ), toon("#ff8a5b"), (aw.minX + aw.maxX) / 2, aw.y, (aw.minZ + aw.maxZ) / 2));

  return (now) => {
    const t = now / 1000;
    spout.scale.set(1 + Math.sin(t * 7) * 0.08, 1 + Math.sin(t * 5) * 0.12, 1 + Math.cos(t * 7) * 0.08);
    ripples.forEach((r, i) => {
      const k = (t * 0.45 + i * 0.5) % 1;
      const sc = 0.8 + k * 1.3;
      r.scale.set(sc, sc, 1);
      (r.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - k);
    });
  };
}

/** A white toon material for instanced meshes colored per instance. */
function toonPlain(): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ color: "#ffffff", gradientMap: gradientMap() });
}

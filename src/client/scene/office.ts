import * as THREE from "three";
import {
  BOARDS,
  CLUSTER_X,
  DESKS,
  CUBICLE,
  DESK_SIZE,
  cubiclePanels,
  ELEVATOR,
  FLOOR,
  GONG,
  LOUNGE,
  MONITOR_CHAIR,
  MONITOR_WALL,
  OFFICE_ARMCHAIRS,
  MY_OFFICE,
  OFFICE_DOOR,
  PLANTS,
  REVIEW_BOARD,
  REVIEW_DESK,
  SCREEN,
  TV,
  WALL_HEIGHT,
  WHITEBOARD,
  WINDOWS,
  myOfficeWalls,
  type DeskDef,
} from "../../shared/layout.js";
import { box, INK, lathe, mesh, noOutline, roundedBox, textPlane, textSprite, toon, tube } from "./toon.js";
import { PALETTE, armchair, bookshelf, books, chair, deskLamp, jukebox, mug, pendant, pendantAt, plant, pouf, roundTable, sofa, stickies, succulent } from "./furniture.js";

import { flat, rug, slab, studio, surface } from "./studio.js";
export { PALETTE, bookshelf, chair, jukebox, pendant, pendantAt, plant } from "./furniture.js";

/**
 * Builds the office: the planked floor and tiled ceiling, the walls with their
 * trim and windows, the boards along the north wall, the elevator and gong,
 * the desk pods, the lounge round the TV, your office (walled, with the monitor wall), the loft
 * over it and the stairs up, plants, lamps and the odd knick-knack.
 *
 * It returns the scene graph plus what the world needs to keep alive: the
 * canvases of the live boards and the TV, each desk's anchors, and the boxes
 * you bump into.
 */

/** An axis-aligned box on the floor you can't walk through. */
export interface Collider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Full-height (a wall): the camera stops short of it. */
  tall?: boolean;
}

/** A board whose face is a canvas the world repaints. */
export interface LiveBoard {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  /** The meshes showing it (for pointing at it in VR). */
  faces?: THREE.Mesh[];
}

/** How high a worker sits. */
export const SEAT_Y = 0.46;

/** What a desk gives the world: where its laptop, worker and "+" go. */
export interface DeskView {
  def: DeskDef;
  group: THREE.Group;
  laptopAnchor: THREE.Object3D;
  seatAnchor: THREE.Object3D;
  vacancy: THREE.Group;
  /** Who sits here while nobody's hired for it (put there by the world). */
  colleague?: THREE.Group;
  /** Where the worker's name goes, by the cubicle's doorway (see setNameplate). */
  plate: THREE.Group;
}

export interface Office {
  group: THREE.Group;
  colliders: Collider[];
  desks: Map<string, DeskView>;
  boards: { workers: LiveBoard; line: LiveBoard; goals: LiveBoard };
  /** The gong's disc, which swings when a task ships. */
  gong: THREE.Object3D;
  tv: LiveBoard;
  /** The presentation screen in your office. */
  screen: LiveBoard;
  /** The review whiteboard in your office. */
  reviewBoard: LiveBoard;
  /** The monitor wall in your office: every worker's terminal. */
  monitorWall: LiveBoard;
  /** The whiteboard on wheels: an idea board. */
  ideaBoard: LiveBoard;
}

export function buildOffice(): Office {
  const group = new THREE.Group();
  const colliders: Collider[] = [];
  const add = (o: THREE.Object3D) => group.add(o);
  const solid = (x: number, z: number, hw: number, hd: number) =>
    colliders.push({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd });

  buildShell(add);

  // --- desks ----------------------------------------------------------------
  const desks = new Map<string, DeskView>();
  /** Panels already up: neighbours share theirs. */
  const panels = new Set<string>();
  DESKS.forEach((def, i) => {
    const view = buildDesk(def, i);
    colliders.push(...buildCubicle(view, i, panels));
    desks.set(def.id, view);
    add(view.group);
    solid(def.x, def.z, DESK_SIZE.width / 2, DESK_SIZE.depth / 2);
  });
  // A rug under each cluster, and lamps over each pod.
  CLUSTER_X.forEach((cx, i) => {
    add(rug(cx, 0, 3.4, 6.7, i === 0 ? "#b9ab98" : "#8f9a8e", { square: true }));
    for (const z of [-4, 4]) for (const dx of [-1.1, 1.1]) add(pendant(cx + dx, z, 2.1));
  });

  // --- boards along the north wall -------------------------------------------
  const boards = {
    workers: liveBoard(add, BOARDS.workers, PALETTE.wood),
    line: liveBoard(add, BOARDS.line, PALETTE.wood),
    goals: liveBoard(add, BOARDS.goals, PALETTE.wood),
  };

  // --- elevator and gong -------------------------------------------------------
  buildElevator(add);
  solid(ELEVATOR.x, FLOOR.minZ + ELEVATOR.depth / 2, ELEVATOR.width / 2, ELEVATOR.depth / 2);
  const gong = buildGong(add);
  solid(GONG.x, GONG.z, 0.95, 0.3);

  // --- lounge round the TV -------------------------------------------------------
  const tv = buildTv(add);
  buildLounge(add);
  solid(LOUNGE.couch.x, LOUNGE.couch.z, 0.55, 2.15);
  solid(LOUNGE.table.x, LOUNGE.table.z, 0.5, 0.5);
  for (const p of LOUNGE.poufs) solid(p.x, p.z, 0.45, 0.45);
  const juke = jukebox();
  juke.position.set(FLOOR.maxX - 0.45, 0, -7.2);
  juke.rotation.y = -Math.PI / 2;
  add(juke);
  solid(FLOOR.maxX - 0.45, -7.2, 0.45, 0.7);
  add(pendant(LOUNGE.table.x, LOUNGE.table.z, 2.4));

  // --- your office --------------------------------------------------------------
  const { screen, reviewBoard, monitorWall } = buildMyOffice(add);
  for (const r of myOfficeWalls()) colliders.push({ ...r, tall: true });
  solid(REVIEW_DESK.x, REVIEW_DESK.z, 1.3, 0.55);
  solid(16.6, MY_OFFICE.minZ + 0.5, 0.75, 0.38);

  // --- odds and ends ----------------------------------------------------------------
  const ideaBoard = buildWhiteboard(add);
  solid(WHITEBOARD.x, WHITEBOARD.z, WHITEBOARD.width / 2 + 0.2, 0.25);
  const shelf = bookshelf();
  shelf.position.set(-6.5, 0, FLOOR.maxZ - 0.22);
  shelf.rotation.y = Math.PI;
  add(shelf);
  solid(-6.5, FLOOR.maxZ - 0.22, 0.9, 0.25);
  PLANTS.forEach(([x, z, s], i) => {
    const p = plant(i % 3, s);
    p.position.set(x, 0, z);
    add(p);
    solid(x, z, 0.3 * s, 0.3 * s);
  });

  noOutline(group);
  return { group, colliders, desks, boards, tv, screen, reviewBoard, monitorWall, ideaBoard, gong };
}

// ---------------------------------------------------------------------------
// The shell: floor, ceiling, walls, trim and windows.
// ---------------------------------------------------------------------------

function buildShell(add: (o: THREE.Object3D) => void): void {
  const w = FLOOR.maxX - FLOOR.minX;
  const d = FLOOR.maxZ - FLOOR.minZ;
  const floor = new THREE.Mesh(flat(FLOOR.minX, FLOOR.minZ, FLOOR.maxX, FLOOR.maxZ), surface("herringbone_parquet", 2.6, { roughness: 0.55, tint: "#f3e3cf" }));
  floor.receiveShadow = true;
  add(floor);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: tileTexture(w, d) }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = WALL_HEIGHT;
  add(ceiling);

  // The walls themselves (with their trim) are built for the whole building
  // in rooms.ts, from the shared floor plan.

  for (const win of WINDOWS) {
    const g = windowFrame(win.width, win.height);
    g.position.set(win.x, win.y, FLOOR.minZ + 0.02);
    add(g);
  }
}

function tileTexture(w: number, d: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = PALETTE.ceiling;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = "#dcd6ca";
  g.fillRect(0, 0, 128, 3);
  g.fillRect(0, 0, 3, 128);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(w / 1.6, d / 1.6);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A window facing +z: a frame round a view of sky, clouds and the city. */
export function windowFrame(width: number, height: number): THREE.Group {
  const g = new THREE.Group();
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 192;
  const x = c.getContext("2d")!;
  const sky = x.createLinearGradient(0, 0, 0, 192);
  sky.addColorStop(0, "#8fd3ff");
  sky.addColorStop(1, "#dff3ff");
  x.fillStyle = sky;
  x.fillRect(0, 0, 256, 192);
  x.fillStyle = "rgba(255,255,255,.9)";
  for (const [cx, cy, r] of [
    [50, 40, 16],
    [72, 34, 20],
    [96, 42, 14],
    [180, 60, 14],
    [200, 54, 18],
  ]) {
    x.beginPath();
    x.arc(cx, cy, r, 0, Math.PI * 2);
    x.fill();
  }
  // A skyline across the bottom.
  const tones = ["#9fb7d8", "#b9cbe6", "#8aa6cc"];
  let bx = -10;
  let i = 0;
  while (bx < 256) {
    const bw = 24 + ((i * 37) % 30);
    const bh = 40 + ((i * 53) % 70);
    x.fillStyle = tones[i % 3];
    x.fillRect(bx, 192 - bh, bw, bh);
    x.fillStyle = "rgba(255,255,255,.55)";
    for (let wy = 192 - bh + 8; wy < 186; wy += 12) for (let wx = bx + 5; wx < bx + bw - 6; wx += 9) x.fillRect(wx, wy, 4, 6);
    bx += bw + 2;
    i++;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: tex }));
  pane.position.z = 0.01;
  g.add(pane);
  // Glints so it reads as glass.
  const shine = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.25 });
  for (const [gx, gw] of [
    [-width * 0.2, 0.18],
    [-width * 0.2 + 0.32, 0.08],
  ]) {
    const glint = new THREE.Mesh(new THREE.PlaneGeometry(gw, height * 0.55), shine);
    glint.position.set(gx, height * 0.05, 0.02);
    glint.rotation.z = -0.5;
    g.add(glint);
  }
  const frame = toon("#ffffff");
  const t = 0.1;
  g.add(mesh(box(width + t * 2, t, 0.12), frame, 0, height / 2 + t / 2, 0.03, false));
  g.add(mesh(box(width + t * 2, t * 1.6, 0.2), frame, 0, -height / 2 - t * 0.8, 0.06, false));
  for (const sx of [-1, 0, 1]) g.add(mesh(box(sx === 0 ? 0.06 : t, height, 0.12), frame, (sx * (width + t)) / 2, 0, 0.03, false));
  return g;
}

// ---------------------------------------------------------------------------
// Desks
// ---------------------------------------------------------------------------

function buildDesk(def: DeskDef, index: number): DeskView {
  const group = new THREE.Group();
  group.position.set(def.x, 0, def.z);
  group.rotation.y = def.rotY;
  const { width, depth, height } = DESK_SIZE;
  // An oak top on a steel frame, its legs splayed.
  group.add(mesh(slab(width - 0.06, 0.045, depth - 0.04), surface("oak_veneer_01", 1.1, { roughness: 0.5 }), 0, height - 0.0225, 0));
  group.add(mesh(box(width - 0.3, 0.03, depth - 0.24), toon(PALETTE.deskLeg), 0, height - 0.06, 0, false));
  const legMat = toon(PALETTE.deskLeg);
  const legTop = height - 0.08;
  for (const sx of [-1, 1]) {
    const x = sx * (width / 2 - 0.2);
    for (const sz of [-1, 1]) group.add(mesh(tube([[x, legTop, sz * 0.26], [x + sx * 0.03, 0.02, sz * (depth / 2 - 0.1)]], 0.03, 3, 8), legMat, 0, 0, 0));
    group.add(mesh(box(0.05, 0.05, 0.6), legMat, x, legTop - 0.03, 0, false));
  }
  // A drawer unit on the right, on little feet.
  const unit = toon("#e4e1da");
  group.add(mesh(roundedBox(0.4, 0.52, 0.5, 0.04), unit, width / 2 - 0.52, 0.33, -0.16));
  for (let i = 0; i < 3; i++) {
    group.add(mesh(roundedBox(0.36, 0.14, 0.02, 0.01), toon("#fbfaf7"), width / 2 - 0.52, 0.17 + i * 0.16, 0.095, false));
    group.add(mesh(box(0.12, 0.014, 0.02), toon("#aab2c0"), width / 2 - 0.52, 0.2 + i * 0.16, 0.112, false));
  }
  // Modesty panel on the side away from the worker.
  group.add(mesh(roundedBox(width - 0.3, 0.34, 0.03, 0.015), toon("#4b4944"), 0, height - 0.27, -depth / 2 + 0.06));

  const deco = index % 3;
  const m = mug(PALETTE.chairs[index % 6]);
  m.position.set(width / 2 - 0.62, height, 0.24);
  m.rotation.y = index;
  group.add(m);
  if (deco === 1) {
    const p = succulent();
    p.position.set(-width / 2 + 0.25, height, -0.25);
    group.add(p);
  } else if (deco === 2) {
    const b = books(index);
    b.position.set(width / 2 - 0.26, height, -0.26);
    group.add(b);
  }
  if (deco !== 1) {
    const lamp = deskLamp();
    lamp.position.set(-width / 2 + 0.24, height, -0.3);
    lamp.rotation.y = 0.5;
    group.add(lamp);
  }
  if (index % 2) {
    const notes = stickies();
    notes.position.set(-width / 2 + 0.36, height, 0.24);
    group.add(notes);
  }

  const laptopAnchor = new THREE.Object3D();
  laptopAnchor.position.set(0, height, -0.06);
  laptopAnchor.scale.setScalar(1.3);
  group.add(laptopAnchor);

  // The worker sits on the chair facing the desk.
  const seatAnchor = new THREE.Object3D();
  seatAnchor.position.set(0, SEAT_Y, 0.93);
  seatAnchor.rotation.y = Math.PI;
  seatAnchor.scale.setScalar(0.82);
  group.add(seatAnchor);

  // A low back: the robots are short, and you should see who's in from behind.
  const ch = chair(PALETTE.chairs[index % PALETTE.chairs.length], 0.26);
  ch.position.set(0, 0, 0.9);
  group.add(ch);

  const vacancy = new THREE.Group();
  const plusMat = toon("#e9e2d2", { emissive: "#4a463c" });
  vacancy.add(mesh(box(0.15, 0.028, 0.028), plusMat, 0, 0, 0, false));
  vacancy.add(mesh(box(0.028, 0.15, 0.028), plusMat, 0, 0, 0, false));
  vacancy.position.set(0, height + 0.5, 0.2);
  group.add(vacancy);

  const plate = new THREE.Group();
  plate.position.set(-(width / 2 + CUBICLE.door / 2) / 2, CUBICLE.wall - 0.2, CUBICLE.depth + CUBICLE.thick / 2 + 0.012);
  group.add(plate);

  return { def, group, laptopAnchor, seatAnchor, vacancy, plate };
}

/** The panels' fabric, a color per pod. */
const FABRICS = ["#8fa39a", "#c2a27c", "#8d9db0", "#b98f80"];

/**
 * The cubicle round a desk: fabric panels with a walnut cap, a shelf of books,
 * and what its worker has pinned up. Returns the new panels' footprints.
 */
function buildCubicle(view: DeskView, index: number, up: Set<string>): Collider[] {
  const { def, group } = view;
  const s = Math.cos(def.rotY) < 0 ? -1 : 1;
  const fabric = surface("rough_linen", 0.5, { tint: FABRICS[Math.floor(index / 4) % FABRICS.length], roughness: 1, bump: 1.2 });
  const wood = surface("walnut_veneer", 1.1, { roughness: 0.45 });
  const own: Collider[] = [];
  /** Panels stay put when the camera's behind them (see World.collectOccludable). */
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, shadow = true) => {
    const m = mesh(geo, mat, x, y, z, shadow);
    m.userData.keep = true;
    group.add(m);
  };
  for (const p of cubiclePanels(def)) {
    const cx = (p.minX + p.maxX) / 2;
    const cz = (p.minZ + p.maxZ) / 2;
    const key = `${p.kind}|${cx.toFixed(2)}|${cz.toFixed(2)}`;
    if (up.has(key)) continue;
    up.add(key);
    const w = p.maxX - p.minX;
    const d = p.maxZ - p.minZ;
    const x = s * (cx - def.x);
    const z = s * (cz - def.z);
    put(slab(w, p.height - 0.1, d), fabric, x, 0.08 + (p.height - 0.1) / 2, z);
    put(slab(w + 0.02, 0.035, d + 0.02), wood, x, p.height, z, false);
    put(slab(Math.max(0.03, w - 0.02), 0.08, Math.max(0.03, d - 0.02)), wood, x, 0.04, z, false);
    own.push({ minX: p.minX, maxX: p.maxX, minZ: p.minZ, maxZ: p.maxZ });
  }
  // A shelf on the right-hand wall, with a few books.
  const wallX = DESK_SIZE.width / 2 - CUBICLE.thick / 2;
  group.add(mesh(slab(0.2, 0.025, 0.7), wood, wallX - 0.1, 1.06, 0.1, false));
  if (index % 4 !== 3) {
    const b = books(index + 5);
    b.position.set(wallX - 0.11, 1.073, 0.02 + (index % 3) * 0.1);
    b.rotation.y = -Math.PI / 2;
    b.scale.setScalar(0.72);
    group.add(b);
  }
  // Papers pinned to the panel over the desk.
  const pinned = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.42), pinup(index % 4));
  pinned.position.set(index % 2 ? 0.62 : 0.58, 1.2, -DESK_SIZE.depth / 2 + CUBICLE.thick / 2 + 0.006);
  group.add(pinned);
  return own;
}

const pinups: THREE.Material[] = [];
/** What's pinned up in a cubicle: a calendar, a chart, notes, a postcard — a few arrangements, shared. */
function pinup(kind: number): THREE.Material {
  if (pinups[kind]) return pinups[kind];
  const c = document.createElement("canvas");
  c.width = 310;
  c.height = 210;
  const g = c.getContext("2d")!;
  const paper = (x: number, y: number, w: number, h: number, tilt: number, color: string, draw?: () => void) => {
    g.save();
    g.translate(x + w / 2, y + h / 2);
    g.rotate(tilt);
    g.translate(-w / 2, -h / 2);
    g.fillStyle = "rgba(38,36,31,.22)";
    g.fillRect(2, 3, w, h);
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
    draw?.();
    g.fillStyle = "#b8502f";
    g.beginPath();
    g.arc(w / 2, 7, 4, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };
  const lines = (w: number, n: number, y0: number) => {
    g.fillStyle = "#8b857a";
    for (let i = 0; i < n; i++) g.fillRect(10, y0 + i * 12, (w - 20) * (i % 3 === 2 ? 0.6 : 1), 3);
  };
  const calendar = () => {
    g.fillStyle = "#b8502f";
    g.fillRect(0, 0, 112, 22);
    for (let r = 0; r < 5; r++)
      for (let d = 0; d < 7; d++) {
        g.fillStyle = r * 7 + d === 16 ? "#e3b34c" : "#d8d2c4";
        g.fillRect(8 + d * 14, 32 + r * 15, 11, 11);
      }
  };
  const chart = () => {
    [30, 46, 38, 62, 78].forEach((h, i) => {
      g.fillStyle = i === 4 ? "#4f8a66" : "#a9c3cc";
      g.fillRect(12 + i * 19, 100 - h, 13, h);
    });
  };
  const postcard = () => {
    g.fillStyle = "#a9c9d8";
    g.fillRect(6, 6, 104, 64);
    g.fillStyle = "#6f8a6a";
    g.beginPath();
    g.moveTo(6, 70);
    g.lineTo(42, 28);
    g.lineTo(66, 54);
    g.lineTo(84, 36);
    g.lineTo(110, 70);
    g.fill();
  };
  if (kind % 2 === 0) paper(14, 16, 112, 112, -0.03, "#fbf8f1", calendar);
  else paper(14, 26, 112, 112, 0.03, "#fbf8f1", chart);
  if (kind < 2) paper(150, 22, 116, 78, 0.05, "#fbf8f1", postcard);
  else paper(152, 14, 96, 122, 0.03, "#fbf8f1", () => lines(96, 8, 22));
  paper(166, 124, 62, 58, -0.06, "#f0d264", () => lines(62, 3, 20));
  if (kind !== 1) paper(238, 118, 60, 58, 0.07, kind === 2 ? "#bcd3b4" : "#e9b8a0", () => lines(60, 3, 20));
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return (pinups[kind] = new THREE.MeshStandardMaterial({ map, roughness: 0.9, alphaTest: 0.5 }));
}

/** The name by a cubicle's doorway: whoever works there (null: nobody). */
export function setNameplate(view: DeskView, name: string | null): void {
  if ((view.plate.userData.name ?? null) === name) return;
  view.plate.userData.name = name;
  for (const old of [...view.plate.children] as THREE.Mesh[]) {
    view.plate.remove(old);
    const mat = old.material as THREE.MeshBasicMaterial;
    mat.map?.dispose();
    mat.dispose();
    old.geometry.dispose();
  }
  if (!name) return;
  const sign = textPlane(name.length > 18 ? `${name.slice(0, 17)}…` : name, { bg: "#fffaf3", size: 48 });
  sign.geometry.computeBoundingBox();
  const size = sign.geometry.boundingBox!.getSize(new THREE.Vector3());
  sign.scale.setScalar(Math.min(0.46 / size.x, 0.15 / size.y));
  view.plate.add(sign);
}

// ---------------------------------------------------------------------------
// Boards, the TV, the elevator and the gong
// ---------------------------------------------------------------------------

export function liveBoard(
  add: (o: THREE.Object3D) => void,
  b: { x: number; y: number; width: number; height: number; label: string },
  frameColor: string,
): LiveBoard {
  const g = new THREE.Group();
  g.position.set(b.x, b.y, FLOOR.minZ + 0.08);
  const frame = mesh(roundedBox(b.width + 0.3, 0.12, b.height + 0.3, 0.1), toon(frameColor), 0, 0, 0, false);
  frame.rotation.x = Math.PI / 2;
  g.add(frame);
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = Math.round((1024 * b.height) / b.width);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(b.width, b.height), new THREE.MeshBasicMaterial({ map: texture }));
  face.position.z = 0.07;
  g.add(face);
  const label = textPlane(b.label, { bg: "#fffaf3", size: 64 });
  label.position.set(0, b.height / 2 + 0.38, 0.12);
  g.add(label);
  add(g);
  return { canvas, texture };
}

function buildTv(add: (o: THREE.Object3D) => void): LiveBoard {
  const g = new THREE.Group();
  g.position.set(TV.x, TV.y, TV.z);
  g.rotation.y = -Math.PI / 2;
  g.add(mesh(roundedBox(TV.width + 0.2, 0.12, TV.height + 0.2, 0.08), toon("#1b1d2e"), 0, 0, -0.04, false).rotateX(Math.PI / 2));
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = Math.round((1024 * TV.height) / TV.width);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(TV.width, TV.height), new THREE.MeshBasicMaterial({ map: texture }));
  screen.position.z = 0.04;
  g.add(screen);
  const label = textPlane("🎤 Office hours", { bg: "#fffaf3", size: 64 });
  label.position.set(0, TV.height / 2 + 0.45, 0.06);
  g.add(label);
  add(g);
  return { canvas, texture };
}

function buildElevator(add: (o: THREE.Object3D) => void): void {
  const { x, width, depth } = ELEVATOR;
  const front = FLOOR.minZ + depth;
  const g = new THREE.Group();
  g.add(mesh(box(width, WALL_HEIGHT, depth), toon("#d9d3c7"), x, WALL_HEIGHT / 2, FLOOR.minZ + depth / 2, false));
  const doorMat = toon("#c9ced8");
  for (const sx of [-1, 1]) g.add(mesh(box(0.68, 2.4, 0.05), doorMat, x + sx * 0.35, 1.2, front + 0.03, false));
  g.add(mesh(box(0.02, 2.4, 0.06), toon(INK), x, 1.2, front + 0.04, false));
  const frameMat = toon("#4b4944");
  g.add(mesh(box(1.7, 0.12, 0.1), frameMat, x, 2.46, front + 0.05, false));
  for (const sx of [-1, 1]) g.add(mesh(box(0.12, 2.5, 0.1), frameMat, x + sx * 0.79, 1.25, front + 0.05, false));
  // Call button.
  g.add(mesh(box(0.14, 0.26, 0.04), toon("#3d405b"), x + 1.05, 1.2, front + 0.03, false));
  g.add(mesh(new THREE.SphereGeometry(0.04, 8, 6), toon("#ffd166", { emissive: "#c79100" }), x + 1.05, 1.24, front + 0.06, false));
  const sign = textPlane("🏢 domain", { bg: "#fffaf3", size: 90 });
  sign.position.set(x, 3.2, front + 0.08);
  g.add(sign);
  add(g);
}

function buildGong(add: (o: THREE.Object3D) => void): THREE.Object3D {
  const g = new THREE.Group();
  g.position.set(GONG.x, 0, GONG.z);
  const red = toon("#5a3a28");
  for (const sx of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.2, 8), red, sx * 0.85, 1.1, 0));
  const bar = mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.0, 8), red, 0, 2.15, 0);
  bar.rotation.z = Math.PI / 2;
  g.add(bar);
  for (const sx of [-1, 1]) g.add(mesh(box(0.5, 0.06, 0.4), toon(INK), sx * 0.85, 0.03, 0));
  // The disc hangs from the bar on its cords, so it swings about the bar.
  const swing = new THREE.Group();
  swing.position.y = 2.1;
  const disc = mesh(lathe([[0, -0.03], [0.55, -0.03], [0.57, 0], [0.55, 0.035], [0.47, 0.04], [0.44, 0.02], [0.24, 0.03], [0.18, 0.07], [0, 0.08]], 36), toon("#e0a526"), 0, -0.75, 0);
  disc.rotation.x = Math.PI / 2;
  swing.add(disc);
  g.add(swing);
  for (const sx of [-1, 1]) {
    const cord = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.3, 4), toon(INK), sx * 0.3, 1.98, 0, false);
    g.add(cord);
  }
  const sign = textSprite("🎉 Ship gong", { bg: "#fffaf3", size: 30 });
  sign.position.set(0, 2.45, 0);
  g.add(sign);
  add(g);
  return swing;
}

// ---------------------------------------------------------------------------
// The lounge
// ---------------------------------------------------------------------------

function buildLounge(add: (o: THREE.Object3D) => void): void {
  add(rug(LOUNGE.rug.x, LOUNGE.rug.z, LOUNGE.rug.rx, LOUNGE.rug.rz, "#a9604a"));

  const c = sofa(4.2);
  c.position.set(LOUNGE.couch.x, 0, LOUNGE.couch.z);
  c.rotation.y = LOUNGE.couch.rotY;
  add(c);

  const table = new THREE.Group();
  table.position.set(LOUNGE.table.x, 0, LOUNGE.table.z);
  table.add(roundTable(0.5, 0.49));
  const m = mug("#ef476f");
  m.position.set(0.15, 0.49, 0.1);
  table.add(m);
  add(table);

  for (const p of LOUNGE.poufs) {
    const seat = pouf();
    seat.position.set(p.x, 0, p.z);
    add(seat);
  }
}

// ---------------------------------------------------------------------------
// Your office: solid walls, the monitor wall, the presentation screen, your desk, the whiteboard
// ---------------------------------------------------------------------------

function canvasFace(width: number, height: number, px = 1024): LiveBoard & { face: THREE.Mesh } {
  const canvas = document.createElement("canvas");
  canvas.width = px;
  canvas.height = Math.round((px * height) / width);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture }));
  return { canvas, texture, face };
}

function buildMyOffice(add: (o: THREE.Object3D) => void): { screen: LiveBoard; reviewBoard: LiveBoard; monitorWall: LiveBoard } {
  const { minX, maxX, minZ, maxZ, height } = MY_OFFICE;
  const post = toon("#e8e2d6");
  const trim = toon(PALETTE.trim);
  const wall = toon("#5b6b5f");

  // A carpet inside.
  add(rug((minX + maxX) / 2, (minZ + maxZ) / 2, (maxX - minX) / 2 - 0.5, (maxZ - minZ) / 2 - 0.5, "#c9bda9", { square: true }));

  // Solid walls (nobody sees in), with a baseboard and a wood band along the top.
  for (const r of myOfficeWalls()) {
    const cx = (r.minX + r.maxX) / 2;
    const cz = (r.minZ + r.maxZ) / 2;
    const w = r.maxX - r.minX;
    const d = r.maxZ - r.minZ;
    add(mesh(box(w, height, d), wall, cx, height / 2, cz));
    add(mesh(box(w + 0.04, 0.12, d + 0.04), post, cx, 0.06, cz, false));
    add(mesh(box(w + 0.04, 0.16, d + 0.04), trim, cx, height + 0.08, cz, false));
  }
  // The doorway: a lintel and a frame.
  add(mesh(box(OFFICE_DOOR.x1 - OFFICE_DOOR.x0, 0.16, 0.2), trim, (OFFICE_DOOR.x0 + OFFICE_DOOR.x1) / 2, height + 0.08, minZ, false));
  for (const px of [OFFICE_DOOR.x0, OFFICE_DOOR.x1]) add(mesh(box(0.12, height, 0.22), post, px, height / 2, minZ, false));
  add(mesh(box(0.2, height, 0.2), post, minX, height / 2, minZ, false));

  // The monitor wall: every worker's terminal, live, on the west wall.
  const mw = new THREE.Group();
  mw.position.set(MONITOR_WALL.x, MONITOR_WALL.y, MONITOR_WALL.z);
  mw.rotation.y = Math.PI / 2;
  const mwBezel = mesh(roundedBox(MONITOR_WALL.width + 0.18, 0.08, MONITOR_WALL.height + 0.18, 0.06), toon("#1b1d2e"), 0, 0, -0.02, false);
  mwBezel.rotation.x = Math.PI / 2;
  mw.add(mwBezel);
  const monitorWall = canvasFace(MONITOR_WALL.width, MONITOR_WALL.height, 2048);
  monitorWall.face.position.z = 0.03;
  mw.add(monitorWall.face);
  add(mw);
  // The sign over the door: readable from the office floor.
  const sign = textPlane("⭐ Your office", { bg: "#fbf8f1", size: 46 });
  sign.position.set(OFFICE_DOOR.x1 + 1.6, height + 0.5, minZ - 0.1);
  sign.rotation.y = Math.PI;
  add(sign);

  // The presentation screen on the south wall.
  const scr = new THREE.Group();
  scr.position.set(SCREEN.x, SCREEN.y, SCREEN.z);
  scr.rotation.y = Math.PI;
  const bezel = mesh(roundedBox(SCREEN.width + 0.2, 0.1, SCREEN.height + 0.2, 0.08), toon("#1b1d2e"), 0, 0, -0.03, false);
  bezel.rotation.x = Math.PI / 2;
  scr.add(bezel);
  const screen = canvasFace(SCREEN.width, SCREEN.height);
  screen.face.position.z = 0.03;
  scr.add(screen.face);
  add(scr);

  // The presenter's podium beside it.
  const pod = new THREE.Group();
  pod.position.set(16.9, 0, 12.3);
  pod.add(mesh(roundedBox(0.8, 1.05, 0.55, 0.08), toon(PALETTE.woodDark), 0, 0.53, 0));
  const top = mesh(roundedBox(0.95, 0.06, 0.6, 0.05), toon(PALETTE.wood), 0, 1.08, -0.02);
  top.rotation.x = -0.15;
  pod.add(top);
  const mic = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.35, 5), toon(INK), 0, 1.25, -0.15, false);
  mic.rotation.x = -0.5;
  pod.add(mic);
  pod.add(mesh(new THREE.SphereGeometry(0.035, 8, 6), toon(INK), 0, 1.4, -0.25, false));
  add(pod);

  // Your desk, facing the screen, with a chair and two guest armchairs.
  const desk = new THREE.Group();
  desk.position.set(REVIEW_DESK.x, 0, REVIEW_DESK.z);
  desk.add(mesh(slab(2.5, 0.07, 1.05), surface("walnut_veneer", 1.1, { roughness: 0.45 }), 0, 0.79, 0));
  for (const sx of [-1, 1]) desk.add(mesh(slab(0.08, 0.755, 0.95), surface("walnut_veneer", 1.1, { roughness: 0.45 }), sx * 1.15, 0.378, 0));
  desk.add(mesh(slab(2.2, 0.4, 0.04), surface("walnut_veneer", 1.1, { roughness: 0.45 }), 0, 0.5, 0.46));
  const lid = mesh(roundedBox(0.5, 0.03, 0.34, 0.03), toon("#3d405b"), -0.5, 0.84, 0.02, false);
  desk.add(lid);
  const nameplate = textPlane("👑 Manager", { bg: "#fffaf3", size: 30 });
  // Facing whoever's across the desk (the presenter), not you in your chair.
  nameplate.position.set(0.55, 0.92, 0.3);
  desk.add(nameplate);
  const m = mug("#ff8a5b");
  m.position.set(0.95, 0.825, 0.1);
  desk.add(m);
  add(desk);
  // A chair facing the monitor wall, to watch the cameras from.
  const cctvChair = chair("#7b5a45");
  cctvChair.position.set(MONITOR_CHAIR.x, 0, MONITOR_CHAIR.z);
  cctvChair.rotation.y = MONITOR_CHAIR.facing + Math.PI;
  add(cctvChair);
  const bossChair = chair("#33322f");
  bossChair.position.set(REVIEW_DESK.x, 0, REVIEW_DESK.z - 0.85);
  // Its back away from the desk: you sit in it facing the screen.
  bossChair.rotation.y = Math.PI;
  add(bossChair);
  // Two armchairs for guests, and behind you a cabinet and a shelf.
  OFFICE_ARMCHAIRS.forEach((a) => {
    const seat = armchair(1);
    seat.position.set(a.x, 0, a.z);
    seat.rotation.y = a.facing;
    add(seat);
  });
  add(studio("drawer_cabinet", { x: 16.6, z: minZ + 0.42, scale: [1.15, 0.95, 1] }));
  add(studio("wall_clock", { x: 13.6, y: 2.3, z: minZ + 0.11, scale: 1.7, shadow: false }));

  // The review whiteboard on the east wall.
  const wb = new THREE.Group();
  wb.position.set(REVIEW_BOARD.x, REVIEW_BOARD.y, REVIEW_BOARD.z);
  wb.rotation.y = -Math.PI / 2;
  const frame = mesh(roundedBox(REVIEW_BOARD.width + 0.16, 0.08, REVIEW_BOARD.height + 0.16, 0.05), toon(PALETTE.metal), 0, 0, -0.02, false);
  frame.rotation.x = Math.PI / 2;
  wb.add(frame);
  const reviewBoard = canvasFace(REVIEW_BOARD.width, REVIEW_BOARD.height);
  reviewBoard.face.position.z = 0.03;
  wb.add(reviewBoard.face);
  wb.add(mesh(box(REVIEW_BOARD.width * 0.7, 0.04, 0.12), toon(PALETTE.metal), 0, -REVIEW_BOARD.height / 2 - 0.06, 0.06, false));
  const wbLabel = textPlane("✍️ Review board", { bg: "#fffaf3", size: 44 });
  wbLabel.position.set(0, REVIEW_BOARD.height / 2 + 0.3, 0.05);
  wb.add(wbLabel);
  add(wb);

  const p = plant(0, 1.2);
  p.position.set(maxX - 0.6, 0, minZ + 0.7);
  add(p);
  const p2 = plant(2, 1.1);
  p2.position.set(minX + 0.6, 0, maxZ - 0.5);
  add(p2);
  for (const x of [11.2, 16]) add(pendantAt(x, 9.8, WALL_HEIGHT, 2.4));

  return { screen, reviewBoard, monitorWall };
}

// ---------------------------------------------------------------------------
// Odds and ends
// ---------------------------------------------------------------------------

function buildWhiteboard(add: (o: THREE.Object3D) => void): LiveBoard {
  const { x, z, width, height } = WHITEBOARD;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const metal = toon(PALETTE.metal);
  const bottom = 0.55;
  for (const sx of [-1, 1]) {
    g.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, bottom + height + 0.15, 8), metal, sx * (width / 2 + 0.06), (bottom + height + 0.15) / 2, 0));
    g.add(mesh(box(0.08, 0.05, 0.8), metal, sx * (width / 2 + 0.06), 0.1, 0));
    for (const sz of [-1, 1]) g.add(mesh(new THREE.SphereGeometry(0.05, 8, 6), toon(INK), sx * (width / 2 + 0.06), 0.05, sz * 0.38));
  }
  g.add(mesh(box(width + 0.1, height + 0.1, 0.05), metal, 0, bottom + height / 2, 0));
  // Its face is drawn by the idea boards (paintIdeaBoard), on both sides.
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = Math.round((1024 * height) / width);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const faces: THREE.Mesh[] = [];
  for (const [rot, dz] of [
    [0, 0.03],
    [Math.PI, -0.03],
  ] as const) {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: tex }));
    face.position.set(0, bottom + height / 2, dz);
    face.rotation.y = rot;
    g.add(face);
    faces.push(face);
    const tag = textPlane("💡 Idea board", { bg: "#fffaf3", size: 44 });
    tag.position.set(0, bottom + height + 0.32, dz * 1.5);
    tag.rotation.y = rot;
    g.add(tag);
  }
  g.add(mesh(box(width * 0.6, 0.04, 0.12), metal, 0, bottom - 0.02, 0.08, false));
  for (const [i, col] of ["#a8443a", "#3e566b", "#4c6656"].entries()) {
    g.add(mesh(box(0.14, 0.03, 0.03), toon(col), -0.3 + i * 0.22, bottom + 0.01, 0.1, false));
  }
  add(g);
  return { canvas: c, texture: tex, faces };
}

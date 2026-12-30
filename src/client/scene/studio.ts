import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * The office's real furniture: studio models and surfaces from Poly Haven
 * (CC0 — see docs/ASSETS.md), trimmed for the game, with their own materials
 * lit by the room. Every copy of a model shares one geometry and material.
 */
export type StudioModel =
  | "sofa_02" | "modern_arm_chair_01" | "mid_century_lounge_chair" | "Ottoman_01" | "dining_chair_02"
  | "coffee_table_round_01" | "modern_coffee_table_01" | "round_wooden_table_01"
  | "drawer_cabinet"
  | "potted_plant_01" | "potted_plant_02" | "potted_plant_04"
  | "desk_lamp_arm_01" | "modern_ceiling_lamp_01" | "wall_clock" | "electric_stove";

export interface Placement {
  x?: number;
  y?: number;
  z?: number;
  rotY?: number;
  /** Times its real size (they're in metres): all round, or [wide, tall, deep]. */
  scale?: number | readonly [number, number, number];
  /** Whether it casts a shadow (small and hanging things needn't). */
  shadow?: boolean;
}

const MODELS = import.meta.glob("../assets/polyhaven/*.glb", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const TEXTURES = import.meta.glob("../assets/polyhaven/tex/*.webp", { eager: true, query: "?url", import: "default" }) as Record<string, string>;

type Part = { geometry: THREE.BufferGeometry; material: THREE.Material };
const loader = new GLTFLoader();
const loaded = new Map<StudioModel, Promise<Part[]>>();

function partsOf(name: StudioModel): Promise<Part[]> {
  let p = loaded.get(name);
  if (!p) {
    p = loader.loadAsync(MODELS[`../assets/polyhaven/${name}.glb`]).then(({ scene }) => {
      scene.updateMatrixWorld(true);
      const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        // Positions unpacked, so they can be moved to where they sit in the model.
        const g = new THREE.BufferGeometry();
        for (const k of ["position", "normal", "uv"]) {
          const a = m.geometry.attributes[k] as THREE.BufferAttribute | undefined;
          if (!a) continue;
          const out = new Float32Array(a.count * a.itemSize);
          for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.getComponent(i, c);
          g.setAttribute(k, new THREE.BufferAttribute(out, a.itemSize));
        }
        g.setIndex(m.geometry.index!.clone());
        g.applyMatrix4(m.matrixWorld);
        const mat = m.material as THREE.MeshStandardMaterial;
        // Glass that bends light has three draw everything behind it a second time: with the clock
        // on the wall in view, the whole office twice a frame. Plain see-through glass looks the same here.
        const glass = m.material as THREE.MeshPhysicalMaterial;
        if (glass.transmission > 0) {
          glass.transmission = 0;
          glass.transparent = true;
          glass.opacity = 0.12;
          glass.depthWrite = false;
        }
        // Leaves are cut out, not blended: they sort right and cast a leafy shadow.
        if (mat.alphaTest > 0) mat.side = THREE.DoubleSide;
        by.set(mat, [...(by.get(mat) ?? []), g]);
      });
      return [...by].map(([material, gs]) => ({ material, geometry: gs.length > 1 ? mergeGeometries(gs) : gs[0] }));
    });
    loaded.set(name, p);
  }
  return p;
}

const placing: Promise<unknown>[] = [];
/** Settles when everything asked for so far is in the scene (or isn't coming). */
export function studioPlaced(): Promise<unknown> {
  return Promise.allSettled(placing);
}
let onArrive: (m: THREE.Object3D) => void = () => {};
/** Told about each piece as it arrives. */
export function listenToStudio(fn: (m: THREE.Object3D) => void): void {
  onArrive = fn;
}

/** A piece of furniture: an empty group now, filled in when its model has loaded. Models stand on the floor. */
export function studio(name: StudioModel, at: Placement = {}): THREE.Group {
  const group = new THREE.Group();
  group.position.set(at.x ?? 0, at.y ?? 0, at.z ?? 0);
  group.rotation.y = at.rotY ?? 0;
  const s = at.scale ?? 1;
  if (typeof s === "number") group.scale.setScalar(s);
  else group.scale.set(...s);
  placing.push(
    partsOf(name).then((parts) => {
      for (const { geometry, material } of parts) {
        const m = new THREE.Mesh(geometry, material);
        m.castShadow = at.shadow !== false;
        m.receiveShadow = true;
        group.add(m);
      }
      onArrive(group);
    }),
  );
  return group;
}

const textures = new Map<string, THREE.Texture>();
function texture(file: string, repeat: number, color: boolean): THREE.Texture | null {
  const url = TEXTURES[`../assets/polyhaven/tex/${file}.webp`];
  if (!url) return null;
  const key = `${file}|${repeat}`;
  let t = textures.get(key);
  if (!t) {
    t = new THREE.TextureLoader().load(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = 8;
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    textures.set(key, t);
  }
  return t;
}

export type Surface = "herringbone_parquet" | "laminate_floor_02" | "oak_veneer_01" | "walnut_veneer" | "marble_01" | "rough_linen" | "grass_ground" | "smooth_concrete_floor";
const surfaces = new Map<string, THREE.MeshStandardMaterial>();
/**
 * A real surface, for geometry whose texture coordinates are in metres (flat(),
 * slab(), and extruded shapes). `size`: how many metres one tile covers.
 */
export function surface(name: Surface, size: number, opts: { tint?: string; roughness?: number; bump?: number } = {}): THREE.MeshStandardMaterial {
  const key = `${name}|${size}|${opts.tint}|${opts.roughness}|${opts.bump}`;
  let m = surfaces.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: opts.tint ?? "#ffffff", roughness: opts.roughness ?? 0.6, metalness: 0, map: texture(`${name}_diff`, 1 / size, true), normalMap: texture(`${name}_nor`, 1 / size, false) });
    m.normalScale.setScalar(opts.bump ?? 0.6);
    m.userData.outlineParameters = { visible: false };
    surfaces.set(key, m);
  }
  return m;
}

/** A flat floor-facing rectangle, its texture coordinates in metres from the world's origin, so neighbours line up. */
export function flat(minX: number, minZ: number, maxX: number, maxZ: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ).rotateX(-Math.PI / 2).translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i), -p.getZ(i));
  return g;
}

/** A round or oval rug's top (or any flat ellipse), its texture coordinates in metres. */
export function disc(rx: number, rz: number, segments = 48): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(1, segments).scale(rx, rz, 1).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i), -p.getZ(i));
  return g;
}

/** A woven rug lying at (x, z): an ellipse, or a rectangle, with a darker border. */
export function rug(x: number, z: number, rx: number, rz: number, tint: string, opts: { square?: boolean; y?: number } = {}): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, opts.y ?? 0.012, z);
  const shape = (a: number, b: number) => (opts.square ? flat(-a, -b, a, b) : disc(a, b));
  const edge = new THREE.Mesh(shape(rx, rz), surface("rough_linen", 0.9, { tint: `#${new THREE.Color(tint).multiplyScalar(0.6).getHexString()}`, roughness: 1, bump: 1.4 }));
  const top = new THREE.Mesh(shape(rx - 0.12, rz - 0.12), surface("rough_linen", 0.9, { tint, roughness: 1, bump: 1.4 }));
  top.position.y = 0.003;
  for (const m of [edge, top]) {
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

/** A box whose faces' texture coordinates are in metres, grain along its longer side. */
export function slab(w: number, h: number, d: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    let u = Math.abs(n.getX(i)) > 0.5 ? z : x;
    let v = Math.abs(n.getY(i)) > 0.5 ? z : y;
    // (Veneers run up the picture.)
    if (Math.abs(n.getY(i)) > 0.5 ? w >= d : w >= h) [u, v] = [v, u];
    uv.setXY(i, u, v);
  }
  return g;
}

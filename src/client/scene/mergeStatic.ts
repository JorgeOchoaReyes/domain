import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { markStill, unmarkStill } from "./fastMatrices.js";

/**
 * Static furniture, drawn in far fewer pieces. The office is thousands of
 * little meshes (a desk is its top, four legs, a panel, a chair of eight
 * parts, a mug…), and every one costs a draw call in the scene, again in the
 * outline pass and again in the shadows — the CPU spent more time issuing
 * them than the GPU spent drawing.
 *
 * mergeStatic() bakes meshes that share a material into one mesh per
 * material, per area, per patch of floor (small things by the 2.5 m patch,
 * so hiding what's in the camera's way still hides only what's near it;
 * walls and floors by the 16 m patch, so whole wings still get culled).
 *
 * Plain painted things (the toon() palette: a color, no picture on them) go
 * further: whatever their colors, everything in one piece of furniture is one
 * mesh, each part's color in its vertices. A chair of thirty parts in five
 * colors is a single draw — detail costs triangles, not draw calls.
 *
 * The originals stay where they were — same parents, same positions, world
 * matrices kept up to date, still there to raycast or measure — they just
 * report themselves hidden while their merged copy draws them. And if
 * anything ever changes one (moves it or what it hangs from, hides or shows
 * it, swaps its material, takes it away, hangs something on it), its merged
 * piece comes apart at once and the originals draw themselves again: an
 * animation nobody told us about still plays. Things known to move are kept
 * out to begin with (`pinned`, or `userData.dynamic`).
 */

/** Small things (the size the camera's see-through pass hides) are merged by this patch of floor… */
const SMALL = 3.6;
const CELL_SMALL = 2.5;
/** …and big ones (walls, floors, long counters) by this one. */
const CELL_LARGE = 16;

interface Chunk {
  mesh: THREE.Mesh;
  parts: { mesh: THREE.Mesh; material: THREE.Material }[];
  apart: boolean;
}

type Watched = THREE.Object3D & { __onMove?: () => void };

const chunkOf = new WeakMap<THREE.Object3D, Chunk>();
/** Chunks hanging below each in-between group (a desk, a chair) whose move or hide would take them apart. */
const below = new WeakMap<THREE.Object3D, Chunk[]>();

/** How it went: pieces merged, the meshes they draw, and how many came apart since. */
export const mergeStats = { meshes: 0, chunks: 0, apart: 0, lastApart: "", log: [] as string[] };

/** What draws this object on screen: its merged piece, or itself. */
export function drawnBy(o: THREE.Object3D): THREE.Object3D {
  const c = chunkOf.get(o);
  return c && !c.apart ? c.mesh : o;
}

/** Whether this mesh is drawn by a merged piece (and so reports itself hidden). */
export function isMergedPart(o: THREE.Object3D): boolean {
  const c = chunkOf.get(o);
  return !!c && !c.apart;
}

function mergeable(o: THREE.Object3D): o is THREE.Mesh {
  const m = o as THREE.Mesh;
  // (An InstancedMesh calls itself a "Mesh" too: baked in, it would be one copy at the origin.)
  if (o.type !== "Mesh" || !m.isMesh || (o as THREE.InstancedMesh).isInstancedMesh || o.children.length || !o.visible || o.userData.dynamic) return false;
  const mat = m.material;
  if (!mat || Array.isArray(mat) || mat.transparent || mat.userData.noMerge) return false;
  const g = m.geometry;
  if (!g?.attributes.position || Object.keys(g.morphAttributes).length || g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  return o.layers.mask === 1 && o.onBeforeRender === THREE.Object3D.prototype.onBeforeRender && o.onAfterRender === THREE.Object3D.prototype.onAfterRender;
}

function signature(g: THREE.BufferGeometry): string {
  const attrs = Object.keys(g.attributes)
    .sort()
    .map((k) => {
      const a = g.attributes[k] as THREE.BufferAttribute;
      return `${k}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}`;
    });
  return `${g.index ? "i" : "n"}|${attrs.join(",")}`;
}

/** The painted materials' stand-ins: white, with the color in the vertices. One per kind (its side, its outline). */
const painted = new Map<string, THREE.MeshToonMaterial>();

/** The kind of plain paint this is (null: a picture, a glow, something see-through, or one somebody may recolor). */
function paintKind(mat: THREE.Material): string | null {
  const m = mat as THREE.MeshToonMaterial;
  if (!m.isMeshToonMaterial || !m.userData.palette || m.map || m.transparent || m.emissive.getHex() !== 0) return null;
  return `${m.side}|${JSON.stringify(m.userData.outlineParameters ?? null)}`;
}

function paintFor(kind: string, like: THREE.MeshToonMaterial): THREE.MeshToonMaterial {
  let m = painted.get(kind);
  if (!m) {
    m = like.clone();
    m.color.set("#ffffff");
    m.vertexColors = true;
    m.userData = { ...like.userData, palette: false };
    painted.set(kind, m);
  }
  return m;
}

/** A copy with just what paint needs — positions, normals and a color — indexed, so any two can be joined. */
function paintedCopy(g: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const n = g.attributes.position.count;
  out.setAttribute("position", new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => (g.attributes.position as THREE.BufferAttribute).getComponent(Math.floor(i / 3), i % 3)), 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => (g.attributes.normal as THREE.BufferAttribute).getComponent(Math.floor(i / 3), i % 3)), 3));
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(c, i * 3);
  out.setAttribute("color", new THREE.BufferAttribute(c, 3));
  out.setIndex(g.index ? Array.from(g.index.array) : Array.from({ length: n }, (_, i) => i));
  return out;
}

/** Reverse each triangle (a mirrored transform turns faces inside out). */
function flipWinding(g: THREE.BufferGeometry): void {
  if (g.index) {
    const ix = g.index;
    for (let i = 0; i + 2 < ix.count; i += 3) {
      const b = ix.getX(i + 1);
      ix.setX(i + 1, ix.getX(i + 2));
      ix.setX(i + 2, b);
    }
    return;
  }
  for (const a of Object.values(g.attributes) as THREE.BufferAttribute[]) {
    const n = a.itemSize;
    const arr = a.array;
    for (let v = 0; v + 2 < a.count; v += 3) {
      for (let k = 0; k < n; k++) {
        const t = arr[(v + 1) * n + k];
        arr[(v + 1) * n + k] = arr[(v + 2) * n + k];
        arr[(v + 2) * n + k] = t;
      }
    }
  }
}

/** Take a merged piece apart: its originals draw themselves again. */
function comeApart(c: Chunk, why: THREE.Object3D): void {
  if (c.apart) return;
  c.apart = true;
  // Hidden now, taken away after: this can happen mid-walk over its parent's children.
  c.mesh.visible = false;
  queueMicrotask(() => {
    c.mesh.removeFromParent();
    c.mesh.geometry.dispose();
  });
  for (const p of c.parts) {
    unmarkStill(p.mesh);
    const m = p.mesh as THREE.Mesh & Watched;
    delete (m as { visible?: boolean }).visible;
    delete (m as { material?: THREE.Material }).material;
    m.visible = true;
    m.material = p.material;
    m.__onMove = undefined;
  }
  mergeStats.apart++;
  const path: string[] = [];
  for (let o: THREE.Object3D | null = why; o && path.length < 5; o = o.parent) path.push(o.name || o.type);
  const at = why.getWorldPosition(new THREE.Vector3());
  mergeStats.lastApart = `${path.join(" < ")} at ${at.x.toFixed(1)},${at.y.toFixed(1)},${at.z.toFixed(1)} (${c.parts.length} parts)`;
  if (mergeStats.log.length < 40) mergeStats.log.push(mergeStats.lastApart);
}

/** Watch an in-between group (a desk, a chair) for changes that the merged pieces below it can't follow. */
function watchBetween(o: THREE.Object3D, c: Chunk): void {
  let list = below.get(o);
  if (!list) {
    list = [];
    below.set(o, list);
    const all = list;
    const apart = () => {
      for (const x of all) comeApart(x, o);
    };
    let visible = o.visible;
    Object.defineProperty(o, "visible", {
      configurable: true,
      enumerable: true,
      get: () => visible,
      set: (v: boolean) => {
        if (v !== visible) apart();
        visible = v;
      },
    });
    (o as Watched).__onMove = apart;
    o.addEventListener("removed", apart);
  }
  if (!list.includes(c)) list.push(c);
}

/** Watch a merged original: any change and its piece comes apart. */
function watchPart(m: THREE.Mesh, c: Chunk, material: THREE.Material): void {
  chunkOf.set(m, c);
  Object.defineProperty(m, "visible", {
    configurable: true,
    enumerable: true,
    get: () => false,
    set: (v: boolean) => {
      comeApart(c, m);
      m.visible = v;
    },
  });
  Object.defineProperty(m, "material", {
    configurable: true,
    enumerable: true,
    get: () => material,
    set: (v: THREE.Material) => {
      comeApart(c, m);
      m.material = v;
    },
  });
  const apart = () => comeApart(c, m);
  (m as Watched).__onMove = apart;
  m.addEventListener("removed", apart);
  m.addEventListener("childadded", apart);
}

/**
 * Merge the static meshes under each root (an area, a floor) into one mesh
 * per material and patch of floor, added to that root. Subtrees in `pinned`
 * (and other roots inside a root) are left alone.
 */
export function mergeStatic(roots: THREE.Object3D[], pinned: Set<THREE.Object3D> = new Set()): void {
  const rootSet = new Set(roots);
  const rel = new THREE.Matrix4();
  const inv = new THREE.Matrix4();
  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  const mid = new THREE.Vector3();
  for (const root of roots) {
    // Matrices up to date (and the fast matrices' change tracking primed, so only real moves count from here on).
    root.updateMatrixWorld(true);
    inv.copy(root.matrixWorld).invert();
    const groups = new Map<string, { leaf: THREE.Mesh; between: THREE.Object3D[] }[]>();
    // How far each thing standing in this area reaches: one no bigger than a desk is merged whole.
    const reach = new Map<THREE.Object3D, number>();
    const reachOf = (o: THREE.Object3D): number => {
      let r = reach.get(o);
      if (r === undefined) {
        new THREE.Box3().setFromObject(o).getSize(size);
        reach.set(o, (r = Math.max(size.x, size.z)));
      }
      return r;
    };
    const visit = (o: THREE.Object3D, between: THREE.Object3D[]): void => {
      if (pinned.has(o) || o.userData.dynamic || (o !== root && rootSet.has(o))) return;
      if (o !== root && mergeable(o)) {
        const g = o.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        rel.multiplyMatrices(inv, o.matrixWorld);
        box.copy(g.boundingBox!).applyMatrix4(rel);
        box.getSize(size);
        box.getCenter(mid);
        // (An area you mostly look into from outside can ask for bigger patches: `userData.mergeCell`.)
        const cell = Math.max(size.x, size.z) <= SMALL ? ((root.userData.mergeCell as number | undefined) ?? CELL_SMALL) : CELL_LARGE;
        const mat = o.material as THREE.Material;
        const paint = g.attributes.normal ? paintKind(mat) : null;
        const patch = [cell, Math.floor(mid.x / cell), Math.floor(mid.z / cell)].join("|");
        const whole = paint !== null && between.find((b) => reachOf(b) <= SMALL);
        // One piece of furniture casts its shadow as one, small parts and all.
        const shadow = whole ? "" : `${o.castShadow}|${o.receiveShadow}`;
        const key = [paint === null ? mat.uuid + signature(g) : `paint ${paint}`, shadow, o.renderOrder, o.frustumCulled, whole ? whole.uuid : paint === null ? patch : `${patch}|${Math.floor(mid.y / 1.8)}`].join("|");
        let list = groups.get(key);
        if (!list) groups.set(key, (list = []));
        list.push({ leaf: o, between });
        return;
      }
      // Hidden things wait to be shown: leave them as they are (a root may be hidden: a floor you're not on).
      if (!o.visible && o !== root) return;
      const next = o === root ? between : [...between, o];
      for (const child of o.children) visit(child, next);
    };
    visit(root, []);

    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const geos: THREE.BufferGeometry[] = [];
      const kind = list[0].leaf.geometry.attributes.normal ? paintKind(list[0].leaf.material as THREE.Material) : null;
      for (const { leaf } of list) {
        const g = kind === null ? leaf.geometry.clone() : paintedCopy(leaf.geometry, (leaf.material as THREE.MeshToonMaterial).color);
        g.clearGroups();
        rel.multiplyMatrices(inv, leaf.matrixWorld);
        g.applyMatrix4(rel);
        if (rel.determinant() < 0) flipWinding(g);
        geos.push(g);
      }
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      const first = list[0].leaf;
      const own = first.material as THREE.Material;
      const material = kind === null ? own : paintFor(kind, own as THREE.MeshToonMaterial);
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = "merged";
      mesh.castShadow = list.some(({ leaf }) => leaf.castShadow);
      mesh.receiveShadow = list.some(({ leaf }) => leaf.receiveShadow);
      mesh.renderOrder = first.renderOrder;
      mesh.frustumCulled = first.frustumCulled;
      mesh.userData.parts = list.length;
      root.add(mesh);
      mesh.updateMatrixWorld(true);
      const chunk: Chunk = { mesh, parts: list.map(({ leaf }) => ({ mesh: leaf, material: leaf.material as THREE.Material })), apart: false };
      for (const { leaf, between } of list) {
        watchPart(leaf, chunk, leaf.material as THREE.Material);
        for (const b of between) watchBetween(b, chunk);
      }
      mergeStats.chunks++;
      mergeStats.meshes += list.length;
    }
  }
  for (const root of roots) for (const child of root.children) findStill(child, pinned, rootSet);
}

/** Mark the biggest subtrees that are nothing but merged originals (and the groups holding them). Returns whether this is one. */
function findStill(o: THREE.Object3D, pinned: Set<THREE.Object3D>, roots: Set<THREE.Object3D>): boolean {
  const plain = !pinned.has(o) && !roots.has(o) && !o.userData.dynamic && (isMergedPart(o) || (o.children.length > 0 && (o.type === "Group" || o.type === "Object3D")));
  const still = o.children.map((c) => findStill(c, pinned, roots));
  if (plain && still.every(Boolean)) {
    // Something hung on it later may move.
    o.addEventListener("childadded", () => unmarkStill(o));
    return markStill(o), true;
  }
  return false;
}

/**
 * Everything a builder handed back for the world to drive (a gong to swing,
 * a desk's anchors, a board's faces): kept out of merging. `group`s (the
 * desks themselves) and the roots are not pins.
 */
export function pinsOf(things: unknown[], roots: THREE.Object3D[] = []): Set<THREE.Object3D> {
  const pins = new Set<THREE.Object3D>();
  const seen = new Set<unknown>(roots);
  const walk = (v: unknown, depth: number): void => {
    if (!v || typeof v !== "object" || seen.has(v) || depth > 6) return;
    seen.add(v);
    if (v instanceof THREE.Object3D) {
      pins.add(v);
      return;
    }
    if (v instanceof THREE.Material || v instanceof THREE.Texture || v instanceof THREE.BufferGeometry || ArrayBuffer.isView(v)) return;
    if (typeof HTMLElement !== "undefined" && v instanceof HTMLElement) return;
    const values = v instanceof Map || v instanceof Set ? [...v.values()] : Array.isArray(v) ? v : Object.entries(v).filter(([k]) => k !== "group").map(([, x]) => x);
    for (const x of values) walk(x, depth + 1);
  };
  for (const t of things) walk(t, 0);
  return pins;
}

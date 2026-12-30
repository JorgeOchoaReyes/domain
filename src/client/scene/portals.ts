import * as THREE from "three";
import { DOOR_HEIGHT, FLOOR, OFFICE_HALL_DOORS, WALL_T, WEST_DOORS, WEST_WINDOWS } from "../../shared/layout.js";

/**
 * Seeing through doorways. From the work floor, everything past its south and
 * west walls — the hallway, the lobby, mission control, the atrium — shows
 * only through a few doors and windows, yet all of it that lay ahead of you
 * was drawn, wall or no wall. Here each still thing past a wall is drawn only
 * if a straight line from your eye reaches it through an opening.
 *
 * It's done with the thing's layers, not its `visible`: nothing else about it
 * changes, and nothing that watches `visible` (see mergeStatic) notices.
 */

/** An opening in a wall: a rectangle on the plane x = at (or z = at). */
export interface Opening {
  axis: "x" | "z";
  at: number;
  /** Along the wall… */
  a0: number;
  a1: number;
  /** …and up. */
  y0: number;
  y1: number;
}

const south: Opening[] = OFFICE_HALL_DOORS.map((d) => ({ axis: "z", at: FLOOR.maxZ, a0: d.x0, a1: d.x1, y0: 0, y1: DOOR_HEIGHT }));
const west: Opening[] = [
  ...Object.values(WEST_DOORS).map((d): Opening => ({ axis: "x", at: FLOOR.minX, a0: d.z0, a1: d.z1, y0: 0, y1: DOOR_HEIGHT })),
  ...WEST_WINDOWS.map((w): Opening => ({ axis: "x", at: FLOOR.minX, a0: w.z0, a1: w.z1, y0: 0.9, y1: 3.2 })),
];
export const OPENINGS = { south, west };

type Pt = { x: number; y: number; z: number };

/** Whether any of a box past the wall might be seen from `eye` through the opening (never wrongly "no"). */
export function through(eye: Pt, o: Opening, min: Pt, max: Pt): boolean {
  const x = o.axis === "x";
  const e = x ? eye.x : eye.z;
  const depth = Math.abs(o.at - e);
  // Right in the doorway, you see it all.
  if (depth < 0.6) return true;
  const d0 = Math.abs((x ? min.x : min.z) - e);
  const d1 = Math.abs((x ? max.x : max.z) - e);
  const near = Math.min(d0, d1);
  const far = Math.max(d0, d1);
  const ea = x ? eye.z : eye.x;
  // Four planes through your eye, one along each edge: is its most inward corner still outside?
  const over = (edge: number, lo: number) => lo * depth > edge * (edge > 0 ? far : near);
  const under = (edge: number, hi: number) => hi * depth < edge * (edge < 0 ? far : near);
  return !(
    over(o.a1 - ea, (x ? min.z : min.x) - ea) ||
    under(o.a0 - ea, (x ? max.z : max.x) - ea) ||
    over(o.y1 - eye.y, min.y - eye.y) ||
    under(o.y0 - eye.y, max.y - eye.y)
  );
}

interface Thing {
  o: THREE.Object3D;
  box: THREE.Box3;
  past: readonly Opening[];
}

export class Portals {
  private things: Thing[] = [];
  /** Left out of the picture just now. */
  private out: THREE.Object3D[] = [];
  private on = false;
  /** How many it left out just now (for the perf scripts). */
  get skipped(): number {
    return this.out.length;
  }

  /**
   * Out of sight still casts a shadow (the wing's roof keeps the sun off the desks):
   * they're put back for the shadows, which are drawn once what's in the picture is settled.
   */
  keepShadows(renderer: THREE.WebGLRenderer): void {
    const map = renderer.shadowMap as unknown as { render(...a: unknown[]): void };
    const draw = map.render;
    map.render = (...a) => {
      for (const o of this.out) o.layers.mask = 1;
      draw.apply(map, a);
      for (const o of this.out) o.layers.mask = 0;
    };
  }

  /** Everything still in these groups that's wholly past one of the work floor's walls. */
  collect(groups: THREE.Object3D[]): void {
    const box = new THREE.Box3();
    for (const g of groups)
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || (o as THREE.InstancedMesh).isInstancedMesh || !o.frustumCulled || o.layers.mask !== 1 || !m.geometry?.attributes.position) return;
        box.setFromObject(o);
        if (box.isEmpty()) return;
        // (Round the corner of both walls, it may show through either: always drawn.)
        const past = box.min.z > FLOOR.maxZ + WALL_T / 2 && box.min.x > FLOOR.minX - WALL_T ? south : box.max.x < FLOOR.minX - WALL_T / 2 ? west : null;
        if (!past) return;
        // (A little to spare, for what turns or sways in place.)
        this.things.push({ o, box: box.clone().expandByScalar(0.25), past });
      });
  }

  /** Before drawing: from the work floor, leave out what no opening shows. */
  update(eye: THREE.Vector3, fromFloor: boolean): void {
    if (!fromFloor && !this.on) return;
    this.on = fromFloor;
    this.out.length = 0;
    for (const t of this.things) {
      const seen = !fromFloor || t.past.some((o) => through(eye, o, t.box.min, t.box.max));
      t.o.layers.mask = seen ? 1 : 0;
      if (!seen) this.out.push(t.o);
    }
  }
}

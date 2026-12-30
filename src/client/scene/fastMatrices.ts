import * as THREE from "three";

/**
 * Cheaper world matrices. three.js recomputes every object's matrix every
 * frame (compose the local matrix, multiply by the parent's), moving or not —
 * and the office is thousands of objects that almost never move. This does
 * the same work only where something changed:
 *
 * - an object's local matrix is recomposed only when its position, rotation
 *   or scale changed since the last time;
 * - its world matrix is recomputed only when that happened, or its parent's
 *   world matrix changed;
 * - a hidden object's children are skipped altogether unless something above
 *   them moved — what moved inside while hidden is caught up when it shows.
 *
 * - furniture that was merged and never moves (`markStill`, see mergeStatic) is
 *   looked over once every few frames rather than every one.
 *
 * The results are exactly three's (see tests/matrices.test.ts). Installed
 * once, for every Object3D, by importing this module.
 */

/** `__onMove`: told when this object's position, rotation or scale changed (see mergeStatic). */
type Tracked = THREE.Object3D & { __prs?: Float64Array; __onMove?: () => void; __still?: boolean };

/** How often still things are looked over, in frames (each on its own turn, so the work's spread out). */
const STILL_EVERY = 16;
let turn = 0;

/** Nothing in here moves: look it over now and then, instead of every frame. */
export function markStill(o: THREE.Object3D): void {
  (o as Tracked).__still = true;
}

/** Something in here changed: back to every frame, for it and everything it's in. */
export function unmarkStill(o: THREE.Object3D | null): void {
  for (let x = o as Tracked | null; x; x = x.parent as Tracked | null) x.__still = false;
}

function changed(o: Tracked): boolean {
  const p = o.position;
  const q = o.quaternion;
  const s = o.scale;
  let c = o.__prs;
  if (c && c[0] === p.x && c[1] === p.y && c[2] === p.z && c[3] === q.x && c[4] === q.y && c[5] === q.z && c[6] === q.w && c[7] === s.x && c[8] === s.y && c[9] === s.z) return false;
  c ??= o.__prs = new Float64Array(10);
  c[0] = p.x;
  c[1] = p.y;
  c[2] = p.z;
  c[3] = q.x;
  c[4] = q.y;
  c[5] = q.z;
  c[6] = q.w;
  c[7] = s.x;
  c[8] = s.y;
  c[9] = s.z;
  return true;
}

export function installFastMatrices(): void {
  const proto = THREE.Object3D.prototype as THREE.Object3D & { __fastMatrices?: boolean };
  if (proto.__fastMatrices) return;
  proto.__fastMatrices = true;
  proto.updateMatrixWorld = function (this: Tracked, force?: boolean): void {
    if (this.parent === null) turn++;
    if (this.matrixAutoUpdate && changed(this)) {
      this.matrix.compose(this.position, this.quaternion, this.scale);
      this.matrixWorldNeedsUpdate = true;
      this.__onMove?.();
    }
    if (this.matrixWorldNeedsUpdate || force) {
      if (this.matrixWorldAutoUpdate === true) {
        if (this.parent === null) this.matrixWorld.copy(this.matrix);
        else this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
      }
      this.matrixWorldNeedsUpdate = false;
      force = true;
    }
    // Hidden, and nothing above it moved: its children can wait until it shows.
    if (!this.visible && !force) return;
    const children = this.children;
    for (let i = 0, l = children.length; i < l; i++) {
      const c = children[i] as Tracked;
      if (!force && c.__still === true && (c.id + turn) % STILL_EVERY !== 0) continue;
      c.updateMatrixWorld(force);
    }
  };
  // Asking where something is (getWorldPosition, raycasts…) comes through here. Three's own marks
  // the thing and everything it's in as changed — the scene too, so one look at one label had the
  // whole office recomputed at the next draw. Only what did change is marked.
  proto.updateWorldMatrix = function (this: Tracked, up: boolean, down: boolean): void {
    const parent = this.parent;
    if (up && parent !== null && parent.matrixWorldAutoUpdate === true) parent.updateWorldMatrix(true, false);
    if (this.matrixAutoUpdate && changed(this)) {
      this.matrix.compose(this.position, this.quaternion, this.scale);
      this.matrixWorldNeedsUpdate = true;
      this.__onMove?.();
    }
    if (this.matrixWorldAutoUpdate === true) {
      if (parent === null) this.matrixWorld.copy(this.matrix);
      else this.matrixWorld.multiplyMatrices(parent.matrixWorld, this.matrix);
    }
    if (down) for (const c of this.children) c.updateWorldMatrix(false, true);
  };
}

installFastMatrices();

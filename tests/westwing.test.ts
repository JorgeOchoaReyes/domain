import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ATRIUM, BREAK_SPOTS, DESKS, DESK_BY_ID, DESK_SIZE, FLOOR, GARDEN, MISSION, MORE_PLACES, WEST, WORK_SPOTS,
  cameraOccluders, deskSeat, floorOf, glassWalls, inWest, isIndoors, lineSpot, roomAt, route, wallRects, waitSpot,
} from "../src/shared/layout.ts";

type P = { x: number; z: number };
type R = { minX: number; maxX: number; minZ: number; maxZ: number };
/** Whether the walk from a to b goes through a box (grown by r). */
function crosses(a: P, b: P, r: R, grow: number): boolean {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05);
  for (let i = 0; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n;
    const z = a.z + ((b.z - a.z) * i) / n;
    if (x > r.minX - grow && x < r.maxX + grow && z > r.minZ - grow && z < r.maxZ + grow) return true;
  }
  return false;
}
const solids: R[] = [
  ...wallRects(),
  ...glassWalls(),
  { minX: ATRIUM.tree.x - ATRIUM.tree.r, maxX: ATRIUM.tree.x + ATRIUM.tree.r, minZ: ATRIUM.tree.z - ATRIUM.tree.r, maxZ: ATRIUM.tree.z + ATRIUM.tree.r },
];
const desks: R[] = DESKS.filter((d) => floorOf(d.x) === 1).map((d) => ({ minX: d.x - DESK_SIZE.width / 2, maxX: d.x + DESK_SIZE.width / 2, minZ: d.z - DESK_SIZE.depth / 2, maxZ: d.z + DESK_SIZE.depth / 2 }));

test("the wing's rooms are indoors, on the ground floor, right through their doorways", () => {
  assert.equal(roomAt(MISSION.spot.x, MISSION.spot.z).id, "mission");
  assert.equal(roomAt(-25, 5).id, "atrium");
  assert.equal(roomAt(FLOOR.minX - 0.15, 0).id, "mission", "in the doorway, not outside");
  assert.equal(roomAt(-34, 0).id, "outside");
  for (const id of ["mission", "atrium"]) {
    const p = MORE_PLACES.find((x) => x.id === id)!;
    assert.equal(roomAt(p.x, p.z).id, id);
    assert.ok(isIndoors(p.x, p.z) && floorOf(p.x) === 1);
  }
  assert.ok(GARDEN.spot.z < WEST.minZ - 1.5, "room to stand at the garden behind it");
});

test("workers walk to the atrium and back through its door: no walls, no desks, no tree", () => {
  const breaks = BREAK_SPOTS.filter(inWest);
  assert.ok(breaks.length >= 4);
  const starts: P[] = [...["desk-1", "desk-4", "desk-7", "desk-13", "desk-17", "desk-22"].map((id) => deskSeat(DESK_BY_ID.get(id)!, 0.93)), waitSpot(0), lineSpot(0), lineSpot(3)];
  for (const s of starts) {
    for (const b of breaks) {
      for (const [from, to] of [[s, b], [b, s]]) {
        let at: P = from;
        for (const p of route(from, to)) {
          for (const w of solids) assert.ok(!crosses(at, p, w, 0.05), `${JSON.stringify(from)} → ${JSON.stringify(to)}: ${JSON.stringify(at)} → ${JSON.stringify(p)} hits ${JSON.stringify(w)}`);
          for (const d of desks) assert.ok(!crosses(at, p, d, 0), `${JSON.stringify(from)} → ${JSON.stringify(to)} walks through a desk`);
          at = p;
        }
        assert.ok(Math.hypot(at.x - to.x, at.z - to.z) < 1e-9);
      }
    }
  }
  // From one room to the other, through the opening between them.
  let at: P = MISSION.spot;
  for (const p of route(MISSION.spot, breaks[0])) {
    for (const w of solids) assert.ok(!crosses(at, p, w, 0.05));
    at = p;
  }
});

test("a camera in the wing is clear of the walls, and its glass can be looked through", () => {
  const blocked = (x: number, y: number, z: number) => cameraOccluders().some((c) => x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ && y > c.minY && y < c.maxY);
  assert.ok(!blocked(-25, 2, 0) && !blocked(-20, 2, 8));
  assert.ok(blocked(-32.1, 2, -5), "Mission control's west wall is solid");
  assert.ok(!blocked(-32.1, 2, 8), "the atrium's is glass");
  assert.ok(blocked(-32.1, 0.2, 8), "over a sill");
  assert.ok(WORK_SPOTS.filter((s) => inWest(s.sit)).length === 2);
});

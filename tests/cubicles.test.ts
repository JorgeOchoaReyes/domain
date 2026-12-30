import { test } from "node:test";
import assert from "node:assert/strict";
import { BREAK_SPOTS, CUBICLE, DESKS, cubiclePanels, deskSeat, floorOf, lineSpot, route, seesAcrossHall, waitSpot, wallRects, type WalkPt } from "../src/shared/layout.ts";

type Pt = { x: number; z: number };
const panels = DESKS.flatMap((d) => cubiclePanels(d));

/** Whether walking a→b, with a body this wide, touches a box. */
function crosses(a: Pt, b: Pt, box: { minX: number; maxX: number; minZ: number; maxZ: number }, r: number): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const [p, d, lo, hi] of [
    [a.x, b.x - a.x, box.minX - r, box.maxX + r],
    [a.z, b.z - a.z, box.minZ - r, box.maxZ + r],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (p <= lo || p >= hi) return false;
      continue;
    }
    const [n, f] = [(lo - p) / d, (hi - p) / d].sort((x, y) => x - y);
    t0 = Math.max(t0, n);
    t1 = Math.min(t1, f);
  }
  return t0 < t1;
}

test("every desk is a cubicle, sharing walls with its neighbours", () => {
  for (const d of DESKS) assert.equal(cubiclePanels(d).length, 5);
  const key = (p: (typeof panels)[number]) => `${p.kind}|${((p.minX + p.maxX) / 2).toFixed(2)}|${((p.minZ + p.maxZ) / 2).toFixed(2)}`;
  const one = cubiclePanels(DESKS[0]).map(key);
  const next = cubiclePanels(DESKS[1]).map(key);
  assert.equal(one.filter((k) => next.includes(k)).length, 1, "one wall between neighbours");
  assert.ok(CUBICLE.door > 1, "a doorway you fit through");
});

test("nobody walks through a cubicle wall: from every desk to everywhere workers go, and back", () => {
  const seats = DESKS.map((d) => ({ id: d.id, at: deskSeat(d, 0.93) }));
  const places: Pt[] = [lineSpot(0), waitSpot(0), ...BREAK_SPOTS, ...["desk-1", "desk-4", "desk-7", "desk-14", "desk-17", "desk-23", "desk-25", "desk-32", "desk-40"].map((id) => seats.find((s) => s.id === id)!.at)];
  const bad: string[] = [];
  for (const { id, at } of seats) {
    for (const [i, place] of places.entries()) {
      for (const [from, to] of [
        [at, place],
        [place, at],
      ]) {
        if (from === to) continue;
        let p: Pt = from;
        for (const q of route(from, to) as WalkPt[]) {
          if (!q.lift && floorOf(p.x) === floorOf(q.x) && panels.some((b) => crosses(p, q, b, 0.2))) bad.push(`${id} place ${i}: ${p.x.toFixed(1)},${p.z.toFixed(1)} → ${q.x.toFixed(1)},${q.z.toFixed(1)}`);
          p = q;
        }
      }
    }
  }
  assert.deepEqual([...new Set(bad)].slice(0, 12), []);
});

test("across the hallway you see into a room only through a door: never hidden while a straight line gets there", () => {
  const clear = (a: Pt, b: Pt) => wallRects().every((w) => !crosses(a, b, w, 0));
  const inside = { kitchen: [-17, -10], standup: [-8, -1], game: [7, 17] } as const;
  let hidden = 0;
  for (const room of ["kitchen", "standup", "game"] as const) {
    for (let x = -17; x <= 17; x += 2) {
      for (let z = -12; z <= 12; z += 2) {
        const eye = { x, z };
        const sees = seesAcrossHall(eye, room);
        if (!sees) hidden++;
        for (let tx = inside[room][0]; tx <= inside[room][1]; tx += 0.5) {
          for (const tz of [17, 20, 24, 28]) {
            const spot = { x: tx, z: tz };
            if (!clear(eye, spot)) continue;
            assert.ok(sees, `${room} from ${x},${z}`);
            assert.ok(seesAcrossHall(spot, room), `the office from the ${room} at ${tx},${tz}`);
          }
        }
      }
    }
  }
  assert.ok(hidden > 100, `mostly out of sight (${hidden})`);
});

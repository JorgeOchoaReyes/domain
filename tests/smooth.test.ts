import { test } from "node:test";
import assert from "node:assert/strict";
import { COARSEST, LOOK, Pace } from "../src/client/scene/pace.ts";
import { OPENINGS, through, type Opening } from "../src/client/scene/portals.ts";

const run = (p: Pace, ms: number, looks: number) => {
  const out: string[] = [];
  for (let i = 0; i < looks * LOOK; i++) {
    const c = p.frame(ms);
    if (c) out.push(c);
  }
  return out;
};

test("slow frames: a coarser picture first, a lower quality only when that isn't enough", () => {
  const p = new Pace();
  assert.deepEqual(run(p, 30, 3), ["scale", "scale", "scale"]);
  assert.equal(p.scale, COARSEST);
  assert.deepEqual(run(p, 30, 4), ["drop"]);
});

test("smooth again: finer bit by bit, and never back and forth over what was too much", () => {
  const p = new Pace();
  run(p, 30, 2);
  assert.equal(p.scale, 0.8);
  run(p, 16.7, 6);
  assert.equal(p.scale, 0.9);
  run(p, 30, 1);
  assert.equal(p.scale, 0.8, "0.9 was too much");
  run(p, 16.7, 40);
  assert.equal(p.scale, 0.8, "so it stays");
  p.reset();
  assert.equal(p.scale, 1);
});

test("an all-right rate changes nothing, and a hidden tab isn't slowness", () => {
  const p = new Pace();
  assert.deepEqual(run(p, 18.5, 20), []);
  assert.deepEqual(run(p, 1000, 5), []);
  assert.equal(p.scale, 1);
});

test("through a doorway: what a straight line reaches is never left out", () => {
  let seen = 0;
  let left = 0;
  let seed = 7;
  const rnd = (a: number, b: number) => a + (b - a) * ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const o of [...OPENINGS.south, ...OPENINGS.west] as Opening[]) {
    const out = o.axis === "z" ? 1 : -1;
    for (let i = 0; i < 4000; i++) {
      const depth = rnd(0.7, 25);
      const e = { a: rnd(-12, 12), y: rnd(0.5, 3) };
      // A line from your eye through a point of the opening, on to somewhere past it…
      const hit = { a: rnd(o.a0, o.a1), y: rnd(o.y0, o.y1) };
      const k = rnd(1.05, 3);
      const at = (d: number, a: number, y: number) => (o.axis === "z" ? { x: a, y, z: o.at + out * d } : { x: o.at + out * d, y, z: a });
      const eye = at(-depth, e.a, e.y);
      const p = at(depth * (k - 1), e.a + (hit.a - e.a) * k, e.y + (hit.y - e.y) * k);
      // …reaches a box that has that point in it.
      const r = rnd(0.05, 2);
      const box = (c: { x: number; y: number; z: number }, h: number) => [{ x: c.x - h, y: c.y - h, z: c.z - h }, { x: c.x + h, y: c.y + h, z: c.z + h }] as const;
      // (Never reaching back through the wall: such things are always drawn.)
      const h = Math.min(r, depth * (k - 1));
      const off = { x: p.x + (o.axis === "z" ? h * 0.9 : 0), y: p.y - h * 0.9, z: p.z + (o.axis === "x" ? h * 0.9 : 0) };
      assert.ok(through(eye, o, ...box(off, h)));
      if (through(eye, o, ...box(at(rnd(1, 14), rnd(-30, 30), rnd(0, 4)), 0.5))) seen++;
      else left++;
    }
  }
  assert.ok(left > seen * 3, `most of what's past a wall is behind the wall (${left} to ${seen})`);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPipeline, currentGoal, readyWorkers } from "../src/shared/pipeline.ts";
import type { Desk, Presentation, Report, Worker } from "../src/shared/protocol.ts";
import type { Goal, GoalTask } from "../src/shared/progress.ts";

const task = (id: string, over: Partial<GoalTask> = {}): GoalTask => ({ id, title: `Task ${id}`, status: "todo", deskId: null, doneAt: null, ...over });
const goal = (tasks: GoalTask[], over: Partial<Goal> = {}): Goal =>
  ({ id: "g1", title: "Beta", why: "", kind: "build", createdBy: "me", createdAt: 0, doneAt: null, tasks, planningDesk: null, ship: null, shippedAt: null, deck: null, ...over }) as Goal;
const desk = (id: string, over: Partial<Worker> | null = {}): Desk =>
  ({ id, label: id, x: 0, z: 0, rotY: 0, worker: over && ({ id: `w-${id}`, agent: "claude", hiredBy: "me", status: "idle", activity: "Idle", report: null, model: "", leash: "ask", branch: null, identity: null, ...over } as Worker) }) as Desk;
const report = (over: Partial<Report> = {}): Report => ({ status: "ready", title: "Done", summary: "", slides: [], at: 0, ...over });
const inLine = (deskId: string, r: Report | null): Presentation => ({ deskId, workerId: `w-${deskId}`, agent: "claude", hiredBy: "me", report: r, order: 0 });
const build = (g: Goal, desks: Desk[], line: Presentation[] = [], goals = [g]) => buildPipeline(g, desks, goals, line, { now: 600_000 });

test("each task is in the lane it's really in", () => {
  const g = goal([
    task("a"),
    task("b", { status: "doing", deskId: "desk-1", run: { startedAt: 0, deadline: null, timeUp: false, planApproved: false } }),
    task("c", { status: "review", deskId: "desk-2" }),
    task("d", { status: "review", deskId: "desk-3" }),
    task("e", { status: "done" }),
  ]);
  const p = build(g, [desk("desk-1", { status: "working", doing: "Editing math.js" }), desk("desk-2"), desk("desk-3")], [
    inLine("desk-2", report({ check: { status: "running", command: "npm test", exitCode: null, ms: 0, tail: "" } })),
    inLine("desk-3", report({ check: { status: "pass", command: "npm test", exitCode: 0, ms: 5, tail: "" } })),
  ]);
  assert.deepEqual(p.cards.map((c) => c.lane), ["todo", "build", "check", "review", "done"]);
  assert.equal(p.cards[1].note, "Editing math.js");
  assert.equal(p.cards[1].minutes, 10);
  assert.ok(p.progress > 0.5 && p.progress < 0.6);
});

test("the bottleneck is what costs most: a stopped worker, then reviews, then idle hands", () => {
  const tasks = [task("a"), task("b", { status: "doing", deskId: "desk-1" }), task("c", { status: "review", deskId: "desk-2" })];
  const free = desk("desk-3");
  const line = [inLine("desk-2", report())];
  const asking = build(goal(tasks), [desk("desk-1", { status: "waiting", asking: "Which port?" }), desk("desk-2"), free], line);
  assert.equal(asking.bottleneck.kind, "answer");
  assert.equal(asking.bottleneck.deskId, "desk-1");
  assert.equal(asking.cards[1].note, "Which port?");
  const review = build(goal(tasks), [desk("desk-1", { status: "working" }), desk("desk-2"), free], line);
  assert.equal(review.bottleneck.kind, "review");
  const assign = build(goal(tasks.slice(0, 2)), [desk("desk-1", { status: "working" }), free]);
  assert.equal(assign.bottleneck.kind, "assign");
  const flowing = build(goal(tasks.slice(0, 2)), [desk("desk-1", { status: "working" })]);
  assert.equal(flowing.bottleneck.kind, "flowing");
});

test("handing out: one task each, saved tasks to who they're saved for, never someone busy elsewhere", () => {
  const g = goal([task("a"), task("b", { for: "desk-2" }), task("c"), task("d", { offered: "desk-4" })]);
  const other = goal([task("x", { status: "doing", deskId: "desk-3" })], { id: "g2" });
  const p = build(g, [desk("desk-1"), desk("desk-2"), desk("desk-3"), desk("desk-4"), desk("desk-5", { status: "asleep" })], [], [g, other]);
  assert.deepEqual(p.handouts.map((h) => `${h.taskId}→${h.deskId}`).sort(), ["a→desk-1", "b→desk-2"]);
  assert.equal(p.cards[2].action, null, "nobody left for it");
  assert.equal(p.cards[3].action, null, "an offer is yours to answer");
  // Saved for someone who's busy: it waits for them, not for whoever's free.
  const waits = build(goal([task("a", { for: "desk-2" })]), [desk("desk-1"), desk("desk-2", { status: "working" })]);
  assert.deepEqual(waits.handouts, []);
  // Only workers you may direct.
  assert.deepEqual(buildPipeline(g, [desk("desk-1")], [g], [], { mayDirect: () => false }).handouts, []);
});

test("a task whose worker left, or is asleep, says so", () => {
  const g = goal([task("a", { status: "doing", deskId: "desk-1" }), task("b", { status: "doing", deskId: "desk-2" })]);
  const p = build(g, [desk("desk-1", null), desk("desk-2", { status: "asleep" })]);
  assert.ok(p.cards[0].blocked && p.cards[0].action === null);
  assert.deepEqual(p.cards[1].action, { kind: "wake", deskId: "desk-2" });
  assert.equal(p.bottleneck.kind, "wake");
});

test("from nothing to shipped, there's always a next step", () => {
  const d = [desk("desk-1")];
  assert.equal(build(goal([]), []).bottleneck.kind, "hire");
  assert.equal(build(goal([]), d).bottleneck.kind, "plan");
  assert.equal(build(goal([], { planningDesk: "desk-1" }), d).bottleneck.kind, "flowing");
  assert.equal(build(goal([task("a", { status: "done" })]), d).bottleneck.kind, "ship");
  const shipped = build(goal([task("a", { status: "done" })], { shippedAt: 1 }), d);
  assert.equal(shipped.bottleneck.kind, "shipped");
  assert.equal(shipped.progress, 1);
});

test("the goal in play, and who's ready", () => {
  const done = goal([], { id: "old", shippedAt: 1, doneAt: 1 });
  const open = goal([], { id: "new" });
  assert.equal(currentGoal([done, open])?.id, "new");
  assert.equal(currentGoal([done, open], "old")?.id, "old");
  assert.equal(currentGoal([]), null);
  assert.deepEqual(readyWorkers([desk("a"), desk("b", { trouble: { kind: "x" } as never }), desk("c", null)], [], []), ["a"]);
});

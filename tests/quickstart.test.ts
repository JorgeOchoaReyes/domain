import { test } from "node:test";
import assert from "node:assert/strict";
import { Rollout, helpersReady, staffFor } from "../src/shared/quickstart.ts";
import type { AgentsState } from "../src/shared/agents.ts";
import type { Desk, Worker } from "../src/shared/protocol.ts";
import type { Goal, GoalTask } from "../src/shared/progress.ts";

const desk = (id: string, status: Worker["status"] | null = null): Desk =>
  ({ id, label: id, worker: status && { id: `w-${id}`, agent: "claude", hiredBy: "me", status, activity: "", report: null, model: "", leash: "ask", branch: null, identity: null } }) as unknown as Desk;
const task = (id: string, over: Partial<GoalTask> = {}): GoalTask => ({ id, title: id, status: "todo", deskId: null, doneAt: null, ...over });
const goal = (id: string, title: string, tasks: GoalTask[], over: Partial<Goal> = {}): Goal =>
  ({ id, title, why: "", kind: "build", createdBy: "me", createdAt: 0, doneAt: null, tasks, planningDesk: null, ship: null, shippedAt: null, deck: null, ...over }) as Goal;

test("which helpers there are: unknown at first, then what's installed; a demo always has one", () => {
  const state = { installed: { claude: false, codex: true, gemini: true, opencode: false } } as AgentsState;
  assert.equal(helpersReady(null, false), null);
  assert.deepEqual(helpersReady(state, false), ["codex", "gemini"]);
  assert.deepEqual(helpersReady({ installed: { claude: false, codex: false, gemini: false, opencode: false } } as AgentsState, false), []);
  assert.deepEqual(helpersReady(null, true), ["claude"]);
});

test("as many helpers as there are steps, up to three: whoever's up, then sleepers, then new ones", () => {
  const empty = ["a", "b", "c", "d"].map((id) => desk(id));
  assert.deepEqual(staffFor(1, empty), { wake: [], hire: ["a"] });
  assert.deepEqual(staffFor(9, empty), { wake: [], hire: ["a", "b", "c"] });
  assert.deepEqual(staffFor(3, [desk("a", "idle"), desk("b", "asleep"), desk("c"), desk("d")]), { wake: ["b"], hire: ["c"] });
  assert.deepEqual(staffFor(2, [desk("a", "idle"), desk("b", "booting"), desk("c", "asleep"), desk("d")]), { wake: [], hire: [] });
  assert.deepEqual(staffFor(2, [desk("a", "working"), desk("b", "presenting"), desk("c"), desk("d")]), { wake: [], hire: ["c", "d"] }, "busy people don't count");
  assert.deepEqual(staffFor(2, [desk("bay-1"), desk("a")], [], [], ["bay-1"]), { wake: [], hire: ["a"] }, "never at the interns' bay");
});

test("the rollout follows the new goal, and each step goes out once, as people come free", () => {
  const old = goal("g0", "Dark mode", [task("x")]);
  const r = new Rollout("  Dark   mode ", new Set(["g0"]));
  assert.deepEqual(r.next([old], [desk("a", "idle")], []), { moves: [], done: false }, "an older goal of the same name isn't it");
  const g = goal("g1", "Dark mode", [task("t1"), task("t2")]);
  assert.deepEqual(r.next([old, g], [desk("a", "booting"), desk("b", "booting")], []).moves, [], "still starting up");
  const first = r.next([old, g], [desk("a", "idle"), desk("b", "booting")], []);
  assert.deepEqual(first, { moves: [{ taskId: "t1", deskId: "a" }], done: false });
  assert.deepEqual(r.next([old, g], [desk("a", "idle"), desk("b", "booting")], []).moves, [], "not sent twice while the office catches up");
  const going = goal("g1", "Dark mode", [task("t1", { status: "doing", deskId: "a" }), task("t2")]);
  assert.deepEqual(r.next([old, going], [desk("a", "working"), desk("b", "idle")], []), { moves: [{ taskId: "t2", deskId: "b" }], done: true });
});

test("a step you take back isn't handed out again; a goal that's gone ends it", () => {
  const r = new Rollout("G", new Set());
  const g = goal("g1", "G", [task("t1"), task("t2")]);
  r.next([g], [desk("a", "idle")], []);
  assert.deepEqual(r.next([g], [], []).moves, []);
  assert.equal(r.next([], [desk("a", "idle")], []).done, true);
});

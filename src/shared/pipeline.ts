import type { Desk, Presentation } from "./protocol.js";
import { goalProgress, goalStage, type Goal, type GoalTask, type LoopStage } from "./progress.js";

/**
 * The pipeline: every task of a goal, end to end, in the lane it's really in
 * — to do, building, being checked, waiting for your review, done — with what
 * (if anything) is holding it up and the one thing that moves it on. Worked
 * out from the office's live state, so the window, the wall in Mission
 * control and the rocket beside it always agree.
 */

export type Lane = "todo" | "build" | "check" | "review" | "done";
export const LANES: readonly { id: Lane; label: string; icon: string; color: string }[] = [
  { id: "todo", label: "To do", icon: "📋", color: "#8ecae6" },
  { id: "build", label: "Building", icon: "⌨️", color: "#ffd166" },
  { id: "check", label: "Checking", icon: "🧪", color: "#5bc0eb" },
  { id: "review", label: "Your review", icon: "🎤", color: "#c77dff" },
  { id: "done", label: "Done", icon: "✅", color: "#06d6a0" },
];

/** What moves a task on. */
export type CardAction =
  | { kind: "assign"; deskId: string }
  | { kind: "hire" }
  | { kind: "wake"; deskId: string }
  | { kind: "answer"; deskId: string }
  | { kind: "watch"; deskId: string }
  | { kind: "review"; deskId: string };

export interface PipelineCard {
  task: GoalTask;
  lane: Lane;
  /** Whoever's on it. */
  deskId: string | null;
  /** What's happening to it right now, in a few words. */
  note: string;
  /** It can't move without you. */
  blocked: boolean;
  /** Minutes since it was handed out (while it's open), or null. */
  minutes: number | null;
  action: CardAction | null;
}

/** What's holding the goal up most, and what to do about it. */
export interface Bottleneck {
  kind: "answer" | "review" | "assign" | "hire" | "wake" | "plan" | "ship" | "flowing" | "shipped";
  text: string;
  /** The desk to go to, for an answer or a sleeper. */
  deskId?: string;
}

export interface Pipeline {
  goal: Goal;
  stage: LoopStage;
  cards: PipelineCard[];
  lanes: Record<Lane, PipelineCard[]>;
  bottleneck: Bottleneck;
  /** Waiting tasks and who'd take each: what "Hand out" does in one go. */
  handouts: { taskId: string; deskId: string }[];
  /** How far along it is, 0–1: each lane counts for part of a task, so work in review is nearly there. */
  progress: number;
}

/** How much of a task each lane stands for. */
const WORTH: Record<Lane, number> = { todo: 0, build: 0.35, check: 0.7, review: 0.8, done: 1 };

/** The goal in play: the session's, or the first that's still open, or the latest. */
export function currentGoal(goals: readonly Goal[], sessionGoalId?: string | null): Goal | null {
  return goals.find((g) => g.id === sessionGoalId) ?? goals.find((g) => !g.shippedAt && !g.doneAt) ?? goals.find((g) => !g.shippedAt) ?? goals[0] ?? null;
}

/** Desks whose worker could start a task this moment: awake, idle, nothing on, nothing wrong. */
export function readyWorkers(desks: readonly Desk[], goals: readonly Goal[], line: readonly Presentation[]): string[] {
  const busy = new Set(line.map((l) => l.deskId));
  for (const g of goals) {
    for (const t of g.tasks) {
      if (t.deskId && t.status !== "done") busy.add(t.deskId);
      // An offer's waiting on your answer: that worker is spoken for.
      if (t.offered) busy.add(t.offered);
    }
    if (g.planningDesk) busy.add(g.planningDesk);
    if (g.huddle) [g.huddle.plannerDesk, ...g.huddle.deskIds].forEach((d) => busy.add(d));
    if (g.ship?.status === "running" && g.ship.deskId) busy.add(g.ship.deskId);
  }
  return desks.filter((d) => d.worker && !busy.has(d.id) && (d.worker.status === "idle" || d.worker.status === "done") && !d.worker.asking && !d.worker.trouble).map((d) => d.id);
}

function cardFor(task: GoalTask, desks: readonly Desk[], line: readonly Presentation[], now: number): Omit<PipelineCard, "action"> & { action: CardAction | null } {
  const base = { task, deskId: task.deskId, minutes: task.run && task.status !== "done" ? Math.max(0, Math.round((now - task.run.startedAt) / 60_000)) : null };
  if (task.status === "done") return { ...base, lane: "done", note: task.took ? `took ${Math.max(1, Math.round(task.took.minutes))} min` : "", blocked: false, action: null };
  if (task.status === "todo") return { ...base, lane: "todo", note: task.offered ? "someone's offered to take it" : "waiting for someone", blocked: false, action: null };
  const deskId = task.deskId;
  const worker = desks.find((d) => d.id === deskId)?.worker ?? null;
  // Handed out, but whoever had it has gone: it needs someone new.
  if (!deskId || !worker) return { ...base, lane: "build", note: "nobody's on it any more", blocked: true, action: null };
  if (worker.status === "asleep") return { ...base, lane: "build", note: "its worker is asleep", blocked: true, action: { kind: "wake", deskId } };
  const report = line.find((l) => l.deskId === deskId)?.report ?? worker.report;
  if (report) {
    if (report.status === "blocked") return { ...base, lane: "review", note: report.question ?? "needs a decision", blocked: true, action: { kind: "review", deskId } };
    if (report.status === "plan") return { ...base, lane: "review", note: "its plan is ready to approve", blocked: true, action: { kind: "review", deskId } };
    if (report.check?.status === "running") return { ...base, lane: "check", note: `running ${report.check.command}`, blocked: false, action: { kind: "watch", deskId } };
    return { ...base, lane: "review", note: report.check?.status === "fail" ? "ready — but its checks fail" : report.check ? "ready · checks pass" : "ready", blocked: true, action: { kind: "review", deskId } };
  }
  if (worker.trouble) return { ...base, lane: "build", note: "stuck", blocked: true, action: { kind: "answer", deskId } };
  if (worker.asking || worker.status === "waiting") return { ...base, lane: "build", note: worker.asking ?? "needs your answer", blocked: true, action: { kind: "answer", deskId } };
  const said = worker.doing ?? worker.activity;
  // (A worker that's only just started says the task's own title: the card has that already.)
  const note = line.some((l) => l.deskId === deskId) ? "writing its report" : !said || said.includes(task.title) ? "on it" : said;
  return { ...base, lane: "build", note: task.run?.timeUp ? `over time · ${note}` : note, blocked: false, action: { kind: "watch", deskId } };
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function buildPipeline(
  goal: Goal,
  desks: readonly Desk[],
  goals: readonly Goal[],
  line: readonly Presentation[],
  opts: { now?: number; mayDirect?: (deskId: string) => boolean } = {},
): Pipeline {
  const now = opts.now ?? Date.now();
  const may = opts.mayDirect ?? (() => true);
  const stage = goalStage(goal);
  const cards: PipelineCard[] = goal.tasks.map((t) => cardFor(t, desks, line, now));

  // Who takes what: a task saved for someone goes to them; the goal's group comes first.
  const free = readyWorkers(desks, goals, line).filter(may);
  const group = new Set(goal.group ?? []);
  free.sort((a, b) => Number(group.has(b)) - Number(group.has(a)));
  const handouts: Pipeline["handouts"] = [];
  const open = cards.filter((c) => c.lane === "todo" && !c.task.offered);
  for (const c of open) {
    const i = c.task.for ? free.indexOf(c.task.for) : -1;
    if (i >= 0) handouts.push({ taskId: c.task.id, deskId: free.splice(i, 1)[0] });
  }
  for (const c of open) {
    if (handouts.some((h) => h.taskId === c.task.id)) continue;
    // Saved for someone who's here but busy: it waits for them.
    if (c.task.for && desks.some((d) => d.id === c.task.for && d.worker)) {
      c.note = "saved for someone who's busy";
      continue;
    }
    const deskId = free.shift();
    if (deskId) handouts.push({ taskId: c.task.id, deskId });
  }
  const staffed = desks.some((d) => d.worker);
  for (const c of open) {
    const h = handouts.find((x) => x.taskId === c.task.id);
    c.action = h ? { kind: "assign", deskId: h.deskId } : staffed ? null : { kind: "hire" };
  }

  const lanes = Object.fromEntries(LANES.map((l) => [l.id, cards.filter((c) => c.lane === l.id)])) as Record<Lane, PipelineCard[]>;
  const progress = stage === "shipped" ? 1 : cards.length ? cards.reduce((n, c) => n + WORTH[c.lane], 0) / cards.length : 0;
  return { goal, stage, cards, lanes, handouts, progress, bottleneck: bottleneckOf(goal, stage, cards, lanes, handouts, staffed) };
}

function bottleneckOf(goal: Goal, stage: LoopStage, cards: PipelineCard[], lanes: Record<Lane, PipelineCard[]>, handouts: Pipeline["handouts"], staffed: boolean): Bottleneck {
  if (stage === "shipped") return { kind: "shipped", text: goal.kind === "research" ? "Delivered. Pick the next goal at the stand-up." : "Shipped. Pick the next goal at the stand-up." };
  if (stage === "plan") {
    if (goal.planningDesk || goal.huddle) return { kind: "flowing", text: "The plan is being written — its tasks land here on their own." };
    return staffed ? { kind: "plan", text: "No tasks yet: plan the goal to start the line." } : { kind: "hire", text: "No tasks and nobody to plan them: hire someone first." };
  }
  if (stage === "ship") {
    if (goal.ship?.status === "running") return { kind: "flowing", text: "It's on its way out." };
    if (goal.ship?.status === "failed") return { kind: "ship", text: "Shipping failed — see what happened and try again." };
    return { kind: "ship", text: goal.kind === "research" ? "Everything's approved: present it." : "Everything's approved: ship it." };
  }
  // Someone stopped mid-task costs the most, then work that's finished and waiting, then work nobody has.
  const stuck = cards.filter((c) => c.action?.kind === "answer");
  if (stuck.length) return { kind: "answer", deskId: stuck[0].deskId!, text: `${count(stuck.length, "worker")} stopped, waiting on your answer.` };
  const review = lanes.review.length;
  if (review) return { kind: "review", text: `${count(review, "piece")} of finished work waiting for your review.` };
  const asleep = cards.find((c) => c.action?.kind === "wake");
  if (asleep) return { kind: "wake", deskId: asleep.deskId!, text: "A worker is asleep on the job: wake it to carry on." };
  if (handouts.length) return { kind: "assign", text: `${count(handouts.length, "task")} can start right now.` };
  const orphans = cards.filter((c) => c.lane === "build" && c.blocked && !c.action).length;
  if (orphans) return { kind: "hire", text: `${count(orphans, "task")} lost ${orphans === 1 ? "its worker" : "their workers"}: put someone new on ${orphans === 1 ? "it" : "them"}.` };
  if (lanes.todo.length && !lanes.build.length && !lanes.check.length) return { kind: "hire", text: `${count(lanes.todo.length, "task")} waiting and nobody free: hire someone.` };
  const p = goalProgress(goal);
  return { kind: "flowing", text: `Flowing: ${count(lanes.build.length + lanes.check.length, "task")} moving, ${p.done} of ${p.total} done. Nothing needs you.` };
}

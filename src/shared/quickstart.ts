import type { AgentsState } from "./agents.js";
import { AGENT_KINDS, type AgentKind, type Desk, type Presentation } from "./protocol.js";
import type { Goal } from "./progress.js";
import { buildPipeline, readyWorkers } from "./pipeline.js";

/**
 * "What do you want done?": the shortest way from an idea to a team on it.
 * You say it, look over the plan, press Start — helpers are hired or woken to
 * match, and each task goes out as soon as someone can take it. The window is
 * client/ui/quickstart.ts; what it decides is here.
 */

/** Most helpers it starts at once: enough to work side by side, few enough to follow. */
export const MAX_HELPERS = 3;

/** The helpers you can use now, best first (null: not known yet). In a demo, all of them. */
export function helpersReady(state: AgentsState | null, demo: boolean): AgentKind[] | null {
  if (demo) return ["claude"];
  return state ? AGENT_KINDS.filter((k) => state.installed[k]) : null;
}

export interface Staffing {
  /** Desks whose worker is asleep and should be woken. */
  wake: string[];
  /** Free desks to hire at. */
  hire: string[];
}

/**
 * Who to bring in for this many tasks: whoever can take one now (or is just
 * starting up) counts, then sleepers, then new hires. Someone busy, or waiting
 * to show you their work, doesn't: a new plan shouldn't wait on them.
 */
export function staffFor(tasks: number, desks: readonly Desk[], goals: readonly Goal[] = [], line: readonly Presentation[] = [], skip: readonly string[] = []): Staffing {
  const ours = desks.filter((d) => !skip.includes(d.id));
  const asleep = ours.filter((d) => d.worker?.status === "asleep").map((d) => d.id);
  const up = readyWorkers(ours, goals, line).length + ours.filter((d) => d.worker?.status === "booting").length;
  const want = Math.max(0, Math.min(MAX_HELPERS, Math.max(1, tasks)) - up);
  const wake = asleep.slice(0, want);
  return { wake, hire: ours.filter((d) => !d.worker).map((d) => d.id).slice(0, want - wake.length) };
}

/**
 * Hands a goal's tasks out as people come free, until every one has gone out
 * once. A task you take back stays back: it's never handed out twice.
 */
export class Rollout {
  private title: string;
  private sent = new Set<string>();
  goalId: string | null = null;

  /** `known`: the goals there were before; the new one with this title is the one to follow. */
  constructor(title: string, private known: ReadonlySet<string>) {
    this.title = title.replace(/\s+/g, " ").trim().slice(0, 120); // as the server keeps it
  }

  /** What to hand out now. `done` once there's nothing left for it to do. */
  next(goals: readonly Goal[], desks: readonly Desk[], line: readonly Presentation[], mayDirect?: (deskId: string) => boolean): { moves: { taskId: string; deskId: string }[]; done: boolean } {
    this.goalId ??= goals.find((g) => !this.known.has(g.id) && g.title === this.title)?.id ?? null;
    if (!this.goalId) return { moves: [], done: false };
    const goal = goals.find((g) => g.id === this.goalId);
    if (!goal || goal.shippedAt || goal.doneAt) return { moves: [], done: true };
    const moves = buildPipeline(goal, desks, goals, line, { mayDirect }).handouts.filter((m) => !this.sent.has(m.taskId));
    for (const m of moves) this.sent.add(m.taskId);
    return { moves, done: goal.tasks.every((t) => this.sent.has(t.id) || t.status !== "todo") };
  }
}

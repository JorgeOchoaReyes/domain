import type { ClientMessage, Desk, Presentation } from "../../shared/protocol.js";
import { AGENT_LABELS } from "../../shared/protocol.js";
import type { ProgressState } from "../../shared/progress.js";
import { LANES, buildPipeline, currentGoal, type CardAction, type Pipeline, type PipelineCard } from "../../shared/pipeline.js";
import { esc, openModal, type Modal } from "./modal.js";
import "../styles/pipeline.css";

/**
 * The Pipeline: a goal end to end on one screen. Every task in the lane it's
 * really in, a line saying what's holding things up with the button that
 * fixes it, and on each card the one thing that moves it on. It keeps itself
 * up to date while it's open.
 */
export interface PipelineCtx {
  progress(): ProgressState;
  desks(): Desk[];
  line(): Presentation[];
  mayDirect(deskId: string): boolean;
  send(msg: ClientMessage): void;
  /** Hand a task out on your terms (the assignment card). */
  assign(goalId: string, taskId: string, deskId?: string): void;
  /** See a worker's terminal and answer it. */
  worker(deskId: string): void;
  /** Review this worker's report now. */
  review(deskId: string): void;
  officeHours(): void;
  goals(goalId?: string): void;
  hire(): void;
  toast(text: string): void;
}

const ACTION: Record<CardAction["kind"], string> = {
  assign: "👉 Hand out",
  hire: "🪑 Hire someone",
  wake: "⏰ Wake",
  answer: "💬 Answer",
  watch: "👀 Watch",
  review: "🎤 Review",
};

let open: Modal | null = null;

export function openPipeline(ctx: PipelineCtx, goalId?: string): void {
  let picked = goalId ?? null;
  const body = document.createElement("div");
  body.className = "pl";
  const modal = openModal({ title: "Pipeline", icon: "🛰", className: "pipeline-modal", body, onClose: () => stop() });
  open = modal;
  let shown = "";
  let view: Pipeline | null = null;

  const draw = () => {
    const p = ctx.progress();
    const goal = p.goals.find((g) => g.id === picked) ?? currentGoal(p.goals, p.session?.goalId);
    view = goal ? buildPipeline(goal, ctx.desks(), p.goals, ctx.line(), { mayDirect: ctx.mayDirect }) : null;
    const html = view ? pipelineHtml(view, ctx.desks(), p) : `<div class="pl-none"><span>🛰</span><h3>No goal yet</h3><p>Set one and break it into tasks: each shows up here, from to do to shipped.</p><button class="btn primary" data-do="goals">🎯 Set a goal</button></div>`;
    if (html === shown) return;
    // Redrawing keeps your place: the same button stays focused, the lanes stay scrolled.
    const at = document.activeElement instanceof HTMLElement && body.contains(document.activeElement) ? document.activeElement.dataset.key : undefined;
    const scroll = [...body.querySelectorAll(".pl-cards")].map((x) => x.scrollTop);
    body.innerHTML = shown = html;
    body.querySelectorAll(".pl-cards").forEach((x, i) => (x.scrollTop = scroll[i] ?? 0));
    if (at) body.querySelector<HTMLElement>(`[data-key="${CSS.escape(at)}"]`)?.focus();
  };

  body.addEventListener("change", (e) => {
    const el = e.target as HTMLSelectElement;
    if (!el.matches(".pl-pick")) return;
    picked = el.value;
    draw();
  });
  body.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-do]");
    if (!b || b.disabled) return;
    const goal = view?.goal;
    const desk = b.dataset.desk ?? "";
    const task = b.dataset.task ?? "";
    // Anything that opens another window or takes you somewhere closes this one first.
    const leave = (then: () => void) => {
      modal.close();
      then();
    };
    switch (b.dataset.do) {
      case "handout": {
        const moves = view?.handouts ?? [];
        if (!goal || !moves.length) return;
        b.disabled = true;
        for (const m of moves) ctx.send({ t: "taskAssign", goalId: goal.id, taskId: m.taskId, deskId: m.deskId });
        ctx.toast(`👉 ${moves.length} task${moves.length === 1 ? "" : "s"} handed out`);
        break;
      }
      case "assign":
        if (goal) leave(() => ctx.assign(goal.id, task, desk || undefined));
        break;
      case "wake":
        b.disabled = true;
        ctx.send({ t: "wake", deskId: desk });
        break;
      case "answer":
      case "watch":
        leave(() => ctx.worker(desk));
        break;
      case "review":
        leave(() => ctx.review(desk));
        break;
      case "hours":
        leave(() => ctx.officeHours());
        break;
      case "hire":
        leave(() => ctx.hire());
        break;
      case "goals":
        leave(() => ctx.goals(goal?.id));
        break;
    }
  });

  draw();
  const timer = window.setInterval(draw, 700);
  const stop = () => {
    window.clearInterval(timer);
    if (open === modal) open = null;
  };
}

/** The button that clears what's holding the goal up. */
function mainButton(p: Pipeline): string {
  const b = p.bottleneck;
  const btn = (act: string, text: string, desk = "") => `<button class="btn primary" data-key="main" data-do="${act}"${desk ? ` data-desk="${esc(desk)}"` : ""}>${text}</button>`;
  switch (b.kind) {
    case "answer":
      return btn("answer", "💬 Answer", b.deskId);
    case "review":
      return btn("hours", "🎤 Review now");
    case "wake":
      return btn("wake", "⏰ Wake", b.deskId);
    case "assign":
      return btn("handout", `👉 Hand out ${p.handouts.length}`);
    case "hire":
      return btn("hire", "🪑 Hire someone");
    case "plan":
      return btn("goals", "📋 Plan it");
    case "ship":
      return btn("goals", p.goal.kind === "research" ? "🎬 Present it" : "🚀 Ship it");
    case "shipped":
      return btn("goals", "🎯 Next goal");
    case "flowing":
      return "";
  }
}

function cardHtml(k: PipelineCard, desks: readonly Desk[]): string {
  const w = desks.find((d) => d.id === k.deskId)?.worker;
  const who = w ? (w.identity?.name ?? AGENT_LABELS[w.agent]) : null;
  // A task whose worker left has nobody to act on: it needs handing out again.
  const act = k.action ?? (k.lane === "build" && k.blocked ? ({ kind: "assign", deskId: "" } as const) : null);
  const desk = act && "deskId" in act ? act.deskId : "";
  const meta = [who && `🤖 ${esc(who)}`, k.minutes !== null && `⏱ ${k.minutes} min`].filter(Boolean).join(" · ");
  return `<li class="pl-card${k.blocked ? " blocked" : ""}">
    <b>${esc(k.task.title)}</b>
    ${meta ? `<span class="pl-meta">${meta}</span>` : ""}
    ${k.note ? `<span class="pl-note">${esc(k.note)}</span>` : ""}
    ${act ? `<button class="btn small${k.blocked ? " primary" : ""}" data-key="${esc(k.task.id)}" data-do="${act.kind}" data-task="${esc(k.task.id)}" data-desk="${esc(desk)}" aria-label="${esc(`${ACTION[act.kind].replace(/^\S+ /, "")}: ${k.task.title}`)}">${ACTION[act.kind]}</button>` : ""}
  </li>`;
}

export function pipelineHtml(p: Pipeline, desks: readonly Desk[], progress: ProgressState): string {
  const pct = Math.round(p.progress * 100);
  const calm = p.bottleneck.kind === "flowing" || p.bottleneck.kind === "shipped";
  const title =
    progress.goals.length > 1
      ? `<select class="pl-pick" data-key="pick" aria-label="Goal">${progress.goals.map((g) => `<option value="${esc(g.id)}"${g.id === p.goal.id ? " selected" : ""}>${g.shippedAt ? "🚀 " : ""}${esc(g.title)}</option>`).join("")}</select>`
      : `<h3>🎯 ${esc(p.goal.title)}</h3>`;
  // Handing out is worth offering even when something else is the bottleneck.
  const extra = p.handouts.length && p.bottleneck.kind !== "assign" ? `<button class="btn" data-key="handout" data-do="handout">👉 Hand out ${p.handouts.length}</button>` : "";
  return `
    <div class="pl-top">${title}
      <div class="pl-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Goal progress"><span style="width:${pct}%"></span></div><b class="pl-pct">${pct}%</b>
    </div>
    <div class="pl-next${calm ? " calm" : ""}" role="status"><span>${calm ? "🟢" : "👉"} ${esc(p.bottleneck.text)}</span><div>${extra}${mainButton(p)}</div></div>
    <div class="pl-lanes">${LANES.map(
      (l) => `<section class="pl-lane" style="--lane:${l.color}"><h4>${l.icon} ${l.label}<em>${p.lanes[l.id].length}</em></h4>
        <ul class="pl-cards">${p.lanes[l.id].map((k) => cardHtml(k, desks)).join("") || `<li class="pl-empty">—</li>`}</ul></section>`,
    ).join("")}</div>
    <p class="pl-foot"><button class="btn small" data-key="goals" data-do="goals">🎯 Edit in Goals</button> The same board is on the wall in Mission control, west of the work floor.</p>`;
}

import type { AgentKind, ClientMessage } from "../../shared/protocol.js";
import { AGENT_LABELS } from "../../shared/protocol.js";
import { helpersReady } from "../../shared/quickstart.js";
import { simpleDraft, type StandupDraft } from "../../shared/standupDraft.js";
import { micButton, wireMic } from "../voice.js";
import { agentsState, installAgent, onAgentsChange } from "./agents.js";
import { loopState } from "./loop.js";
import { esc, openModal } from "./modal.js";
import { onProjectsChange, projectState } from "./projects.js";
import "../styles/quickstart.css";

/**
 * "What do you want done?": one box to type (or say) it in, with the setup
 * checked for you underneath — is there an AI helper on this computer, and
 * which folder will it work in. Then the plan, to change or start. It's what
 * a first visit opens with, and the everyday way to ask for something (Y).
 */
export interface QuickCtx {
  /** First visit: a warmer hello, and a way to look around first. */
  first: boolean;
  name: string;
  send(msg: ClientMessage): void;
  /** Go: this plan, with this helper for anyone new. */
  start(plan: StandupDraft, agent: AgentKind): void;
  tour(): void;
  /** Closed without starting anything. */
  leave(): void;
  /** Change which folder they work in. */
  projects(): void;
  /** Try it with pretend helpers, or go back to real ones (null: the office can't restart itself here). */
  demo: ((on: boolean) => void) | null;
}

const IDEAS: readonly [string, string][] = [
  ["🔎 Explain this project", "Read through this project and write a short, plain-language guide to what it does and how to run it"],
  ["🐛 Find and fix bugs", "Look for bugs in this project, fix the clearest one, and add a test for it"],
  ["🧪 Add tests", "Add tests for the most important parts that don't have any"],
  ["🌱 Start something new", "Create a simple web page that says hello, with instructions for opening it"],
];

/** The open window, waiting for its plan. */
let onDraft: ((draft: StandupDraft, via: "claude" | "simple") => void) | null = null;
/** What you typed, kept if you close it halfway (or go and change the folder). */
let kept = "";

/** A plan came back: true if it was for this window. */
export function quickDraftArrived(draft: StandupDraft, via: "claude" | "simple"): boolean {
  if (!onDraft) return false;
  onDraft(draft, via);
  return true;
}

export function openQuickStart(ctx: QuickCtx): void {
  const body = document.createElement("div");
  body.className = "qs";
  const footer = document.createElement("div");
  footer.style.display = "contents";
  let stage: "ask" | "wait" | "plan" = "ask";
  let agent: AgentKind | null = null;
  let plan: StandupDraft | null = null;
  let via: "claude" | "simple" = "claude";
  let left = false;
  let timer = 0;

  const modal = openModal({
    title: ctx.first ? `Welcome, ${ctx.name}!` : "What do you want done?",
    icon: ctx.first ? "👋" : "✨",
    className: "quick-modal",
    body,
    footer,
    onClose: () => {
      onDraft = null;
      window.clearTimeout(timer);
      stopAgents();
      stopProjects();
      if (!left) ctx.leave();
    },
  });
  /** Close, then do this instead of leaving. */
  const go = (then: () => void) => {
    left = true;
    modal.close();
    then();
  };
  const $ = <T extends HTMLElement>(sel: string) => modal.card.querySelector<T>(sel);
  // Typing here is typing: no walking or shortcuts.
  body.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") e.stopPropagation();
  });

  const demo = () => !!loopState.config?.simulate;
  const ready = () => helpersReady(agentsState(), demo());

  // --- the setup, checked for you ---------------------------------------------------
  const tryIt = () => (ctx.demo && !projectState.guest ? `<button class="btn small" data-do="demo" title="Pretend helpers in a folder of their own: nothing real changes">🎭 Try the demo</button>` : "");
  const helperRow = (): string => {
    const s = agentsState();
    const have = ready();
    if (demo()) return row("ok", "🎭", "Demo", "Pretend helpers: try everything, nothing real is changed", ctx.demo ? `<button class="btn small" data-do="real">Use it for real</button>` : "");
    if (!have) return row("wait", "🤖", "AI helper", "Checking this computer…");
    if (have.length) {
      const pick = have.length > 1 ? `<select class="qs-agent" aria-label="Which AI helper">${have.map((k) => `<option value="${k}"${k === agent ? " selected" : ""}>${esc(AGENT_LABELS[k])}</option>`).join("")}</select>` : `<b>${esc(AGENT_LABELS[have[0]])}</b>`;
      return row("ok", "🤖", pick, "Ready. If it needs signing in, I'll show you where", tryIt(), true);
    }
    if (s!.installing) return row("wait", "⏬", `Installing ${AGENT_LABELS[s!.installing]}`, "About a minute. You can write what you want meanwhile");
    if (!s!.npm) return row("todo", "🤖", "One thing to install first", "Helpers need Node.js. Install it, then open domain again", `<a class="btn small primary" href="https://nodejs.org/en/download" target="_blank" rel="noreferrer">Get Node.js</a>${tryIt()}`);
    return row("todo", "🤖", "You need an AI helper", "Free to install; you sign in with your own account", `<button class="btn small primary" data-do="install">⬇ Install Claude Code</button>${tryIt()}`);
  };
  const folderRow = (): string => {
    const p = projectState.info;
    if (!p) return row("wait", "📁", "Folder", "Looking…");
    return row("ok", "📁", p.name, p.isGit ? "Each helper works on its own copy. You approve before anything is merged" : "Helpers work right in this folder", projectState.guest ? "" : `<button class="btn small" data-do="folder">Change</button>`);
  };
  const drawSetup = () => {
    const have = ready();
    if (!agent || (have && !have.includes(agent))) agent = have?.[0] ?? null;
    const box = $(".qs-setup");
    const html = helperRow() + folderRow();
    if (box && box.dataset.html !== html) {
      box.innerHTML = html;
      box.dataset.html = html;
    }
    const next = $<HTMLButtonElement>(".qs-next");
    if (next && stage === "ask") next.disabled = !agent || !$<HTMLTextAreaElement>(".qs-ask")?.value.trim();
  };

  // --- ask ----------------------------------------------------------------------------
  const drawAsk = () => {
    stage = "ask";
    onDraft = null;
    window.clearTimeout(timer);
    body.innerHTML = `
      ${ctx.first ? `<p class="qs-lead">This is your office. Say what you want done and a small team of AI helpers gets to work.</p>` : ""}
      <label class="qs-label" for="qs-ask">${ctx.first ? "What do you want done?" : "Say it in your own words"}</label>
      <div class="qs-box"><textarea id="qs-ask" class="qs-ask" rows="3" maxlength="6000" placeholder="e.g. Add a dark mode, and fix the login button on phones"></textarea>${micButton("qs-mic")}</div>
      <div class="qs-ideas">${IDEAS.map(([label], i) => `<button class="btn chip" data-idea="${i}">${label}</button>`).join("")}</div>
      <div class="qs-setup"></div>`;
    footer.innerHTML = `${ctx.first ? `<button class="btn" data-do="look">👀 Look around first</button><button class="btn" data-do="tour">🗺 Show me around</button>` : ""}<span class="grow"></span><button class="btn primary qs-next" data-do="plan">Make a plan →</button>`;
    const ask = $<HTMLTextAreaElement>(".qs-ask")!;
    ask.value = kept;
    ask.addEventListener("input", () => {
      kept = ask.value;
      drawSetup();
    });
    ask.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      if (!$<HTMLButtonElement>(".qs-next")!.disabled) makePlan();
    });
    wireMic($<HTMLButtonElement>(".qs-mic"), ask);
    drawSetup();
    setTimeout(() => ask.focus(), 0);
  };

  // --- the plan's on its way ------------------------------------------------------------
  const makePlan = () => {
    const text = kept.trim();
    if (!text || !agent) return;
    stage = "wait";
    body.innerHTML = `<div class="qs-wait" role="status"><span class="qs-spin" aria-hidden="true">🧠</span><h3>Breaking it into steps…</h3><p>“${esc(text.length > 160 ? `${text.slice(0, 160)}…` : text)}”</p></div>`;
    footer.innerHTML = `<button class="btn" data-do="back">← Back</button><span class="grow"></span>`;
    onDraft = (d, how) => {
      window.clearTimeout(timer);
      plan = d;
      via = how;
      drawPlan();
    };
    ctx.send({ t: "standupVoice", text });
    // No answer (the connection dropped): your own words make a plan too.
    timer = window.setTimeout(() => onDraft?.(simpleDraft(text), "simple"), 65_000);
  };

  // --- the plan ---------------------------------------------------------------------------
  const taskRow = (t: string) => `<li><input type="text" maxlength="200" value="${esc(t)}" placeholder="A step" aria-label="Step" /><button class="qs-x" data-do="drop" title="Leave this out" aria-label="Leave this out">✕</button></li>`;
  const steps = () => [...body.querySelectorAll<HTMLInputElement>(".qs-steps input")].map((i) => i.value.replace(/\s+/g, " ").trim()).filter(Boolean);
  const syncStart = () => {
    const n = steps().length;
    const b = $<HTMLButtonElement>(".qs-next");
    if (b) b.disabled = !n;
  };
  const drawPlan = () => {
    stage = "plan";
    onDraft = null;
    const p = plan!;
    body.innerHTML = `
      <p class="qs-lead">${via === "claude" ? esc(p.summary) : "Here's your request as steps. Change anything you like."}</p>
      <ol class="qs-steps">${(p.goal.tasks.length ? p.goal.tasks : [p.goal.title]).map(taskRow).join("")}</ol>
      <button class="btn small" data-do="add">＋ Add a step</button>
      <p class="qs-note">Steps are worked on side by side. When one's finished you look it over: approve it, or say what to change.</p>`;
    footer.innerHTML = `<button class="btn" data-do="back">← Back</button><span class="grow"></span><button class="btn primary qs-next" data-do="start">🚀 Start</button>`;
    syncStart();
    $<HTMLButtonElement>(".qs-next")?.focus();
  };
  body.addEventListener("input", () => stage === "plan" && syncStart());
  body.addEventListener("change", (e) => {
    const s = e.target as HTMLSelectElement;
    if (s.matches(".qs-agent")) agent = s.value as AgentKind;
  });

  modal.card.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-do], [data-idea]");
    if (!b || b.disabled) return;
    if (b.dataset.idea) {
      const ask = $<HTMLTextAreaElement>(".qs-ask")!;
      ask.value = kept = IDEAS[Number(b.dataset.idea)][1];
      drawSetup();
      ask.focus();
      return;
    }
    switch (b.dataset.do) {
      case "install":
        b.disabled = true;
        installAgent("claude");
        break;
      case "demo":
      case "real":
        go(() => ctx.demo?.(b.dataset.do === "demo"));
        break;
      case "folder":
        go(() => ctx.projects());
        break;
      case "look":
        modal.close();
        break;
      case "tour":
        go(() => ctx.tour());
        break;
      case "plan":
        makePlan();
        break;
      case "back":
        drawAsk();
        break;
      case "add":
        body.querySelector(".qs-steps")!.insertAdjacentHTML("beforeend", taskRow(""));
        body.querySelector<HTMLInputElement>(".qs-steps li:last-child input")!.focus();
        break;
      case "drop":
        b.closest("li")!.remove();
        syncStart();
        break;
      case "start": {
        const tasks = steps();
        if (!tasks.length || !agent) return;
        const who = agent;
        kept = "";
        go(() => ctx.start({ ...plan!, goal: { ...plan!.goal, tasks } }, who));
        break;
      }
    }
  });
  const stopAgents = onAgentsChange(drawSetup);
  const stopProjects = onProjectsChange(drawSetup);
  drawAsk();
}

/** One line of the setup. `title` is markup when `raw`. */
function row(state: "ok" | "wait" | "todo", icon: string, title: string, text: string, action = "", raw = false): string {
  const mark = { ok: "✓", wait: "…", todo: "!" }[state];
  return `<div class="qs-row ${state}"><span class="qs-mark" aria-hidden="true">${mark}</span><span class="qs-icon" aria-hidden="true">${icon}</span><span class="qs-what"><b>${raw ? title : esc(title)}</b><span>${esc(text)}</span></span>${action}</div>`;
}

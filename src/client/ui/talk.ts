import type { Dialogue, TalkPhase } from "../dialogue.js";
import { esc } from "./modal.js";

/**
 * The card at the bottom of the screen while you're talking with a worker:
 * whose turn it is (and how loud the microphone hears you), the last of what
 * was said as subtitles, and a line to type on instead. You can still look
 * around and walk: walking away ends the conversation.
 */
const STATE: Record<TalkPhase, (name: string) => string> = {
  listening: () => "Listening",
  hearing: () => "Writing that down",
  waiting: (n) => `${n} is thinking`,
  speaking: (n) => `${n} is talking`,
  paused: () => "Microphone off",
  typing: () => "Type to talk",
  ended: () => "",
};
const X_DOES: Partial<Record<TalkPhase, string>> = { listening: "send now, or mic off", waiting: "add something", speaking: "interrupt", paused: "talk" };

export class TalkCard {
  private el: HTMLElement | null = null;
  private shown = "";

  constructor(private on: { say(text: string): void; press(): void; end(): void }) {}

  show(d: Dialogue, doing: string): void {
    if (!this.el) this.build(d.name);
    const el = this.el!;
    el.style.setProperty("--lvl", d.phase === "listening" ? Math.min(1, Math.sqrt(d.level) * 4).toFixed(2) : "0");
    // The level changes ten times a second; the words don't.
    const key = `${d.phase}|${d.note}|${doing}|${d.lines.length}`;
    if (key === this.shown) return;
    this.shown = key;
    el.dataset.phase = d.phase;
    el.querySelector(".tk-state")!.textContent = STATE[d.phase](d.name);
    el.querySelector(".tk-note")!.textContent = d.note || (d.phase === "waiting" ? doing : "");
    el.querySelector(".tk-lines")!.innerHTML = d.lines.length
      ? d.lines
          .slice(-2)
          .map((l) => `<p class="${l.from}"><b>${l.from === "you" ? "You" : esc(d.name)}</b> ${esc(l.text)}</p>`)
          .join("")
      : `<p class="tk-empty">Say hello, ask how it's going, or give ${esc(d.name)} something to do.</p>`;
    const does = X_DOES[d.phase];
    el.querySelector(".tk-keys")!.innerHTML = `${does ? `<button type="button" class="tk-x"><span class="key">X</span> ${does}</button>` : ""}<button type="button" class="tk-end"><span class="key">Esc</span> end</button>`;
    if (d.phase === "typing") el.querySelector<HTMLInputElement>("input")!.focus();
  }

  private build(name: string): void {
    const el = document.createElement("section");
    el.className = "talk-card";
    el.setAttribute("aria-label", `Talking with ${name}`);
    el.innerHTML = `
      <header><span class="tk-mic" aria-hidden="true"></span><b class="tk-name">${esc(name)}</b><span class="tk-state" role="status"></span><span class="tk-note"></span></header>
      <div class="tk-lines" aria-live="polite"></div>
      <form><input type="text" maxlength="2000" autocomplete="off" placeholder="Or type to ${esc(name)}" aria-label="Type to ${esc(name)}" /><span class="tk-keys"></span></form>`;
    const input = el.querySelector("input")!;
    el.querySelector("form")!.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      input.value = "";
      if (text) this.on.say(text);
    });
    input.addEventListener("keydown", (e) => {
      // Typing isn't walking; Esc ends the conversation from here too.
      e.stopPropagation();
      if (e.key === "Escape") this.on.end();
    });
    el.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t.closest(".tk-x")) this.on.press();
      else if (t.closest(".tk-end")) this.on.end();
    });
    document.body.appendChild(el);
    this.el = el;
  }

  hide(): void {
    this.el?.remove();
    this.el = null;
    this.shown = "";
  }
}

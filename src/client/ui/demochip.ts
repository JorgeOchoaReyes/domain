/**
 * In a demo, say so all the time: the helpers are pretend and nothing real
 * changes — with the way out to real work beside it.
 */
export class DemoChip {
  private el: HTMLElement | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly leave: () => void,
  ) {}

  update(demo: boolean, canLeave: boolean): void {
    if (!demo) {
      this.el?.remove();
      this.el = null;
      return;
    }
    if (this.el) return;
    const el = (this.el = document.createElement("div"));
    el.className = "demo-chip";
    el.innerHTML = `<span>🎭 <b>Demo</b> · pretend helpers, nothing real changes</span>${canLeave ? `<button class="btn small">Use it for real</button>` : ""}`;
    el.querySelector("button")?.addEventListener("click", this.leave);
    this.root.append(el);
  }
}

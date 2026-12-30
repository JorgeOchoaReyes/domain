import "./styles/crash.css";

/**
 * When the office can't be shown, say so — and say what to do — rather than
 * leave a frozen picture or a loading bar that never ends. Three ways it
 * happens: no 3D graphics here at all, the graphics card taking its picture
 * back (a driver update, waking from sleep, too much open), or the page
 * itself failing to start. Needs nothing from the office: it may not be there.
 */
interface Card {
  icon: string;
  title: string;
  text: string;
  steps?: string[];
  /** What went wrong, for whoever's helping. */
  detail?: string;
  reload?: boolean;
}

let shown: HTMLElement | null = null;

export function showCrash(c: Card): void {
  shown?.remove();
  const el = document.createElement("div");
  el.className = "crash";
  el.setAttribute("role", "alertdialog");
  el.setAttribute("aria-label", c.title);
  const card = document.createElement("div");
  card.className = "crash-card";
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string, into: HTMLElement = card) => {
    const x = document.createElement(tag);
    x.textContent = text;
    into.append(x);
    return x;
  };
  add("div", c.icon).className = "crash-icon";
  add("h1", c.title);
  add("p", c.text);
  if (c.steps) {
    const ul = add("ul", "");
    for (const s of c.steps) add("li", s, ul);
  }
  if (c.detail) {
    const d = add("details", "");
    add("summary", "Details", d);
    add("code", c.detail, d);
  }
  if (c.reload !== false) {
    const b = add("button", "Reload the office");
    b.className = "crash-reload";
    b.addEventListener("click", () => location.reload());
    setTimeout(() => b.focus(), 0);
  }
  el.append(card);
  document.body.append(el);
  shown = el;
}

export function hideCrash(): void {
  shown?.remove();
  shown = null;
}

/** Whether this browser can draw in 3D at all. */
export function canDraw3d(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

export function showNo3d(): void {
  showCrash({
    icon: "🖥",
    title: "The office needs 3D graphics",
    text: "This browser has them turned off, or can't use this computer's graphics card.",
    steps: ["In your browser's settings, turn on “Use graphics acceleration when available”, then restart it", "Update your graphics driver", "Or try another browser: Chrome, Edge or Firefox"],
  });
}

export function showBroken(e: unknown): void {
  showCrash({
    icon: "🧰",
    title: "The office didn't open",
    text: "Something went wrong while it was starting. Your work is safe: reloading usually fixes it.",
    detail: e instanceof Error ? `${e.message}\n${e.stack ?? ""}`.slice(0, 1500) : String(e),
  });
}

/** Watch the office's picture: when the graphics card takes it back, wait for it, and say so. */
export function watchGraphics(canvas: HTMLCanvasElement, back: () => void): void {
  let slow = 0;
  canvas.addEventListener("webglcontextlost", (e) => {
    // (Without this, the browser never gives it back.)
    e.preventDefault();
    showCrash({ icon: "🔌", title: "One moment…", text: "Your graphics card restarted. Your workers are still working: the picture will be right back.", reload: false });
    slow = window.setTimeout(
      () => showCrash({ icon: "🔌", title: "The picture hasn't come back", text: "Your graphics card restarted, and the office lost its picture. Your workers are still working: reload to see them.", steps: ["If this keeps happening, close other games and 3D programs, or choose Fast under Settings → Graphics"] }),
      6000,
    );
  });
  canvas.addEventListener("webglcontextrestored", () => {
    window.clearTimeout(slow);
    hideCrash();
    back();
  });
}

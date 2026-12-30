import * as THREE from "three";
import { Terminal } from "@xterm/headless";
import type { WorkerStatus } from "../../shared/protocol.js";
import { STATUS_BULB, joined, paintedIn } from "./characters.js";
import { FONT, mesh, roundedBox, toon, toonUnique } from "./toon.js";

/**
 * A laptop on a desk whose screen shows its worker's terminal, live. Output is
 * fed into a headless xterm (so cursor moves and redraws come out right) and
 * painted onto the screen's canvas a few times a second while it changes.
 */

const COLS = 80;
const ROWS = 24;
const W = 512;
const H = 320;
const BAR = 18;
const BG = "#1f1e1b";
const FG = "#e6e0d3";
const BASE16 = [
  "#45475a", "#f38ba8", "#a6e3a1", "#f9e2af", "#89b4fa", "#f5c2e7", "#94e2d5", "#bac2de",
  "#5a564c", "#f38ba8", "#a6e3a1", "#f9e2af", "#89b4fa", "#f5c2e7", "#94e2d5", "#a6adc8",
];

function paletteColor(n: number): string {
  if (n < 16) return BASE16[n];
  if (n < 232) {
    const i = n - 16;
    const steps = [0, 95, 135, 175, 215, 255];
    return `rgb(${steps[Math.floor(i / 36)]},${steps[Math.floor(i / 6) % 6]},${steps[i % 6]})`;
  }
  const v = 8 + (n - 232) * 10;
  return `rgb(${v},${v},${v})`;
}

/**
 * Draw a terminal's screen into a box: its background, then each row's text in
 * runs of one color. The font is sized so the whole screen fits the box.
 */
export function paintTerm(g: CanvasRenderingContext2D, term: Terminal, x0: number, y0: number, w: number, h: number): void {
  const cols = term.cols;
  const rows = term.rows;
  g.fillStyle = BG;
  g.fillRect(x0, y0, w, h);
  const buf = term.buffer.active;
  const cw = w / cols;
  const lh = h / rows;
  // A monospace glyph is about 0.6em wide: the size that fits both ways.
  const size = Math.max(4, Math.floor(Math.min(lh * 0.92, cw / 0.6)));
  g.font = `${size}px ui-monospace, Consolas, Menlo, monospace`;
  g.textBaseline = "top";
  g.textAlign = "left";
  const cell = buf.getNullCell();
  for (let y = 0; y < rows; y++) {
    const line = buf.getLine(buf.viewportY + y);
    if (!line) continue;
    let run = "";
    let runColor = FG;
    let runX = 0;
    const flush = () => {
      if (run.trim()) {
        g.fillStyle = runColor;
        g.fillText(run, x0 + runX * cw, y0 + y * lh);
      }
      run = "";
    };
    for (let x = 0; x < cols; x++) {
      const c = line.getCell(x, cell);
      if (!c) break;
      const ch = c.getChars() || " ";
      let color = FG;
      if (c.isFgPalette()) color = paletteColor(c.getFgColor());
      else if (c.isFgRGB()) {
        const v = c.getFgColor();
        color = `rgb(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255})`;
      }
      if (c.isDim()) color = "#7f849c";
      if (color !== runColor) {
        flush();
        runColor = color;
        runX = x;
      }
      if (!run) runX = x;
      run += ch;
    }
    flush();
  }
}

let caseShape: THREE.BufferGeometry | null = null;
let caseMat: THREE.Material | null = null;
function makeCase(): THREE.BufferGeometry {
  const shell = toon("#c4bfb3").color;
  const lid = paintedIn(roundedBox(0.6, 0.4, 0.02, 0.03), shell).translate(0, 0.2, 0).rotateX(-0.32).translate(0, 0.03, -0.2);
  return joined([
    paintedIn(roundedBox(0.6, 0.03, 0.42, 0.03), shell).translate(0, 0.015, 0),
    paintedIn(roundedBox(0.5, 0.005, 0.22, 0.02), toon("#3b3a37").color).translate(0, 0.032, 0.03),
    lid,
  ]);
}
function makeCaseMat(): THREE.Material {
  const m = toonUnique("#ffffff");
  m.color.set("#ffffff");
  m.vertexColors = true;
  return m;
}

export class Laptop {
  readonly group = new THREE.Group();
  private term = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true, scrollback: 0 });
  private canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private dirty = true;
  private nextPaint = 0;
  private status: WorkerStatus | null = null;
  private title = "";
  /** Goes up whenever what's on its terminal changes (for the monitors that copy it). */
  version = 0;

  constructor() {
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext("2d")!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    // Its case is one piece, shared by every desk's: there's one on each of them.
    this.group.add(mesh((caseShape ??= makeCase()), (caseMat ??= makeCaseMat()), 0, 0, 0, false));
    const lid = new THREE.Group();
    lid.position.set(0, 0.03, -0.2);
    lid.rotation.x = -0.32;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.344), new THREE.MeshBasicMaterial({ map: this.texture }));
    screen.position.set(0, 0.205, 0.012);
    lid.add(screen);
    this.group.add(lid);
  }

  /** Clear the screen (a new worker sat down, or its scrollback is coming). */
  reset(): void {
    this.term.reset();
    this.dirty = true;
    this.version++;
  }

  write(data: string): void {
    this.term.write(data, () => {
      this.dirty = true;
      this.version++;
    });
  }

  /** Match the worker's real terminal size (after it was resized), so lines wrap as they do there. */
  resize(cols: number, rows: number): void {
    if (cols === this.term.cols && rows === this.term.rows) return;
    this.term.resize(Math.max(20, cols), Math.max(5, rows));
    this.dirty = true;
    this.version++;
  }

  /** Draw its terminal into a box on any canvas (the monitor wall, the Agent monitor). */
  paintInto(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
    paintTerm(g, this.term, x, y, w, h);
  }

  /** The title bar across the top shows who's working here and their status. */
  setHeader(status: WorkerStatus | null, title: string): void {
    if (status === this.status && title === this.title) return;
    this.status = status;
    this.title = title;
    this.dirty = true;
  }

  /** Repaint if something changed; `near` laptops refresh more often. */
  update(now: number, near: boolean): void {
    if (!this.dirty || now < this.nextPaint) return;
    this.nextPaint = now + (near ? 250 : 1200);
    this.dirty = false;
    this.paint();
  }

  dispose(): void {
    this.term.dispose();
    this.texture.dispose();
  }

  private paint(): void {
    const g = this.ctx;
    g.fillStyle = BG;
    g.fillRect(0, 0, W, H);
    if (!this.status) {
      // Nobody here: a sleepy screen.
      g.fillStyle = "#313244";
      g.fillRect(0, 0, W, H);
      g.fillStyle = "#6c7086";
      g.font = `700 30px ${FONT}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("💤 free desk", W / 2, H / 2);
      this.texture.needsUpdate = true;
      return;
    }
    g.fillStyle = STATUS_BULB[this.status];
    g.fillRect(0, 0, W, BAR);
    g.fillStyle = "#1d1d1d";
    g.font = `800 12px ${FONT}`;
    g.textAlign = "left";
    g.textBaseline = "middle";
    g.fillText(this.title, 8, BAR / 2 + 1);

    paintTerm(g, this.term, 0, BAR + 2, W, H - BAR - 4);
    this.texture.needsUpdate = true;
  }
}

/** Your own laptop, open, as a prop: wherever you last sat down to work. Its screen faces +z. */
export function myLaptopProp(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(0.42, 0.025, 0.3, 0.012), toon("#c9ccd6"), 0, 0.0125, 0));
  g.add(mesh(roundedBox(0.36, 0.006, 0.12, 0.003), toon("#3b3a37"), 0, 0.027, 0.03, false));
  const lid = new THREE.Group();
  lid.position.set(0, 0.025, -0.15);
  lid.rotation.x = -0.32;
  lid.add(mesh(roundedBox(0.42, 0.28, 0.018, 0.012), toon("#c9ccd6"), 0, 0.14, 0));
  // The screen glows: your browser, a terminal, the loop.
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.24), new THREE.MeshBasicMaterial({ color: "#7ad3ff" }));
  screen.position.set(0, 0.14, 0.0095);
  lid.add(screen);
  // A sticker on the back.
  lid.add(mesh(new THREE.CircleGeometry(0.04, 16), toon("#b8502f"), 0, 0.15, -0.0095, false).rotateY(Math.PI));
  g.add(lid);
  return g;
}

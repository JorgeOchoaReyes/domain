import * as THREE from "three";

/**
 * The office's paint: matte, softly lit materials, a few cheap shapes, and text
 * drawn to canvas for signs, name tags and the workers' badges.
 */

export const INK = "#26241f";

/**
 * The office's paint: whatever color it's asked for, mixed the way a designer
 * would — candy brights come back as felt, clay, moss and ink; near-neutrals
 * stay as they are.
 */
export function tone(color: THREE.ColorRepresentation): THREE.Color {
  const c = new THREE.Color(color);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl, THREE.SRGBColorSpace);
  const vivid = THREE.MathUtils.smoothstep(hsl.s * (1 - Math.abs(2 * hsl.l - 1)), 0.12, 0.55);
  return c.setHSL(hsl.h, hsl.s * (1 - 0.5 * vivid), hsl.l * (1 - 0.2 * vivid), THREE.SRGBColorSpace);
}

/** The office's typefaces, for canvases (the page has them as --font, --display and --mono). Emoji come out as drawn, one-color icons. */
export const FONT = '"Hanken Grotesk Variable", "Noto Emoji Variable", "Segoe UI", system-ui, sans-serif';
export const DISPLAY = '"Bricolage Grotesque Variable", "Noto Emoji Variable", "Segoe UI", system-ui, sans-serif';
export const MONO = '"DM Mono", "Noto Emoji Variable", ui-monospace, monospace';
/** Load them before anything's drawn: a canvas doesn't redraw itself when a font arrives. */
export function fontsReady(): Promise<unknown> {
  const all = ["500 20px 'Hanken Grotesk Variable'", "700 20px 'Bricolage Grotesque Variable'", "500 20px 'DM Mono'", "700 20px 'Caveat'"].map((f) => document.fonts.load(f, "Aa"));
  all.push(document.fonts.load("600 20px 'Noto Emoji Variable'", "\u{1F3E2}"));
  return Promise.race([Promise.allSettled(all), new Promise((r) => setTimeout(r, 3000))]);
}


let gradient: THREE.DataTexture | null = null;

/** How light turns to shade: smoothly, wrapping a little round the side, like matte paint in a bright room. */
export function gradientMap(): THREE.DataTexture {
  if (gradient) return gradient;
  const N = 128;
  const data = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const x = (i + 0.5) / N;
    const v = Math.round(255 * Math.max(0, (x * 2 - 1 + 0.18) / 1.18));
    data.set([v, v, v, 255], i * 4);
  }
  gradient = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat);
  gradient.minFilter = THREE.LinearFilter;
  gradient.magFilter = THREE.LinearFilter;
  gradient.needsUpdate = true;
  return gradient;
}

/**
 * Two touches every toon material gets, added to three's own toon shader
 * (before anything compiles it): things darken a little toward the floor
 * they stand on, so they sit in the room rather than float over it; and
 * edges and curves that face up catch a thin highlight — it's what makes a
 * bevel read as one. A few instructions a pixel, no extra passes or lights.
 */
function groundAndHighlight(): void {
  const lib = THREE.ShaderLib.toon;
  if (lib.vertexShader.includes("vToonY")) return;
  lib.vertexShader = lib.vertexShader
    .replace("void main() {", "varying float vToonY;\nvoid main() {")
    .replace(
      "#include <project_vertex>",
      `#include <project_vertex>
      vec4 toonAt = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        toonAt = instanceMatrix * toonAt;
      #endif
      vToonY = ( modelMatrix * toonAt ).y;`,
    );
  lib.fragmentShader = lib.fragmentShader
    .replace("void main() {", "varying float vToonY;\nvoid main() {")
    .replace(
      "#include <opaque_fragment>",
      `float toonUp = dot( normal, normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) );
      float toonSide = 1.0 - smoothstep( 0.55, 0.95, toonUp );
      outgoingLight *= 1.0 - 0.2 * toonSide * ( 1.0 - smoothstep( 0.0, 0.75, vToonY ) );
      float toonRim = pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 2.5 );
      toonRim *= smoothstep( 0.08, 0.5, toonUp ) * ( 1.0 - smoothstep( 0.9, 0.99, toonUp ) );
      outgoingLight += toonRim * 0.14 * ( outgoingLight + 0.1 );
      #include <opaque_fragment>`,
    );
}
groundAndHighlight();

const cache = new Map<string, THREE.MeshToonMaterial>();

export function toon(
  color: THREE.ColorRepresentation,
  opts: { emissive?: THREE.ColorRepresentation; opacity?: number } = {},
): THREE.MeshToonMaterial {
  const key = `${new THREE.Color(color).getHexString()}|${opts.emissive ?? ""}|${opts.opacity ?? 1}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const m = new THREE.MeshToonMaterial({ color: tone(color), gradientMap: gradientMap() });
  if (opts.emissive !== undefined) m.emissive = new THREE.Color(opts.emissive);
  if ((opts.opacity ?? 1) < 1) {
    m.transparent = true;
    m.opacity = opts.opacity!;
  }
  // Shared, so nobody recolors it: mergeStatic may paint its color into the vertices.
  m.userData.palette = true;
  cache.set(key, m);
  return m;
}

/** A fresh toon material, for things whose color changes. */
export function toonUnique(color: THREE.ColorRepresentation): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ color: tone(color), gradientMap: gradientMap() });
}

export function mesh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  shadow = true,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

export function box(w: number, h: number, d: number): THREE.BoxGeometry {
  return new THREE.BoxGeometry(w, h, d);
}

const rounded = new Map<string, THREE.BufferGeometry>();

/**
 * A rounded box, centered: rounded corners seen from above, and its top and
 * bottom edges bevelled too, shaded smooth round the bends and crisp on the
 * flats. Thin things (rugs, tabletops) get a bevel to match their thickness.
 * Made once per size: the office uses the same few dozen over and over.
 */
export function roundedBox(w: number, h: number, d: number, r = 0.06): THREE.BufferGeometry {
  r = Math.min(r, w / 2, d / 2);
  const key = `${w}|${h}|${d}|${r}`;
  const hit = rounded.get(key);
  if (hit) return hit.clone();
  const b = Math.min(r * 0.7, h * 0.32, 0.05);
  // The outline is drawn a bevel's width in, and the bevel grows it back out to full size.
  const W = w - 2 * b;
  const D = d - 2 * b;
  const R = Math.max(0.001, r - b);
  const x = -W / 2;
  const y = -D / 2;
  const shape = new THREE.Shape();
  shape.moveTo(x + R, y);
  shape.lineTo(x + W - R, y);
  shape.quadraticCurveTo(x + W, y, x + W, y + R);
  shape.lineTo(x + W, y + D - R);
  shape.quadraticCurveTo(x + W, y + D, x + W - R, y + D);
  shape.lineTo(x + R, y + D);
  shape.quadraticCurveTo(x, y + D, x, y + D - R);
  shape.lineTo(x, y + R);
  shape.quadraticCurveTo(x, y, x + R, y);
  const raw = new THREE.ExtrudeGeometry(shape, { depth: h - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: b > 0.025 ? 2 : 1, curveSegments: r > 0.07 ? 3 : 2 });
  raw.rotateX(-Math.PI / 2);
  raw.translate(0, -h / 2 + b, 0);
  const geo = smooth(raw, 0.9);
  rounded.set(key, geo);
  return geo.clone();
}

/**
 * Smooth shading across bends gentler than `angle` (radians), a crease at
 * sharper ones. Bigger faces count for more, so a flat top stays flat right
 * up to its edge and the bevel does all the bending.
 */
export function smooth(src: THREE.BufferGeometry, angle = 0.9): THREE.BufferGeometry {
  const geo = src.index ? src.toNonIndexed() : src;
  const pos = geo.attributes.position;
  const faces = pos.count / 3;
  const normals: THREE.Vector3[] = [];
  const areas: number[] = [];
  const at = new Map<string, number[]>();
  const keys: string[] = [];
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let f = 0; f < faces; f++) {
    for (let k = 0; k < 3; k++) {
      v[k].fromBufferAttribute(pos, f * 3 + k);
      const key = `${Math.round(v[k].x * 1e4)},${Math.round(v[k].y * 1e4)},${Math.round(v[k].z * 1e4)}`;
      keys.push(key);
      const list = at.get(key);
      if (list) list.push(f);
      else at.set(key, [f]);
    }
    const n = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0]));
    areas.push(n.length());
    normals.push(n.normalize());
  }
  const out = new Float32Array(pos.count * 3);
  const min = Math.cos(angle);
  const sum = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const own = normals[Math.floor(i / 3)];
    sum.set(0, 0, 0);
    for (const f of at.get(keys[i])!) if (normals[f].dot(own) >= min) sum.addScaledVector(normals[f], areas[f]);
    if (sum.lengthSq() < 1e-16) sum.copy(own);
    sum.normalize().toArray(out, i * 3);
  }
  geo.setAttribute("normal", new THREE.BufferAttribute(out, 3));
  return geo;
}

/** A shape turned on a lathe: [radius, height] pairs from the bottom up. */
export function lathe(points: readonly (readonly [number, number])[], segments = 20): THREE.BufferGeometry {
  return smooth(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments), 0.7);
}

/** A tube through some points: a bent leg, a cable, an arm of a lamp. */
export function tube(points: readonly (readonly [number, number, number])[], radius: number, segments = 14, sides = 7): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), segments, radius, sides);
}

/** Flat things (signs, screens, board faces) and unlit things don't get the toon outline. */
export function noOutline(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const flat = m.geometry instanceof THREE.PlaneGeometry || m.geometry instanceof THREE.CircleGeometry;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if (flat || mat instanceof THREE.MeshBasicMaterial) mat.userData.outlineParameters = { visible: false };
    }
  });
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

export interface TextOpts {
  color?: string;
  bg?: string;
  border?: string;
  size?: number;
}
const TEXT_SCALE = 0.0055;

/** Emoji as drawn icons: without the mark that asks for the colored picture. */
const plain = (s: string) => s.replace(/\uFE0F/g, "");

function textCanvas(text: string, opts: TextOpts): HTMLCanvasElement {
  text = plain(text);
  const size = opts.size ?? 48;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = `650 ${size}px ${DISPLAY}`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + size;
  const h = Math.ceil(size * 1.6);
  canvas.width = w;
  canvas.height = h;
  ctx.font = font;
  if (opts.bg) {
    ctx.fillStyle = opts.bg;
    ctx.beginPath();
    // A plate: square-ish corners, a hairline round it.
    ctx.roundRect(2, 2, w - 4, h - 4, size * 0.16);
    ctx.fill();
    ctx.lineWidth = Math.max(2, size * 0.035);
    ctx.strokeStyle = opts.border ?? "rgba(38,36,31,.28)";
    ctx.stroke();
  }
  ctx.fillStyle = opts.color ?? INK;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, w / 2, h / 2 + size * 0.05);
  return canvas;
}

function canvasTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** A camera-facing label. */
export function textSprite(text: string, opts: TextOpts = {}): THREE.Sprite {
  const canvas = textCanvas(text, opts);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: canvasTexture(canvas), depthWrite: false, transparent: true }),
  );
  sprite.scale.set(canvas.width * TEXT_SCALE, canvas.height * TEXT_SCALE, 1);
  sprite.renderOrder = 10;
  return label(sprite);
}

/** A flat label facing +z, for mounting on a wall. */
export function textPlane(text: string, opts: TextOpts = {}): THREE.Mesh {
  const canvas = textCanvas(text, opts);
  const mat = new THREE.MeshBasicMaterial({ map: canvasTexture(canvas), transparent: true, alphaTest: 0.05 });
  return new THREE.Mesh(new THREE.PlaneGeometry(canvas.width * TEXT_SCALE, canvas.height * TEXT_SCALE), mat);
}

export interface CardOpts {
  /** Its status, across the top, e.g. "⌨️ WORKING". */
  chip?: { text: string; bg: string; color: string };
  title: string;
  body?: string;
  border?: string;
}

/**
 * A worker's badge, standing over its head: a paper card with its status
 * printed across a colored header, its name, and what it's doing. A small
 * notch points down at whose it is; its position is the notch's tip.
 */
export function cardSprite(o: CardOpts): THREE.Sprite {
  const R = 2;
  const maxW = 330 * R;
  const pad = 15 * R;
  const tail = 9 * R;
  const edge = 8 * R; // room for the shadow
  const chipFont = `500 ${17 * R}px ${MONO}`;
  const head = o.chip ? 31 * R : 0;
  const titleFont = `700 ${27 * R}px ${DISPLAY}`;
  const titleLH = 32 * R;
  const bodyFont = `500 ${20 * R}px ${FONT}`;
  const bodyLH = 26 * R;

  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = titleFont;
  const title = wrap(ctx, plain(o.title), maxW, 2);
  const titleW = Math.max(...title.map((l) => ctx.measureText(l).width));
  ctx.font = bodyFont;
  const body = o.body ? wrap(ctx, plain(o.body), maxW, 2) : [];
  const bodyW = body.length ? Math.max(...body.map((l) => ctx.measureText(l).width)) : 0;
  ctx.font = chipFont;
  const chipW = o.chip ? ctx.measureText(plain(o.chip.text)).width : 0;

  const w = Math.ceil(Math.max(titleW, bodyW, chipW) + 2 * pad + 2 * edge);
  const titleY = edge + head + 9 * R;
  const bodyY = titleY + title.length * titleLH + 2 * R;
  const bottom = bodyY + body.length * bodyLH + 10 * R;
  const h = Math.ceil(bottom + tail + edge);
  const canvas = ctx.canvas;
  canvas.width = w;
  canvas.height = h;
  const cx = w / 2;
  const paper = new Path2D();
  paper.roundRect(edge, edge, w - 2 * edge, bottom - edge, 5 * R);
  const notch = new Path2D();
  notch.moveTo(cx - tail, bottom - 1);
  notch.lineTo(cx + tail, bottom - 1);
  notch.lineTo(cx, bottom + tail);
  ctx.save();
  ctx.shadowColor = "rgba(38,30,20,.35)";
  ctx.shadowBlur = edge * 0.8;
  ctx.shadowOffsetY = 2 * R;
  ctx.fillStyle = "#fbf8f1";
  ctx.fill(paper);
  ctx.fill(notch);
  ctx.restore();
  ctx.fillStyle = "#fbf8f1";
  ctx.fill(notch);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const x = edge + pad;
  if (o.chip) {
    ctx.save();
    ctx.clip(paper);
    ctx.fillStyle = o.chip.bg;
    ctx.fillRect(0, 0, w, edge + head);
    ctx.restore();
    ctx.font = chipFont;
    ctx.fillStyle = o.chip.color;
    ctx.fillText(plain(o.chip.text), x, edge + head / 2 + R);
  }
  if (o.border) {
    ctx.lineWidth = 3 * R;
    ctx.strokeStyle = o.border;
    ctx.stroke(paper);
  }
  ctx.font = titleFont;
  ctx.fillStyle = INK;
  title.forEach((l, i) => ctx.fillText(l, x, titleY + (i + 0.5) * titleLH));
  ctx.font = bodyFont;
  ctx.fillStyle = "#6b655a";
  body.forEach((l, i) => ctx.fillText(l, x, bodyY + (i + 0.5) * bodyLH));

  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: canvasTexture(canvas), depthWrite: false, transparent: true }),
  );
  sprite.scale.set((w / R) * TEXT_SCALE, (h / R) * TEXT_SCALE, 1);
  sprite.center.set(0.5, 0);
  sprite.renderOrder = 10;
  return label(sprite);
}

/** Greedy word wrap to at most `maxLines`, ending in "…" when it doesn't fit. */
export function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const fits = (s: string) => ctx.measureText(s).width <= maxW;
  const lines: string[] = [];
  let line = "";
  for (let word of text.split(/\s+/).filter(Boolean)) {
    while (!fits(word)) {
      let n = word.length - 1;
      while (n > 1 && !fits(word.slice(0, n))) n--;
      if (line) lines.push(line);
      lines.push(word.slice(0, n));
      line = "";
      word = word.slice(n);
    }
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last && !fits(`${last}…`)) last = last.slice(0, -1).trimEnd();
  kept[maxLines - 1] = `${last}…`;
  return kept;
}

export function disposeSprite(s: THREE.Sprite): void {
  LABELS.delete(s);
  s.material.map?.dispose();
  s.material.dispose();
}

/**
 * Floating labels (name tags, worker cards, the E key): they keep their size
 * in the world from afar, but up close they stop growing — standing at a desk
 * in first person, a card a metre away shouldn't fill the screen.
 */
export const LABELS = new Set<THREE.Sprite>();
/** Closer than this (metres), a label shrinks with the distance instead of growing. */
const LABEL_NEAR = 3.2;

export function label(sprite: THREE.Sprite): THREE.Sprite {
  sprite.userData.baseScale = sprite.scale.clone();
  LABELS.add(sprite);
  return sprite;
}

const at = new THREE.Vector3();
/** Size every label for how far it is from the camera (call once a frame). */
export function fitLabels(camera: THREE.Vector3): void {
  for (const s of LABELS) {
    const base = s.userData.baseScale as THREE.Vector3 | undefined;
    if (!base || !s.visible) continue;
    const k = Math.max(0.3, Math.min(1, s.getWorldPosition(at).distanceTo(camera) / LABEL_NEAR));
    s.scale.set(base.x * k, base.y * k, base.z);
  }
}

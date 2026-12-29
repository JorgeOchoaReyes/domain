import * as THREE from "three";

/**
 * The cartoon look: flat-banded toon materials, a few cheap shapes, and text
 * drawn to canvas for labels, name tags and speech-bubble cards.
 */

export const INK = "#2b2d42";
const FONT = 'Nunito, ui-rounded, "Segoe UI", system-ui, sans-serif';

let gradient: THREE.DataTexture | null = null;

/** Three tones with a short soft step between them: still a cartoon, without the jagged edge where light turns to shade. */
export function gradientMap(): THREE.DataTexture {
  if (gradient) return gradient;
  const N = 128;
  const data = new Uint8Array(N * 4);
  const step = (x: number, at: number, w: number) => THREE.MathUtils.smoothstep(x, at - w, at + w);
  for (let i = 0; i < N; i++) {
    const x = (i + 0.5) / N;
    const v = Math.round(98 + 82 * step(x, 0.36, 0.035) + 75 * step(x, 0.68, 0.045));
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
      outgoingLight += toonRim * 0.35 * ( outgoingLight + 0.12 );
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
  const m = new THREE.MeshToonMaterial({ color, gradientMap: gradientMap() });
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
  return new THREE.MeshToonMaterial({ color, gradientMap: gradientMap() });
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

function textCanvas(text: string, opts: TextOpts): HTMLCanvasElement {
  const size = opts.size ?? 48;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = `800 ${size}px ${FONT}`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + size;
  const h = Math.ceil(size * 1.6);
  canvas.width = w;
  canvas.height = h;
  ctx.font = font;
  if (opts.bg) {
    ctx.fillStyle = opts.bg;
    ctx.beginPath();
    ctx.roundRect(3, 3, w - 6, h - 6, h / 2 - 3);
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = opts.border ?? INK;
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

/** A camera-facing pill label. */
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
  /** A small pill across the top edge, e.g. "⌨️ WORKING". */
  chip?: { text: string; bg: string; color: string };
  title: string;
  body?: string;
  bg: string;
  border?: string;
}

/**
 * A speech-bubble card: a status pill, a bold title and a smaller body, with a
 * tail pointing down. Its position is the tip of the tail.
 */
export function cardSprite(o: CardOpts): THREE.Sprite {
  const R = 2;
  const maxW = 380 * R;
  const pad = 16 * R;
  const lw = 5 * R;
  const tail = 14 * R;
  const chipFont = `800 ${19 * R}px ${FONT}`;
  const chipH = 30 * R;
  const titleFont = `800 ${30 * R}px ${FONT}`;
  const titleLH = 36 * R;
  const bodyFont = `700 ${23 * R}px ${FONT}`;
  const bodyLH = 29 * R;

  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = titleFont;
  const title = wrap(ctx, o.title, maxW, 2);
  const titleW = Math.max(...title.map((l) => ctx.measureText(l).width));
  ctx.font = bodyFont;
  const body = o.body ? wrap(ctx, o.body, maxW, 2) : [];
  const bodyW = body.length ? Math.max(...body.map((l) => ctx.measureText(l).width)) : 0;
  ctx.font = chipFont;
  const chipW = o.chip ? ctx.measureText(o.chip.text).width + 24 * R : 0;

  const w = Math.ceil(Math.max(titleW, bodyW, chipW + 2 * pad) + 2 * pad);
  const top = o.chip ? chipH / 2 : lw;
  const titleY = top + (o.chip ? chipH / 2 + 6 * R : pad);
  const bodyY = titleY + title.length * titleLH + 4 * R;
  const bottom = bodyY + body.length * bodyLH + pad * 0.7;
  const h = Math.ceil(bottom + tail + lw);

  const canvas = ctx.canvas;
  canvas.width = w;
  canvas.height = h;
  const x0 = lw / 2;
  const x1 = w - lw / 2;
  const cx = w / 2;
  const r = 18 * R;
  ctx.beginPath();
  ctx.moveTo(x0 + r, top);
  ctx.arcTo(x1, top, x1, bottom, r);
  ctx.arcTo(x1, bottom, x0, bottom, r);
  ctx.lineTo(cx + tail, bottom);
  ctx.lineTo(cx, bottom + tail);
  ctx.lineTo(cx - tail, bottom);
  ctx.arcTo(x0, bottom, x0, top, r);
  ctx.arcTo(x0, top, x1, top, r);
  ctx.closePath();
  ctx.fillStyle = o.bg;
  ctx.fill();
  ctx.lineWidth = lw;
  ctx.lineJoin = "round";
  ctx.strokeStyle = o.border ?? INK;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (o.chip) {
    ctx.beginPath();
    ctx.roundRect(cx - chipW / 2, lw / 2, chipW, chipH, chipH / 2);
    ctx.fillStyle = o.chip.bg;
    ctx.fill();
    ctx.lineWidth = 4 * R;
    ctx.stroke();
    ctx.font = chipFont;
    ctx.fillStyle = o.chip.color;
    ctx.fillText(o.chip.text, cx, lw / 2 + chipH / 2 + R);
  }
  ctx.font = titleFont;
  ctx.fillStyle = INK;
  title.forEach((l, i) => ctx.fillText(l, cx, titleY + (i + 0.5) * titleLH));
  ctx.font = bodyFont;
  ctx.fillStyle = "#5c5f77";
  body.forEach((l, i) => ctx.fillText(l, cx, bodyY + (i + 0.5) * bodyLH));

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

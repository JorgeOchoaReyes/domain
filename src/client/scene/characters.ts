import * as THREE from "three";
import type { AgentKind, Look, WorkerStatus } from "../../shared/protocol.js";
import { defaultLook, type CharacterLook } from "../../shared/team.js";
import { AGENT_LABELS, HAIR_COLORS, SHIRT_COLORS, SKIN_TONES, doingLabel } from "../../shared/protocol.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { cardSprite, disposeSprite, INK, lathe, mesh, textSprite, tone, toon, toonUnique } from "./toon.js";

/**
 * The two kinds of character in the office, both facing +z:
 *  - Person: you and the other people in the room — a shirt in the
 *    color you picked, and a hairdo.
 *  - Bot: a worker — a small robot: a ceramic head with a dark glass visor
 *    and two lit eyes, a body in its agent's color, and a light on its chest
 *    and antenna for its status. By default it wears a headset; one of your team's characters has its own color, face, hat
 *    and accessory (see shared/team.ts), and its name on its card.
 */

export const AGENT_COLOR: Record<AgentKind, string> = {
  claude: "#d97a56",
  codex: "#5b8fa8",
  opencode: "#7d6a9c",
  gemini: "#d6a23f",
};

export const STATUS_BULB: Record<WorkerStatus, string> = {
  booting: "#b3aea3",
  idle: "#a9c3cc",
  working: "#e9bd57",
  waiting: "#c9483a",
  presenting: "#7d6a9c",
  done: "#6fae86",
  asleep: "#6d7580",
};

const HIPS = 0.52;

// ---------------------------------------------------------------------------
// Person
// ---------------------------------------------------------------------------

export class Person {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private head = new THREE.Group();
  private hair = new THREE.Group();
  private legL: THREE.Group;
  private legR: THREE.Group;
  private armL: THREE.Group;
  private armR: THREE.Group;
  private shirt: THREE.MeshToonMaterial;
  private skin: THREE.MeshToonMaterial;
  private hairMat: THREE.MeshToonMaterial;
  private tag: THREE.Sprite | null = null;
  private tagText = "";
  /** Whether it wears a floating name tag (your own avatar doesn't). */
  private tagged: boolean;
  private look: Look;
  private phase = Math.random() * 6;
  private blinkAt = 1 + Math.random() * 3;
  /** On a skateboard: stand on the deck, no walking. */
  riding = false;
  /** In a chair. */
  seated = false;
  private eyes: THREE.Mesh[] = [];

  constructor(name: string, look: Look, opts: { tag?: boolean } = {}) {
    this.look = { ...look };
    this.shirt = toonUnique(SHIRT_COLORS[look.shirt]);
    this.skin = toonUnique(SKIN_TONES[look.skin]);
    this.hairMat = toonUnique(HAIR_COLORS[look.hairColor]);
    this.hairMat.side = THREE.DoubleSide;
    const pants = toon("#3a3c42");
    const ink = toon("#1d1d1d");

    this.root.add(this.body);
    this.body.add(mesh(lathe([[0, 0.44], [0.17, 0.44], [0.205, 0.5], [0.215, 0.7], [0.245, 0.88], [0.22, 0.99], [0.12, 1.05], [0, 1.06]], 24), this.shirt, 0, 0, 0));

    this.body.add(mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.14, 14), this.skin, 0, 1.09, 0));
    this.head.position.y = 1.33;
    this.head.scale.set(0.68, 0.76, 0.72);
    this.head.add(mesh(new THREE.SphereGeometry(0.34, 22, 16), this.skin));
    this.head.add(this.hair);
    for (const sx of [-1, 1]) {
      const eye = mesh(new THREE.SphereGeometry(0.036, 10, 8), ink, sx * 0.12, 0.02, 0.312, false);
      this.eyes.push(eye);
      this.head.add(eye);
      const brow = mesh(new THREE.CapsuleGeometry(0.011, 0.07, 3, 6), this.hairMat, sx * 0.12, 0.105, 0.315, false);
      brow.rotation.z = Math.PI / 2 - sx * 0.12;
      this.head.add(brow);
      this.head.add(mesh(new THREE.SphereGeometry(0.055, 10, 8), this.skin, sx * 0.335, -0.01, 0, false));
    }
    const smile = mesh(new THREE.TorusGeometry(0.06, 0.009, 6, 12, Math.PI * 0.7), ink, 0, -0.09, 0.318, false);
    smile.rotation.z = Math.PI * 1.15;
    this.head.add(smile);
    this.head.add(mesh(new THREE.SphereGeometry(0.036, 10, 8), this.skin, 0, -0.03, 0.34, false));
    this.body.add(this.head);

    const limb = (len: number, r: number, mat: THREE.Material, x: number, y: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      pivot.add(mesh(new THREE.CapsuleGeometry(r, len, 4, 8), mat, 0, -len / 2 - r / 2, 0));
      this.body.add(pivot);
      return pivot;
    };
    this.legL = limb(0.26, 0.085, pants, -0.105, HIPS);
    this.legR = limb(0.26, 0.085, pants, 0.105, HIPS);
    this.armL = limb(0.3, 0.062, this.shirt, -0.275, 0.95);
    this.armR = limb(0.3, 0.062, this.shirt, 0.275, 0.95);
    for (const arm of [this.armL, this.armR]) {
      arm.add(mesh(new THREE.SphereGeometry(0.062, 12, 10), this.skin, 0, -0.41, 0));
    }
    this.buildHair();
    this.tagged = opts.tag !== false;
    this.setName(name);
  }

  setName(name: string): void {
    if (name === this.tagText || !this.tagged) return;
    if (this.tag) {
      this.root.remove(this.tag);
      disposeSprite(this.tag);
    }
    this.tagText = name;
    this.tag = textSprite(name, { bg: "#fffaf3", size: 34 });
    this.tag.position.y = 1.86;
    this.root.add(this.tag);
  }

  setLook(look: Look): void {
    if (
      look.skin === this.look.skin &&
      look.hair === this.look.hair &&
      look.hairColor === this.look.hairColor &&
      look.shirt === this.look.shirt
    )
      return;
    this.look = { ...look };
    this.shirt.color.copy(tone(SHIRT_COLORS[look.shirt]));
    this.skin.color.copy(tone(SKIN_TONES[look.skin]));
    this.hairMat.color.copy(tone(HAIR_COLORS[look.hairColor]));
    this.buildHair();
  }

  private buildHair(): void {
    for (const c of [...this.hair.children]) this.hair.remove(c);
    const m = this.hairMat;
    const style = this.look.hair;
    if (style === "bald") return;
    // A cap over the top and back of the head, leaving the face clear.
    const cap = mesh(new THREE.SphereGeometry(0.365, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), m, 0, 0.02, -0.02);
    cap.rotation.x = -0.32;
    this.hair.add(cap);
    if (style === "long") {
      const back = mesh(new THREE.CapsuleGeometry(0.3, 0.32, 4, 14), m, 0, -0.18, -0.12);
      back.scale.set(1.05, 1, 0.7);
      this.hair.add(back);
    } else if (style === "bun") {
      this.hair.add(mesh(new THREE.SphereGeometry(0.15, 14, 10), m, 0, 0.32, -0.18));
    } else if (style === "spiky") {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const spike = mesh(new THREE.ConeGeometry(0.07, 0.24, 6), m, Math.sin(a) * 0.17, 0.33, Math.cos(a) * 0.17 - 0.05);
        spike.rotation.set(Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5);
        this.hair.add(spike);
      }
    } else if (style === "curly") {
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        const y = 0.12 + (i % 2) * 0.12;
        this.hair.add(mesh(new THREE.SphereGeometry(0.1, 10, 8), m, Math.sin(a) * 0.29, y, Math.cos(a) * 0.29 - 0.06));
      }
    } else if (style === "ponytail") {
      const tail = mesh(new THREE.CapsuleGeometry(0.08, 0.3, 4, 10), m, 0, -0.06, -0.36);
      tail.rotation.x = 0.4;
      this.hair.add(tail);
    }
  }

  /** Advance the walk cycle; `speed` is how fast it's moving (0 = standing). */
  update(dt: number, speed: number): void {
    if (this.seated) {
      const ease = Math.min(1, dt * 10);
      this.legL.rotation.x += (-1.45 - this.legL.rotation.x) * ease;
      this.legR.rotation.x += (-1.45 - this.legR.rotation.x) * ease;
      this.armL.rotation.x += (-0.5 - this.armL.rotation.x) * ease;
      this.armR.rotation.x += (-0.5 - this.armR.rotation.x) * ease;
      this.body.position.y = -0.22;
      this.body.rotation.z = 0;
      return;
    }
    if (this.riding) {
      // Side-on stance, knees soft, arms out, a little sway with speed.
      const ease = Math.min(1, dt * 10);
      const sway = Math.sin((this.phase += dt * 3)) * Math.min(1, speed / 6) * 0.08;
      this.legL.rotation.x += (0.28 - this.legL.rotation.x) * ease;
      this.legR.rotation.x += (-0.28 - this.legR.rotation.x) * ease;
      this.armL.rotation.x += (-0.3 - this.armL.rotation.x) * ease;
      this.armR.rotation.x += (0.3 - this.armR.rotation.x) * ease;
      this.body.position.y = 0.13 + sway * 0.2;
      this.body.rotation.z = sway;
      return;
    }
    this.body.rotation.z = 0;
    const walking = speed > 0.1;
    this.phase += dt * (walking ? 9 : 2);
    const swing = walking ? Math.sin(this.phase) * 0.7 : 0;
    const ease = Math.min(1, dt * 12);
    this.legL.rotation.x += (swing - this.legL.rotation.x) * ease;
    this.legR.rotation.x += (-swing - this.legR.rotation.x) * ease;
    this.armL.rotation.x += (-swing * 0.8 - this.armL.rotation.x) * ease;
    this.armR.rotation.x += (swing * 0.8 - this.armR.rotation.x) * ease;
    this.body.position.y = walking ? Math.abs(Math.sin(this.phase)) * 0.06 : Math.sin(this.phase) * 0.008;

    this.blinkAt -= dt;
    const closed = this.blinkAt < 0.12;
    for (const e of this.eyes) e.scale.y = closed ? 0.15 : 1;
    if (this.blinkAt < 0) this.blinkAt = 2 + Math.random() * 4;
  }

  dispose(): void {
    if (this.tag) disposeSprite(this.tag);
  }
}

// ---------------------------------------------------------------------------
// Bot (a worker)
// ---------------------------------------------------------------------------

/** What a worker is doing this frame, as far as its animation cares. */
export interface BotPose {
  /** Sitting in its desk chair. */
  seated: boolean;
  /** Walking to or from the line. */
  walking: boolean;
  status: WorkerStatus;
}

// Shapes every bot shares (made once, reused): a worker is a dozen or so
// small meshes, so sharing geometry keeps a full office cheap.
let G: ReturnType<typeof makeGeometry> | null = null;
function geo(): ReturnType<typeof makeGeometry> {
  return (G ??= makeGeometry());
}
function makeGeometry() {
  const half = (r: number) => new THREE.SphereGeometry(r, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  return {
    torso: lathe([[0, 0.17], [0.13, 0.17], [0.2, 0.21], [0.235, 0.3], [0.235, 0.38], [0.2, 0.45], [0.12, 0.485], [0, 0.49]], 28),
    neck: new THREE.CylinderGeometry(0.1, 0.12, 0.07, 18),
    head: new THREE.SphereGeometry(0.28, 32, 22).scale(1, 0.84, 0.96),
    // The visor: a patch of the same egg, standing a hair proud of the front.
    visor: new THREE.SphereGeometry(0.2865, 30, 14, Math.PI / 2 - 0.98, 1.96, 1.12, 0.86).scale(1, 0.84, 0.96),
    eye: new THREE.CapsuleGeometry(0.021, 0.045, 4, 10),
    chest: new THREE.CapsuleGeometry(0.014, 0.09, 4, 8).rotateZ(Math.PI / 2),
    joint: new THREE.SphereGeometry(0.05, 12, 10),
    band: new THREE.TorusGeometry(0.29, 0.025, 6, 20, Math.PI),
    cup: new THREE.SphereGeometry(0.07, 10, 8),
    bigCup: new THREE.CylinderGeometry(0.1, 0.1, 0.07, 14),
    mic: new THREE.CylinderGeometry(0.012, 0.012, 0.2, 5),
    antenna: new THREE.CylinderGeometry(0.008, 0.012, 0.16, 8),
    bulb: new THREE.SphereGeometry(0.036, 12, 10),
    arm: new THREE.CapsuleGeometry(0.04, 0.17, 4, 10),
    foot: new THREE.CapsuleGeometry(0.06, 0.1, 4, 8),
    smile: new THREE.TorusGeometry(0.045, 0.007, 6, 14, Math.PI),
    grin: new THREE.CircleGeometry(0.05, 16, Math.PI, Math.PI),
    lens: new THREE.BoxGeometry(0.15, 0.09, 0.03),
    bridge: new THREE.BoxGeometry(0.08, 0.02, 0.02),
    ring: new THREE.TorusGeometry(0.075, 0.012, 6, 16),
    brow: new THREE.BoxGeometry(0.075, 0.012, 0.012),
    dome: half(0.285),
    beanieBand: new THREE.TorusGeometry(0.275, 0.035, 6, 20),
    pompom: new THREE.SphereGeometry(0.06, 10, 8),
    brim: new THREE.CylinderGeometry(0.2, 0.2, 0.025, 16, 1, false, -Math.PI / 2, Math.PI),
    crownBase: new THREE.CylinderGeometry(0.2, 0.2, 0.09, 16, 1, true),
    spike: new THREE.ConeGeometry(0.045, 0.1, 6),
    party: new THREE.ConeGeometry(0.12, 0.32, 14),
    wizard: new THREE.ConeGeometry(0.2, 0.5, 16),
    wizardBrim: new THREE.CylinderGeometry(0.34, 0.34, 0.025, 20),
    bowWing: new THREE.ConeGeometry(0.06, 0.1, 4),
    knot: new THREE.SphereGeometry(0.03, 8, 6),
    scarf: new THREE.TorusGeometry(0.235, 0.05, 8, 20),
    tail: new THREE.BoxGeometry(0.08, 0.2, 0.04),
    badge: new THREE.CylinderGeometry(0.06, 0.06, 0.02, 16),
    stache: new THREE.CapsuleGeometry(0.025, 0.07, 4, 8),
  };
}

const GOLD = "#c9a24d";

/** What every robot's made of: glazed ceramic, smoked glass, dark rubber, and the light in its eyes. */
const SHELL = new THREE.MeshStandardMaterial({ color: "#efebe3", roughness: 0.32, metalness: 0 });
const GLASS = new THREE.MeshStandardMaterial({ color: "#101214", roughness: 0.08, metalness: 0.2 });
const RUBBER = new THREE.MeshStandardMaterial({ color: "#2a2927", roughness: 0.7 });
/** Every painted part of a still robot, its colors in its vertices. */
const PAINTED = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 });
const LED = new THREE.MeshBasicMaterial({ color: "#d9f6ff" });

/** Shapes made once and used by every robot that has them. */
const madeOnce = new Map<string, THREE.BufferGeometry>();
function shared(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = madeOnce.get(key);
  if (!g) madeOnce.set(key, (g = make()));
  return g;
}

/** Several shapes as one (their positions, normals and any colors). */
function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeGeometries(
    parts.map((p) => {
      const g = p.index ? p.toNonIndexed() : p;
      for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(k)) g.deleteAttribute(k);
      return g;
    }),
  );
}

/** A copy with a color in every corner. */
export function paintedIn(from: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const g = from.index ? from.toNonIndexed() : from.clone();
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(c, i * 3);
  return g.setAttribute("color", new THREE.BufferAttribute(c, 3));
}
export { join as joined };

export class Bot {
  readonly root = new THREE.Group();
  /** The look it was built with, as a key (rebuild the bot when it changes). */
  readonly lookKey: string;
  /** Its character's name (null: it shows its agent's name). */
  name: string | null;
  private body = new THREE.Group();
  private bulb: THREE.MeshToonMaterial;
  private armL: THREE.Group;
  private armR: THREE.Group;
  private feet: THREE.Mesh[] = [];
  private eyes: THREE.Mesh[] = [];
  private card: THREE.Sprite | null = null;
  private cardKey = "";
  private t = Math.random() * 10;
  private blinkAt = Math.random() * 4;
  private canBlink = true;

  constructor(
    readonly agent: AgentKind,
    look: CharacterLook | null = null,
    name: string | null = null,
  ) {
    const l = look ?? { ...defaultLook(agent), color: AGENT_COLOR[agent] };
    this.lookKey = Bot.keyFor(agent, look);
    this.name = name;
    const g = geo();
    const skin = new THREE.MeshStandardMaterial({ color: tone(l.color), roughness: 0.42 });
    const ink = toon("#1d1d1d");
    const dark = toon(INK);
    const add = (geometry: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, shadow = false) => {
      const m = mesh(geometry, mat, x, y, z, shadow);
      this.body.add(m);
      return m;
    };

    this.root.add(this.body);
    add(g.torso, skin, 0, 0, 0, true);
    add(g.neck, RUBBER, 0, 0.5, 0);
    add(g.head, SHELL, 0, 0.74, 0, true);
    add(g.visor, GLASS, 0, 0.74, 0);
    this.buildFace(l, add, dark);
    this.buildHat(l, add, dark);
    this.buildAccessory(l, add, ink, dark);
    add(g.antenna, RUBBER, 0, 1.04, 0);
    this.bake();
    // Antenna with the status bulb.
    this.bulb = toonUnique(STATUS_BULB.booting);
    add(shared("lights", () => join([g.bulb.clone().translate(0, 1.14, 0), g.chest.clone().translate(0, 0.35, 0.236)])), this.bulb);

    const arm = (x: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.42, 0.03);
      pivot.add(mesh(shared("arm", () => join([paintedIn(g.joint, RUBBER.color), paintedIn(g.arm, SHELL.color).translate(0, -0.13, 0)])), PAINTED));
      this.body.add(pivot);
      return pivot;
    };
    this.armL = arm(-0.25);
    this.armR = arm(0.25);
    for (const sx of [-1, 1]) {
      const foot = add(g.foot, RUBBER, sx * 0.11, 0.1, 0.05);
      foot.rotation.x = Math.PI / 2;
      this.feet.push(foot);
    }
  }

  /**
   * What never moves on its own — head, body, hat and all — drawn as one piece
   * for the paint, one for the glass and one for the light: a robot was twenty
   * draws, and a full office has dozens of them. Shared by everyone with this look.
   */
  private bake(): void {
    const still = this.body.children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh && !this.eyes.includes(o as THREE.Mesh));
    const by = new Map<THREE.Material, THREE.Mesh[]>([[PAINTED, []], [GLASS, []], [LED, []]]);
    for (const m of still) (by.get(m.material as THREE.Material) ?? by.get(PAINTED)!).push(m);
    this.body.remove(...still);
    for (const [material, ms] of by) {
      if (!ms.length) continue;
      const kind = material === PAINTED ? "paint" : material === GLASS ? "glass" : "light";
      const g = shared(`${this.lookKey}|${kind}`, () =>
        join(ms.map((m) => (m.updateMatrix(), (material === PAINTED ? paintedIn(m.geometry, (m.material as THREE.MeshStandardMaterial).color) : m.geometry.clone()).applyMatrix4(m.matrix)))),
      );
      this.body.add(mesh(g, material, 0, 0, 0, material === PAINTED));
    }
  }

  /**
   * A look as a few still pieces (everything painted, the glass, the lights):
   * a robot is twenty-odd meshes, too many to have one sitting at every free desk.
   */
  static still(look: CharacterLook): { geometry: THREE.BufferGeometry; material: THREE.Material }[] {
    const bot = new Bot("claude", look);
    bot.bulb.color.set(STATUS_BULB.booting);
    bot.root.updateMatrixWorld(true);
    const by = new Map<THREE.Material, THREE.BufferGeometry[]>([[PAINTED, []], [GLASS, []], [LED, []]]);
    bot.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const own = m.material as THREE.MeshStandardMaterial;
      const material = own === (GLASS as THREE.Material) || own === (LED as unknown) ? own : PAINTED;
      const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", src.attributes.position);
      g.setAttribute("normal", src.attributes.normal);
      if (material === PAINTED) {
        const n = src.attributes.position.count;
        const c = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) own.color.toArray(c, i * 3);
        g.setAttribute("color", src.attributes.color ?? new THREE.BufferAttribute(c, 3));
      }
      by.get(material)!.push(g.applyMatrix4(m.matrixWorld));
    });
    bot.dispose();
    return [...by].filter(([, gs]) => gs.length).map(([material, gs]) => ({ material, geometry: mergeGeometries(gs) }));
  }

  /** The key a look builds to; a bot whose key differs needs rebuilding. */
  static keyFor(agent: AgentKind, look: CharacterLook | null): string {
    return look ? `${agent}|${look.color}|${look.face}|${look.hat}|${look.accessory}` : agent;
  }

  /** Its expression, in light on the visor. */
  private buildFace(l: CharacterLook, add: (g: THREE.BufferGeometry, m: THREE.Material, x?: number, y?: number, z?: number) => THREE.Mesh, dark: THREE.Material): void {
    const g = geo();
    for (const sx of [-1, 1]) {
      const eye = add(g.eye, LED, sx * 0.095, 0.745, 0.258);
      eye.rotation.y = sx * 0.36;
      eye.scale.z = 0.4;
      this.eyes.push(eye);
      if (l.face === "wink" && sx === 1) {
        // One eye shut in a happy squint.
        eye.scale.y = 0.2;
        eye.scale.x = 1.7;
        eye.userData.squint = true;
      }
      if (l.face === "sleepy") eye.userData.open = 0.45;
      if (l.face === "focused") {
        eye.userData.open = 0.75;
        const brow = add(g.brow, LED, sx * 0.095, 0.808, 0.258);
        brow.rotation.set(0, sx * 0.36, sx * 0.3);
      }
    }
    if (l.face === "cool") {
      // Shades over the eyes; no blinking behind them.
      this.canBlink = false;
      for (const sx of [-1, 1]) add(g.lens, dark, sx * 0.1, 0.75, 0.29);
      add(g.bridge, dark, 0, 0.76, 0.3);
    }
    if (l.face === "grin") {
      const mouth = add(g.grin, LED, 0, 0.684, 0.274);
      mouth.rotation.x = -0.2;
    } else if (l.face !== "focused") {
      const mouth = add(g.smile, LED, 0, 0.684, 0.27);
      mouth.rotation.z = Math.PI;
      if (l.face === "sleepy") mouth.scale.set(0.6, 0.5, 1);
    }
  }

  private buildHat(
    l: CharacterLook,
    add: (g: THREE.BufferGeometry, m: THREE.Material, x?: number, y?: number, z?: number) => THREE.Mesh,
    dark: THREE.Material,
  ): void {
    const g = geo();
    const accent = toon(l.color === "#ef476f" ? "#3d5a80" : "#ef476f");
    switch (l.hat) {
      case "headset": {
        // A band over the top, an ear cup each side, and a mic.
        add(g.band, dark, 0, 0.72, 0);
        for (const sx of [-1, 1]) add(g.cup, dark, sx * 0.29, 0.72, 0);
        add(g.mic, dark, 0.25, 0.62, 0.12).rotation.set(0.9, 0, 0.5);
        break;
      }
      case "headphones": {
        add(g.band, dark, 0, 0.72, 0);
        for (const sx of [-1, 1]) add(g.bigCup, accent, sx * 0.3, 0.72, 0).rotation.z = Math.PI / 2;
        break;
      }
      case "cap": {
        const dome = add(g.dome, accent, 0, 0.83, 0);
        dome.scale.y = 0.55;
        add(g.brim, accent, 0, 0.84, 0.16).rotation.y = Math.PI;
        break;
      }
      case "beanie": {
        const dome = add(g.dome, accent, 0, 0.8, 0);
        dome.scale.y = 0.75;
        add(g.beanieBand, toon("#fffaf3"), 0, 0.82, 0).rotation.x = Math.PI / 2;
        add(g.pompom, toon("#fffaf3"), 0.13, 1.03, 0);
        break;
      }
      case "crown": {
        const gold = toon(GOLD);
        add(g.crownBase, gold, 0, 0.95, 0);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          add(g.spike, gold, Math.sin(a) * 0.19, 1.04, Math.cos(a) * 0.19);
        }
        break;
      }
      case "party": {
        const hat = add(g.party, accent, 0.13, 1.03, 0);
        hat.rotation.z = -0.35;
        add(g.pompom, toon(GOLD), 0.19, 1.19, 0);
        break;
      }
      case "wizard": {
        const purple = toon("#5a3d9a");
        add(g.wizardBrim, purple, 0, 0.86, 0);
        const cone = add(g.wizard, purple, -0.06, 1.1, -0.02);
        cone.rotation.z = 0.25;
        add(g.spike, toon(GOLD), -0.04, 1.02, 0.17).rotation.x = 0.6;
        break;
      }
      case "none":
        break;
    }
  }

  private buildAccessory(
    l: CharacterLook,
    add: (g: THREE.BufferGeometry, m: THREE.Material, x?: number, y?: number, z?: number) => THREE.Mesh,
    ink: THREE.Material,
    dark: THREE.Material,
  ): void {
    const g = geo();
    switch (l.accessory) {
      case "glasses": {
        if (l.face === "cool") break;
        for (const sx of [-1, 1]) add(g.ring, dark, sx * 0.11, 0.7, 0.29);
        add(g.bridge, dark, 0, 0.71, 0.3);
        break;
      }
      case "bowtie": {
        const red = toon("#ef476f");
        for (const sx of [-1, 1]) add(g.bowWing, red, sx * 0.06, 0.38, 0.25).rotation.z = sx * Math.PI / 2;
        add(g.knot, red, 0, 0.38, 0.27);
        break;
      }
      case "scarf": {
        const scarf = toon("#06d6a0");
        add(g.scarf, scarf, 0, 0.4, 0).rotation.x = Math.PI / 2;
        add(g.tail, scarf, 0.12, 0.28, 0.22).rotation.z = 0.15;
        break;
      }
      case "badge": {
        add(g.badge, toon(GOLD), -0.13, 0.45, 0.25).rotation.x = Math.PI / 2;
        break;
      }
      case "mustache": {
        for (const sx of [-1, 1]) {
          const half = add(g.stache, ink, sx * 0.05, 0.6, 0.27);
          half.rotation.z = Math.PI / 2 + sx * 0.25;
        }
        break;
      }
      case "none":
        break;
    }
  }

  /**
   * The card over its head: a status chip, the agent's name and what it's
   * doing. `onStage` says whether it's the one presenting (rather than waiting
   * in line).
   */
  setCard(status: WorkerStatus, hiredBy: string, activity: string, onStage = false, doing = ""): void {
    const base = status === "presenting" && !onStage ? IN_LINE : CHIP[status];
    // At work, the chip says what it's on right now, in a word or three.
    const chip: typeof base = status === "working" && doing ? [doingLabel(doing), base[1], base[2]] : base;
    const key = `${status}|${hiredBy}|${activity}|${onStage}|${this.name ?? ""}|${chip[0]}`;
    if (key === this.cardKey) return;
    this.cardKey = key;
    if (this.card) {
      this.root.remove(this.card);
      disposeSprite(this.card);
    }
    const hot = status === "waiting" || status === "presenting";
    this.card = cardSprite({
      chip: { text: chip[0], bg: chip[1], color: chip[2] },
      title: this.name ? `${this.name} · ${AGENT_LABELS[this.agent]}` : `${AGENT_LABELS[this.agent]} · ${hiredBy}`,
      body: activity,
      border: hot ? STATUS_BULB[status] : undefined,
    });
    this.card.position.y = 1.32;
    this.root.add(this.card);
  }

  update(dt: number, pose: BotPose): void {
    this.t += dt;
    const t = this.t;
    const s = pose.status;
    const bulbColor = STATUS_BULB[s];
    this.bulb.color.set(bulbColor);
    const pulse = s === "waiting" ? 0.5 + 0.5 * Math.sin(t * 8) : s === "working" ? 0.35 : 0.2;
    this.bulb.emissive.set(bulbColor).multiplyScalar(pulse);

    let bodyY = 0;
    let armL = 0;
    let armR = 0;
    let tilt = 0;
    if (pose.walking) {
      // A waddle: a hop each step and a side-to-side sway.
      bodyY = Math.abs(Math.sin(t * 10)) * 0.08;
      tilt = Math.sin(t * 10) * 0.12;
      armL = Math.sin(t * 10) * 0.6;
      armR = -armL;
      this.feet[0].position.z = 0.05 + Math.sin(t * 10) * 0.06;
      this.feet[1].position.z = 0.05 - Math.sin(t * 10) * 0.06;
    } else {
      for (const f of this.feet) f.position.z = 0.05;
      if (s === "working" && pose.seated) {
        // Typing: both hands out at the keyboard, tapping.
        armL = -1.25 + Math.sin(t * 22) * 0.12;
        armR = -1.25 + Math.sin(t * 22 + 1.7) * 0.12;
        bodyY = Math.abs(Math.sin(t * 3)) * 0.01;
      } else if (s === "waiting") {
        // Hopping and waving for attention.
        bodyY = Math.max(0, Math.sin(t * 6)) * 0.18;
        armR = -2.6 + Math.sin(t * 12) * 0.35;
      } else if (s === "done") {
        bodyY = Math.max(0, Math.sin(t * 7)) * 0.12;
        armL = armR = -2.4;
      } else if (s === "presenting") {
        // Gesturing at the screen while it talks.
        armR = -1.4 + Math.sin(t * 2.4) * 0.5;
        armL = -0.4 + Math.sin(t * 1.7) * 0.2;
        bodyY = Math.abs(Math.sin(t * 2)) * 0.02;
      } else {
        bodyY = Math.sin(t * 2) * 0.012;
      }
    }
    const ease = Math.min(1, dt * 10);
    this.body.position.y += (bodyY - this.body.position.y) * ease;
    this.body.rotation.z += (tilt - this.body.rotation.z) * ease;
    this.armL.rotation.x += (armL - this.armL.rotation.x) * ease;
    this.armR.rotation.x += (armR - this.armR.rotation.x) * ease;

    this.blinkAt -= dt;
    const closed = this.canBlink && this.blinkAt < 0.1;
    for (const e of this.eyes) if (e.userData.squint !== true) e.scale.y = (closed ? 0.12 : 1) * ((e.userData.open as number | undefined) ?? 1);
    if (this.blinkAt < 0) this.blinkAt = 2 + Math.random() * 4;
  }

  dispose(): void {
    if (this.card) disposeSprite(this.card);
  }
}

/** The chip of a worker waiting in line outside your office. */
const IN_LINE: [string, string, string] = ["⏳ IN LINE", "#d6cbe0", INK];

/** Status pill text, background and text color. */
const CHIP: Record<WorkerStatus, [string, string, string]> = {
  booting: ["⏳ STARTING", STATUS_BULB.booting, INK],
  idle: ["💬 READY", STATUS_BULB.idle, INK],
  working: ["⌨️ WORKING", STATUS_BULB.working, INK],
  waiting: ["🙋 NEEDS YOU", STATUS_BULB.waiting, "#ffffff"],
  presenting: ["🎤 PRESENTING", STATUS_BULB.presenting, "#ffffff"],
  done: ["✅ DONE", STATUS_BULB.done, INK],
  asleep: ["💤 ASLEEP", STATUS_BULB.asleep, "#ffffff"],
};

/** The off-duty colleagues' looks: which one sits where goes by the desk, so it's always the same one. */
const COLLEAGUES: readonly CharacterLook[] = [
  { color: "#5b8fa8", face: "smile", hat: "headphones", accessory: "none" },
  { color: "#c4785a", face: "grin", hat: "none", accessory: "glasses" },
  { color: "#7f9a6b", face: "sleepy", hat: "beanie", accessory: "none" },
  { color: "#7d6a9c", face: "wink", hat: "cap", accessory: "none" },
  { color: "#c99a3e", face: "smile", hat: "headset", accessory: "badge" },
  { color: "#6d7f8c", face: "cool", hat: "none", accessory: "bowtie" },
  { color: "#b5656b", face: "smile", hat: "none", accessory: "scarf" },
];
const baked = new Map<number, ReturnType<typeof Bot.still>>();

/**
 * Someone in the chair of a desk nobody's been hired for: a robot off the
 * clock. Only a figure — no agent runs, so it costs nothing — until you put
 * it to work.
 */
export function colleague(index: number): THREE.Group {
  const k = (index * 3) % COLLEAGUES.length;
  let parts = baked.get(k);
  if (!parts) baked.set(k, (parts = Bot.still(COLLEAGUES[k])));
  const g = new THREE.Group();
  for (const p of parts) {
    const m = new THREE.Mesh(p.geometry, p.material);
    m.castShadow = p.material === PAINTED;
    m.receiveShadow = m.castShadow;
    g.add(m);
  }
  return g;
}

import { Pace } from "./pace.js";
import { Portals } from "./portals.js";
import { buildUpstairs, type Upstairs } from "./upstairs.js";
import { buildWestWing, type WestWing } from "./westwing.js";
import { contactShadows } from "./contact.js";
import { Sky } from "./sky.js";
import { LANES, buildPipeline, currentGoal, type Pipeline } from "../../shared/pipeline.js";
import { buildParkland, type Parkland } from "./parkland.js";
import { UPSTAIRS, UP_HEIGHT, BREAK_SPOTS, waitSpot, TEAM_FLOOR, TEAM_DESK_IDS, floorOf, type WalkPt } from "../../shared/layout.js";
import { huddleSpot } from "../../shared/huddle.js";
import { MORE_TEAM_DESK_IDS, POOL, TEAM_FLOORS, openTeamFloors, teamFloorIndex, teamFloorRect } from "../../shared/layout.js";
import { addPool, type PoolScene } from "./pool.js";
import { buildTeamFloor, type TeamFloor } from "./teamfloor.js";
import * as THREE from "three";
// Only what moved gets its matrices recomputed (see there).
import "./fastMatrices.js";
import { drawnBy, isMergedPart, mergeStatic, mergeStats, pinsOf } from "./mergeStatic.js";
import type { Desk, Look, Peer, Presentation } from "../../shared/protocol.js";
import type { Idea } from "../../shared/ideas.js";
import { AGENT_LABELS } from "../../shared/protocol.js";
import {
  DESK_BY_ID,
  ELEVATOR,
  FLOOR,
  IDEA_BOARDS,
  type IdeaBoardId,
  REVIEW_SPOT,
  MONITOR_WALL,
  WALL_HEIGHT,
  WEST,
  WEST_SPLIT_Z,
  WORLD_BOUNDS,
  cameraOccluders,
  isIndoors,
  roomAt,
  type Box3D,
  SPAWN,
  deskSeat,
  inMyOffice,
  lineSpot,
  route,
  seesAcrossHall,
} from "../../shared/layout.js";
import { Bot, colleague, Person } from "./characters.js";
import { Laptop } from "./laptop.js";
import { paintMonitorWall, stepCamera, type WallView } from "./monitorwall.js";

/** Where the sun is from what it lights, and its shadow map's two directions. */
const SUN_FROM = new THREE.Vector3(-8, 18, 10);
const SUN_RIGHT = new THREE.Vector3(0, 1, 0).cross(SUN_FROM).normalize();
const SUN_UP = SUN_FROM.clone().cross(SUN_RIGHT).normalize();

/** The rooms across the hallway from the work floor (lobby aside: you see right through it). */
const HALL_ROOMS = { kitchen: 1, standup: 1, game: 1 } as const;
type HallRoom = keyof typeof HALL_ROOMS;

/** How long each camera stays up when the monitor wall cycles. */
const CCTV_CYCLE_MS = 8000;
import { SEAT_Y, buildOffice, setNameplate, type Collider, type LiveBoard, type Office } from "./office.js";
import { buildRooms, type Rooms } from "./rooms.js";
import { buildGameRoom, type GameRoom } from "./gameroom.js";
import { listenToStudio, studioPlaced } from "./studio.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { buildProps, modelsPlaced, type Props } from "./props.js";
import { buildCars, drive, type Car, type DriveInput } from "./cars.js";
import { addExtras, type Extras } from "./extras.js";
import { Hoops, SoccerBall } from "./minigames.js";
import { Hand } from "./hand.js";
import {
  paintBlankBoard,
  paintGoalsBoard,
  paintPipelineBoard,
  paintIdeaBoard,
  paintLineBoard,
  paintSlide,
  paintStandupBoard,
  paintTv,
  paintWorkersBoard,
} from "./boards.js";
import { TONES, briefLine, type ProgressState, type ToneId } from "../../shared/progress.js";
import { DISPLAY, disposeSprite, fitLabels, label, textSprite } from "./toon.js";

/**
 * The 3D office: renderer, camera, lights and the room (office.ts), plus the
 * live things in it — the people, the workers at their desks or in line for
 * your office, the laptops showing their terminals, and the boards and
 * screens. State comes in through sync(); update() animates; render() draws.
 */

const PLAYER_RADIUS = 0.35;
/** How often a board out of sight is repainted (one at a time; see paintABoard). */
const AWAY_PAINT_MS = 4000;
const WORKER_SPEED = 3.6;
/** How far behind its chair a worker stands to talk with you. */
const STAND_BACK = 0.62;

type Pt = { x: number; z: number };

interface WorkerView {
  bot: Bot;
  /** Where it's walking, point by point; empty once it's there. */
  path: Pt[];
  /** Where it's headed in the end, and the facing it settles into there. */
  dest: Pt & { facing: number; seated: boolean };
  destKey: string;
  pos: THREE.Vector3;
  facing: number;
  seated: boolean;
  /** How far it's got up from its chair to talk with you: 0 sitting … 1 standing in front of it. */
  up: number;
  speech: { sprite: THREE.Sprite; left: number } | null;
}

interface PeerView {
  person: Person;
  target: THREE.Vector3;
  facing: number;
}

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** The local player's avatar group; moved by the Player controller. */
  readonly player: THREE.Group;
  private me: Person;
  private lastMe = new THREE.Vector3();

  private office: Office;
  private rooms: Rooms;
  readonly gameRoom: GameRoom;
  /** Mission control and the atrium, off the work floor's west wall. */
  private west: WestWing;
  private sky = new Sky();
  readonly hoops: Hoops;
  readonly ball: SoccerBall;
  private colliders: Collider[];
  private occluders: Box3D[];
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private tone: ToneId | null = null;
  /** The floating key over whatever E would use right now. */
  private prompt: THREE.Sprite;
  private promptAt: THREE.Vector3 | null = null;
  /** Follow the real time of day (off: always daytime). */
  private dayNight = true;
  private lastSkyMinute = -1;
  private ambient: THREE.AmbientLight;
  /** Daylight outside right now: 0 night … 1 day. */
  private daylight = 1;
  /** The light level you're seeing: the sky's outdoors, office lights indoors. Eased. */
  private seen = 1;
  /** Your arm in first person; it hangs off the camera. */
  readonly hand: Hand;
  private firstPerson = false;
  /** In VR (set by setXR). */
  private xr = false;
  private showHand = true;
  /** How far you can walk (and the third-person camera can go): the campus, or floor 2. */
  private groundBounds = { minX: WORLD_BOUNDS.minX + 0.4, maxX: WORLD_BOUNDS.maxX - 0.4, minZ: WORLD_BOUNDS.minZ + 0.4, maxZ: WORLD_BOUNDS.maxZ - 0.4 };
  private upBounds = { minX: UPSTAIRS.minX + 0.4, maxX: UPSTAIRS.maxX - 0.4, minZ: UPSTAIRS.minZ + 0.4, maxZ: UPSTAIRS.maxZ - 0.4 };
  private teamBounds = { minX: TEAM_FLOOR.minX + 0.4, maxX: TEAM_FLOOR.maxX - 0.4, minZ: TEAM_FLOOR.minZ + 0.4, maxZ: TEAM_FLOOR.maxZ - 0.4 };
  get bounds(): { minX: number; maxX: number; minZ: number; maxZ: number } {
    return this.boundsAt(this.player.position.x);
  }
  private boundsAt(x: number): { minX: number; maxX: number; minZ: number; maxZ: number } {
    const f = floorOf(x);
    if (f > 3) {
      const r = teamFloorRect(f - 3);
      return { minX: r.minX + 0.4, maxX: r.maxX - 0.4, minZ: r.minZ + 0.4, maxZ: r.maxZ - 0.4 };
    }
    return f === 3 ? this.teamBounds : f === 2 ? this.upBounds : this.groundBounds;
  }
  /** Floors 4 and up (the same team floor again, further east), for a growing team. */
  readonly moreTeamFloors: TeamFloor[] = [];
  /** How many team floors are open (1: just floor 3): one more each time the last fills up. */
  teamFloorsOpen = 1;
  /** The pool table in the game room. */
  readonly pool: PoolScene;
  /** Floor 3, the team floor (its desks are the office's, moved up there). */
  readonly teamFloor: TeamFloor;
  /** Floor 2, up the elevator. */
  readonly upstairs: Upstairs;
  /** Out back: the track, the campfire, the garden, the pond. */
  readonly park: Parkland;
  /** Kenney's furniture and things to use: popcorn, the radio, the lamp, the cat, paper toss. */
  readonly props: Props;
  /** The cars on the street (you can drive them). */
  readonly cars: Car[];
  /** The second batch's props out on the grounds and on floor 2 (the office's are in props.group). */
  private extras: Extras;
  private laptops = new Map<string, Laptop>();
  private workers = new Map<string, WorkerView>();
  private peers = new Map<string, PeerView>();
  private desks: Desk[] = [];
  private line: Presentation[] = [];
  /** The worker presenting in your office right now, and which slide is up. */
  private presenting: string | null = null;
  private slide = 0;
  private boardsDirty = true;
  private progress: ProgressState | null = null;
  private lastTvSecond = -1;
  private lastCardTick = 0;
  /** Seconds left in the gong's swing. */
  private gongT = 0;
  private tmp = new THREE.Vector3();
  /** When each worker last ran out of things to do (for its breaks). */
  private idleSince = new Map<string, number>();
  /** Workers standing at the stand-up waiting for a task, and where. */
  private waitingAt = new Map<string, Pt>();
  private lastBreakLook = 0;
  private camAt = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, look: Look, name: string) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Shadows are redrawn when render() says so (see there).
    this.renderer.shadowMap.autoUpdate = false;
    this.portals.keepShadows(this.renderer);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Highlights roll off instead of clipping; screens and signs keep their colors.
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.02;

    this.scene.background = new THREE.Color("#bfe3ff");
    this.scene.fog = new THREE.Fog("#bfe3ff", 40, 90);
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);

    // What leather, brass and polished wood reflect: a soft-lit room.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();

    this.hemi = new THREE.HemisphereLight("#fffaf2", "#a8937c", 1.35);
    this.scene.add(this.hemi);
    this.ambient = new THREE.AmbientLight("#ffffff", 0.55);
    this.scene.add(this.ambient);
    const sun = new THREE.DirectionalLight("#fff1d6", 1.6);
    this.sun = sun;
    sun.position.set(-8, 18, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 20, bottom: -20, near: 1, far: 60 });
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun);
    this.scene.add(sun.target);

    this.office = buildOffice();
    this.scene.add(this.office.group);
    this.rooms = buildRooms();
    this.scene.add(this.rooms.group);
    this.gameRoom = buildGameRoom();
    this.scene.add(this.gameRoom.group);
    this.west = buildWestWing();
    this.scene.add(this.west.group);
    this.scene.add(this.sky.mesh);
    this.hoops = new Hoops(this.scene);
    this.ball = new SoccerBall(this.scene);
    this.upstairs = buildUpstairs();
    this.teamFloor = buildTeamFloor();
    this.scene.add(this.teamFloor.group);
    // The arcade cabinets upstairs live on their floors.
    this.upstairs.group.add(this.gameRoom.upstairsCabinets[2]);
    this.teamFloor.group.add(this.gameRoom.upstairsCabinets[3]);
    this.teamFloor.group.visible = false;
    // The team floor's desks were built with the rest: up they go.
    for (const id of TEAM_DESK_IDS) {
      const view = this.office.desks.get(id);
      if (view) this.teamFloor.group.add(view.group);
    }
    // And the floors above it, with theirs.
    for (let k = 1; k < TEAM_FLOORS; k++) {
      const f = buildTeamFloor(k);
      f.group.visible = false;
      this.scene.add(f.group);
      this.moreTeamFloors.push(f);
    }
    for (const id of MORE_TEAM_DESK_IDS) {
      const view = this.office.desks.get(id);
      const def = DESK_BY_ID.get(id);
      if (view && def) this.moreTeamFloors[teamFloorIndex(def.x) - 1]?.group.add(view.group);
    }
    this.scene.add(this.upstairs.group);
    this.upstairs.group.visible = false;
    this.park = buildParkland();
    this.scene.add(this.park.group);
    this.props = buildProps();
    this.scene.add(this.props.group);
    this.extras = addExtras(this.props);
    this.pool = addPool(this.props);
    this.scene.add(this.extras.grounds, this.extras.upstairs);
    this.extras.upstairs.visible = false;
    const street = buildCars();
    this.cars = street.cars;
    // The cars' footprints move with them (they're kept up to date in place).
    this.colliders = [...this.office.colliders, ...this.rooms.colliders, ...this.west.colliders, ...this.west.glass, ...this.gameRoom.colliders, ...this.upstairs.colliders, ...this.teamFloor.colliders, ...this.moreTeamFloors.flatMap((f) => f.colliders), ...this.park.colliders, ...this.props.colliders, ...street.colliders];
    this.collectOccludable([this.office.group, this.rooms.group, this.west.group, this.gameRoom.group, this.teamFloor.group, ...this.moreTeamFloors.map((f) => f.group)]);
    // Lights in rooms that get hidden (the game room's neon, the pinball's flash) live in the
    // scene itself and are only dimmed while their room is hidden: three.js builds its shaders
    // for an exact number of lights, so a light coming and going recompiled every material on
    // screen — a fifth of a second's freeze each time you stepped outside or went upstairs.
    for (const root of [this.office.group, this.rooms.group, this.gameRoom.group, this.props.group, this.upstairs.group, this.park.group, this.extras.grounds, this.extras.upstairs]) {
      const lights: THREE.Light[] = [];
      root.traverse((o) => {
        if ((o as THREE.Light).isLight) lights.push(o as THREE.Light);
      });
      for (const light of lights) {
        const home = light.parent!;
        this.scene.attach(light);
        this.areaLights.push({ light, home });
      }
    }
    // Static furniture is drawn merged, one mesh per material and patch of floor (see
    // mergeStatic): far fewer draw calls in the scene, the outlines and the shadows. What
    // the builders handed back for us to drive (anchors, boards, the gong…) stays as it is.
    const mergeRoots = [this.office.group, this.rooms.group, ...Object.values(this.rooms.areas), this.west.mission, this.west.atrium, this.gameRoom.group, this.upstairs.group, this.teamFloor.group, ...this.moreTeamFloors.map((f) => f.group), this.park.group, this.extras.grounds, this.extras.upstairs, this.pool.group];
    mergeStatic(mergeRoots, pinsOf([this.office, this.rooms, this.west, this.gameRoom, this.upstairs, this.teamFloor, ...this.moreTeamFloors, this.park, this.extras, this.pool], mergeRoots));
    // Soft shadows where furniture meets the floor: one mesh for each group that's shown and hidden together.
    const still = [...this.office.colliders, ...this.rooms.colliders, ...this.gameRoom.colliders, ...this.upstairs.colliders, ...this.teamFloor.colliders, ...this.moreTeamFloors.flatMap((f) => f.colliders), ...this.props.colliders];
    const under = (group: THREE.Object3D, own: Collider[]) => own.length && group.add(contactShadows(own));
    const mid = (b: Collider) => ({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 });
    const onFloor = (n: number) => still.filter((b) => floorOf(mid(b).x) === n);
    const ground = onFloor(1);
    under(this.office.group, ground.filter((b) => isIndoors(mid(b).x, mid(b).z)));
    under(this.rooms.areas.grounds, ground.filter((b) => !isIndoors(mid(b).x, mid(b).z)));
    under(this.west.group, this.west.colliders);
    under(this.upstairs.group, onFloor(2));
    [this.teamFloor, ...this.moreTeamFloors].forEach((f, i) => under(f.group, onFloor(i + 3)));
    // The cars go in after: they move, so the see-through pass (fixed boxes) must never hide bits of them — their roofs vanished as you got in.
    this.rooms.areas.grounds.add(street.group);
    // Props' models load after this: each joins the camera's see-through pass as it arrives.
    const arrived = (m: THREE.Object3D) => {
      m.updateWorldMatrix(true, true);
      this.collectOccludable([m]);
      this.warm(m);
    };
    this.props.onModel = arrived;
    listenToStudio(arrived);
    this.occluders = [...cameraOccluders(), ...this.upstairs.occluders, ...this.teamFloor.occluders, ...this.moreTeamFloors.flatMap((f) => f.occluders)];
    this.occluders.push({
      minX: ELEVATOR.x - ELEVATOR.width / 2,
      maxX: ELEVATOR.x + ELEVATOR.width / 2,
      minZ: FLOOR.minZ - 1,
      maxZ: FLOOR.minZ + ELEVATOR.depth,
      minY: 0,
      maxY: WALL_HEIGHT,
    });
    for (const [id, view] of this.office.desks) {
      const laptop = new Laptop();
      view.laptopAnchor.add(laptop.group);
      this.laptops.set(id, laptop);
    }
    paintGoalsBoard(this.office.boards.goals.canvas, null);
    this.office.boards.goals.texture.needsUpdate = true;
    paintBlankBoard(this.office.reviewBoard.canvas);
    this.office.reviewBoard.texture.needsUpdate = true;
    this.paintIdeas();

    this.prompt = keySprite("E");
    this.prompt.visible = false;
    this.scene.add(this.prompt);
    this.board.visible = false;
    this.scene.add(this.board);
    this.hand = new Hand(look);
    this.camera.add(this.hand.group);
    this.scene.add(this.camera);
    this.hand.group.visible = false;
    // Your own name tag would hang right in front of the camera: others see it, you don't.
    this.me = new Person(name, look, { tag: false });
    this.player = this.me.root;
    this.player.position.set(SPAWN.x, 0, SPAWN.z);
    this.player.rotation.y = SPAWN.facing;
    this.lastMe.copy(this.player.position);
    this.scene.add(this.player);

    this.resize();
  }

  /** Float the E key over the thing you can use (null hides it). */
  setPrompt(at: { x: number; y: number; z: number } | null): void {
    this.promptAt = at ? new THREE.Vector3(at.x, at.y, at.z) : null;
    this.prompt.visible = at !== null;
  }

  /** Follow the real time of day, or keep it daytime. */
  setDayNight(on: boolean): void {
    this.dayNight = on;
    this.lastSkyMinute = -1;
  }

  /**
   * The sky, the sun and the fog by the hour: blue days, warm dawns and
   * dusks, a deep blue night with a cool moon. Indoors stays lit.
   */
  private updateSky(): void {
    const d = new Date();
    const minute = this.dayNight ? d.getHours() * 60 + d.getMinutes() : 12 * 60;
    if (minute === this.lastSkyMinute) return;
    this.lastSkyMinute = minute;
    const h = minute / 60;
    const DAY = new THREE.Color("#cbe8fb");
    const DUSK = new THREE.Color("#ffb38a");
    const NIGHT = new THREE.Color("#1c2547");
    // 0 = night, 1 = day, with dawn 5–7 and dusk 17–20 in between.
    const light = h < 5 ? 0 : h < 7 ? (h - 5) / 2 : h < 17 ? 1 : h < 20 ? 1 - (h - 17) / 3 : 0;
    const warm = 1 - Math.abs(light - 0.5) * 2; // strongest mid-dawn and mid-dusk
    const sky = NIGHT.clone().lerp(DAY, light).lerp(DUSK, warm * 0.55);
    (this.scene.background as THREE.Color).copy(sky);
    this.scene.fog?.color.copy(sky);
    this.sun.color.set(light > 0.2 ? "#fff1d6" : "#b8c8ff").lerp(new THREE.Color("#ffb070"), warm * 0.5);
    this.daylight = light;
    this.sky.setHour(h, sky, light, warm);
  }

  /**
   * How bright things look, eased each frame: outside it follows the sky, so
   * a night walk is dark; indoors the office lights are on.
   */
  private updateLight(dt: number): void {
    const p = this.player.position;
    const target = isIndoors(p.x, p.z) ? Math.max(this.daylight, 0.8) : this.daylight;
    this.seen += (target - this.seen) * Math.min(1, dt * 2.5);
    const l = this.seen;
    this.sun.intensity = 0.25 + 1.55 * l;
    this.hemi.intensity = 0.5 + 1.15 * l;
    this.ambient.intensity = 0.18 + 0.5 * l;
    this.scene.environmentIntensity = 0.16 + 0.26 * l;
    this.ambient.color.set("#ffffff").lerp(new THREE.Color("#8fa4ff"), (1 - l) * 0.5);
  }

  /** First person: hide your own avatar so it doesn't fill the view. */
  setFirstPerson(on: boolean): void {
    this.firstPerson = on;
    this.me.root.visible = !on && !this.selfHidden && !this.xr && !this.inCar;
    this.hand.group.visible = on && this.showHand && !this.xr;
  }

  setShowHand(on: boolean): void {
    this.showHand = on;
    this.hand.group.visible = this.firstPerson && on && !this.xr;
  }

  setMe(name: string, look: Look): void {
    this.me.setName(name);
    this.me.setLook(look);
    this.hand.setLook(look);
  }

  // --- state ------------------------------------------------------------------

  sync(desks: Desk[], line: Presentation[], peers: Peer[], selfId: string): void {
    this.synced();
    this.desks = desks;
    this.line = line;
    const taken = new Set(desks.filter((d) => d.worker).map((d) => d.id));
    this.teamFloorsOpen = openTeamFloors((id) => taken.has(id));
    this.syncDesks(desks);
    this.syncWorkers(desks, line);
    this.syncPeers(peers, selfId);
    this.boardsDirty = true;
  }

  /** Feed a worker's terminal output to its laptop. */
  output(deskId: string, data: string, fresh = false): void {
    const laptop = this.laptops.get(deskId);
    if (!laptop) return;
    if (fresh) laptop.reset();
    laptop.write(data);
    this.markBoards("monitorWall");
  }

  /** A worker's terminal was resized: its laptop follows, so lines wrap as they do there. */
  resizeTerminal(deskId: string, cols: number, rows: number): void {
    this.laptops.get(deskId)?.resize(cols, rows);
  }

  /** Draw a worker's live terminal into a box on any canvas (the Agent monitor's tiles). */
  paintTerminal(deskId: string, g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
    this.laptops.get(deskId)?.paintInto(g, x, y, w, h);
  }

  /** Goes up whenever a worker's terminal shows something new (0 for no laptop). */
  terminalVersion(deskId: string): number {
    return this.laptops.get(deskId)?.version ?? 0;
  }

  /** What the monitor wall shows: all the cameras or one, which, cycling or not, and whether you're in its chair. */
  readonly cctv: WallView = { mode: "grid", cam: null, cycle: false, seated: false };
  private cctvNext = 0;

  /** Change what the wall shows (and repaint it now). */
  setCctv(change: Partial<WallView>): void {
    Object.assign(this.cctv, change);
    if (change.cycle) this.cctvNext = performance.now() + CCTV_CYCLE_MS;
    this.markBoards("monitorWall");
    const b = this.boards().find((x) => x.name === "monitorWall");
    if (b) b.lastAt = 0;
  }

  /** The next (or previous) camera. */
  stepCctv(by: number): string | null {
    const cam = stepCamera(this.desks, this.cctv.cam, by);
    this.setCctv({ cam });
    return cam;
  }

  /** Whether you're standing at the monitor wall in your office. */
  nearMonitorWall(x: number, z: number): boolean {
    return inMyOffice({ x, z }) && Math.hypot(x - MONITOR_WALL.spot.x, z - MONITOR_WALL.spot.z) < MONITOR_WALL.r;
  }

  /** Goals and the focus session changed: repaint the Goals board (and the TV). */
  setProgress(p: ProgressState): void {
    this.progress = p;
    this.setTone(p.session?.tone ?? null);
    this.boardsDirty = true;
  }

  /** The session's tone colors the light a little, so the office feels different in each. */
  private setTone(tone: ToneId | null): void {
    if (tone === this.tone) return;
    this.tone = tone;
    const def = TONES.find((t) => t.id === tone);
    const sky = new THREE.Color("#fff5e6");
    if (def) sky.lerp(new THREE.Color(def.color), 0.22);
    this.hemi.color.copy(sky);
  }

  /** A task shipped: the gong swings. */
  ringGong(): void {
    this.gongT = 2.5;
  }

  /** The goal shipped: Mission control's rocket flies. */
  launch(): void {
    this.west.launch();
  }

  /** The goal in play, end to end (null with no goals); worked out again when the office or its goals change. */
  private pipeline(): Pipeline | null {
    const p = this.progress;
    const goal = p && currentGoal(p.goals, p.session?.goalId);
    return goal ? buildPipeline(goal, this.desks, p.goals, this.line) : null;
  }

  /** Who's presenting in your office (they walk to the podium), and the slide up. */
  setPresenting(deskId: string | null, slide = 0): void {
    if (deskId !== this.presenting) {
      this.presenting = deskId;
      this.syncWorkers(this.desks, this.line);
    }
    this.slide = slide;
    this.boardsDirty = true;
  }

  /** Copy the review whiteboard you're drawing on onto the one in your office. */
  showReviewBoard(source: HTMLCanvasElement | null): void {
    const b = this.office.reviewBoard;
    if (!source) paintBlankBoard(b.canvas);
    else {
      const g = b.canvas.getContext("2d")!;
      g.fillStyle = "#fbfdff";
      g.fillRect(0, 0, b.canvas.width, b.canvas.height);
      g.drawImage(source, 0, 0, b.canvas.width, b.canvas.height);
    }
    b.texture.needsUpdate = true;
  }

  // --- idea boards ---------------------------------------------------------------

  private ideas: Idea[] = [];
  private ideaThumbs = new Map<string, HTMLImageElement>();
  /** The board you're drawing at, and your sketch (mirrored onto it). */
  private ideaLive: { board: IdeaBoardId; sketch: HTMLCanvasElement } | null = null;

  /** What's pinned changed: repaint both idea boards (thumbnails load in the background). */
  setIdeas(ideas: Idea[]): void {
    this.ideas = ideas;
    for (const i of ideas) {
      const img = this.ideaThumbs.get(i.id);
      if (i.thumb && img?.src !== i.thumb) {
        const next = new Image();
        next.onload = () => this.paintIdeas();
        next.src = i.thumb;
        this.ideaThumbs.set(i.id, next);
      } else if (!i.thumb) this.ideaThumbs.delete(i.id);
    }
    this.paintIdeas();
  }

  /** Mirror the sketch you're drawing onto the idea board you're at (null: back to the notes). */
  showIdeaSketch(board: IdeaBoardId | null, sketch: HTMLCanvasElement | null): void {
    this.ideaLive = board && sketch ? { board, sketch } : null;
    this.paintIdeas();
  }

  /** The idea boards' faces, each tagged with its board's id (userData.board), for drawing on in VR. */
  ideaBoardFaces(): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [id, b] of [
      ["floor", this.office.ideaBoard],
      ["standup", this.rooms.standupIdeas],
    ] as const) {
      for (const f of b.faces ?? []) {
        f.userData.board = id;
        out.push(f);
      }
    }
    return out;
  }

  /** The idea board you're standing at, if any. */
  ideaBoardAt(x: number, z: number): (typeof IDEA_BOARDS)[number] | null {
    return IDEA_BOARDS.find((b) => Math.hypot(x - b.spot.x, z - b.spot.z) < b.r) ?? null;
  }

  private paintIdeas(): void {
    const boards: [IdeaBoardId, LiveBoard][] = [
      ["floor", this.office.ideaBoard],
      ["standup", this.rooms.standupIdeas],
    ];
    for (const [id, b] of boards) {
      paintIdeaBoard(b.canvas, this.ideas, this.ideaThumbs, this.ideaLive?.board === id ? this.ideaLive.sketch : null);
      b.texture.needsUpdate = true;
    }
  }

  /** The worker you're in a conversation with: it stays where it is and faces you. */
  talkingTo: string | null = null;

  /** The worker nearest you that you could talk to, wherever it is (its desk, in line, at the stand-up). */
  workerNear(x: number, z: number, radius: number): string | null {
    let best: string | null = null;
    let bestD = radius;
    for (const [id, view] of this.workers) {
      const d = Math.hypot(view.pos.x - x, view.pos.z - z);
      if (d < bestD) {
        best = id;
        bestD = d;
      }
    }
    return best;
  }

  /** Where a worker is standing or sitting now. */
  workerAt(deskId: string): { x: number; z: number } | null {
    const v = this.workers.get(deskId);
    return v ? { x: v.pos.x, z: v.pos.z } : null;
  }

  /** Where its face will be once it's facing you to talk (it gets up from its chair). */
  faceSpot(deskId: string): { x: number; y: number; z: number } | null {
    const v = this.workers.get(deskId);
    if (!v) return null;
    const back = v.seated ? STAND_BACK : 0;
    return { x: v.pos.x - Math.sin(v.dest.facing) * back, y: 0.6, z: v.pos.z - Math.cos(v.dest.facing) * back };
  }

  /** A worker says something: a speech bubble over its head for a while. */
  speak(deskId: string, text: string): void {
    const view = this.workers.get(deskId);
    if (!view) return;
    if (view.speech) {
      view.bot.root.remove(view.speech.sprite);
      disposeSprite(view.speech.sprite);
    }
    const short = text.length > 60 ? text.slice(0, 58) + "…" : text;
    const sprite = textSprite(`💬 ${short}`, { bg: "#ffffff", size: 32 });
    sprite.position.y = 2.6;
    view.bot.root.add(sprite);
    view.speech = { sprite, left: 4 + text.length * 0.05 };
  }

  private syncDesks(desks: Desk[]): void {
    for (const desk of desks) {
      const view = this.office.desks.get(desk.id);
      if (view) {
        view.vacancy.visible = !desk.worker;
        // Someone's always in: a colleague off the clock, until this desk has a worker of its own.
        if (!desk.worker && !view.colleague) view.seatAnchor.add((view.colleague = colleague(Number(desk.id.replace(/\D/g, "")) || 0)));
        if (view.colleague) view.colleague.visible = !desk.worker;
        setNameplate(view, desk.worker ? (desk.worker.identity?.name ?? AGENT_LABELS[desk.worker.agent]) : null);
      }
      const laptop = this.laptops.get(desk.id);
      if (laptop) laptop.setHeader(desk.worker?.status ?? null, desk.worker ? `${AGENT_LABELS[desk.worker.agent]} — ${desk.worker.activity}` : "");
    }
  }

  /** Where each worker should be: at its desk, in line, or at the podium. */
  private syncWorkers(desks: Desk[], line: Presentation[]): void {
    const spots = new Map<string, Pt & { facing: number; seated: boolean; key: string }>();
    let order = 1;
    for (const p of line) {
      if (p.deskId === this.presenting) {
        spots.set(p.deskId, { ...lineSpot(0), seated: false, key: "podium" });
      } else {
        const s = lineSpot(order);
        spots.set(p.deskId, { ...s, seated: false, key: `line-${order}` });
        order++;
      }
    }

    const seen = new Set<string>();
    // Who's free (idle, no task, not in line): in their cubicles — or, while you're in the
    // stand-up room, there in a ring, waiting for a task.
    const gather = roomAt(this.player.position.x, this.player.position.z).id === "standup";
    const hasTask = (id: string) => this.progress?.goals.some((g) => g.tasks.some((t) => t.deskId === id && t.status !== "done")) ?? false;
    const freeIds = desks.filter((d) => d.worker?.status === "idle" && !hasTask(d.id) && !spots.has(d.id)).map((d) => d.id);
    this.waitingAt.clear();
    // A team huddle on a plan: the planner and everyone weighing in gather round the stand-up circle.
    const huddleAt = new Map<string, { i: number; n: number }>();
    for (const g of this.progress?.goals ?? []) {
      if (!g.huddle) continue;
      const who = [g.huddle.plannerDesk, ...g.huddle.deskIds];
      who.forEach((d, i) => huddleAt.set(d, { i, n: who.length }));
    }
    for (const desk of desks) {
      const w = desk.worker;
      if (!w) continue;
      seen.add(desk.id);
      const def = DESK_BY_ID.get(desk.id);
      if (!def) continue;
      const seat = deskSeat(def, 0.93);
      const atDesk = { x: seat.x, z: seat.z, facing: def.rotY + Math.PI, seated: true, key: "desk" };
      // Nothing to do: at its desk (or over to the stand-up when you are), with a short break
      // round the lounge now and then, and back the moment there's work.
      const free = freeIds.includes(desk.id);
      const now = performance.now();
      if (!free) this.idleSince.delete(desk.id);
      else if (!this.idleSince.has(desk.id)) this.idleSince.set(desk.id, now);
      let dest = spots.get(desk.id) ?? atDesk;
      if (free && now - this.idleSince.get(desk.id)! > 6_000) {
        const n = Number(desk.id.replace(/\D/g, "")) || 0;
        const onBreak = (now + n * 37_000) % WAIT_CYCLE_MS > WAIT_CYCLE_MS - BREAK_MS;
        if (onBreak) {
          // Round the lounge, or a game of pool.
          const i = (n + Math.floor(now / 45_000)) % (BREAK_SPOTS.length + POOL.spots.length);
          dest = i < BREAK_SPOTS.length ? { ...BREAK_SPOTS[i], seated: false, key: `break-${i}` } : { ...POOL.spots[i - BREAK_SPOTS.length], seated: false, key: `pool-${i - BREAK_SPOTS.length}` };
        } else if (gather) {
          const at = freeIds.indexOf(desk.id);
          const s = waitSpot(at);
          dest = { ...s, seated: false, key: `wait-${at}` };
          this.waitingAt.set(desk.id, s);
        }
      }

      const hd = huddleAt.get(desk.id);
      if (hd && !spots.has(desk.id)) dest = { ...huddleSpot(hd.i, hd.n), seated: false, key: `huddle-${hd.i}` };

      // One of your characters looks like itself; rebuild the bot if that changed.
      const look = w.identity?.look ?? null;
      let view = this.workers.get(desk.id);
      if (view && view.bot.lookKey !== Bot.keyFor(w.agent, look)) {
        this.removeWorker(desk.id);
        view = undefined;
      }
      if (!view) {
        const bot = new Bot(w.agent, look, w.identity?.name ?? null);
        bot.root.scale.setScalar(0.82);
        this.scene.add(bot.root);
        view = {
          bot,
          path: [],
          dest: atDesk,
          destKey: "desk",
          pos: new THREE.Vector3(atDesk.x, 0, atDesk.z),
          facing: atDesk.facing,
          seated: true,
          up: 0,
          speech: null,
        };
        this.workers.set(desk.id, view);
      }
      if (dest.key !== view.destKey && desk.id !== this.talkingTo) {
        view.destKey = dest.key;
        view.dest = dest;
        view.path = route({ x: view.pos.x, z: view.pos.z }, dest);
        view.seated = false;
      }
      // The card over its head also shows the task's clock, model and plan.
      const task = this.progress?.goals.flatMap((g) => g.tasks).find((t) => t.deskId === desk.id && t.status !== "done");
      const terms = task ? briefLine(task) : "";
      const mentor = w.internOf ? this.desks.find((x) => x.id === w.internOf)?.worker : null;
      view.bot.name = w.identity?.name ?? (w.internOf ? `Intern of ${mentor?.identity?.name ?? w.internOf.replace("desk-", "desk ")}` : null);
      const activity = (w.lentTo ? `🤝 Working for ${w.lentTo} (${w.hiredBy}'s) · ` : "") + (hd && !spots.has(desk.id) ? "🤝 In the team huddle" : desk.id === this.talkingTo ? "💬 Talking with you" : this.waitingAt.has(desk.id) ? "🙋 At the stand-up, waiting for a task" : w.activity);
      view.bot.setCard(w.status, w.hiredBy, terms ? `${activity} · ${terms}` : activity, desk.id === this.presenting, w.doing ?? "");
    }
    for (const id of [...this.workers.keys()]) if (!seen.has(id)) this.removeWorker(id);
  }

  private removeWorker(id: string): void {
    const view = this.workers.get(id);
    if (!view) return;
    this.scene.remove(view.bot.root);
    view.bot.dispose();
    if (view.speech) disposeSprite(view.speech.sprite);
    this.workers.delete(id);
  }

  private syncPeers(peers: Peer[], selfId: string): void {
    const seen = new Set<string>();
    for (const peer of peers) {
      if (peer.id === selfId) continue;
      seen.add(peer.id);
      let view = this.peers.get(peer.id);
      if (!view) {
        const person = new Person(peer.name, peer.look);
        person.root.position.set(peer.x, 0, peer.z);
        this.scene.add(person.root);
        view = { person, target: new THREE.Vector3(peer.x, 0, peer.z), facing: peer.facing };
        this.peers.set(peer.id, view);
      }
      view.target.set(peer.x, 0, peer.z);
      view.facing = peer.facing;
      view.person.setName(peer.name);
      view.person.setLook(peer.look);
    }
    for (const [id, view] of this.peers) {
      if (seen.has(id)) continue;
      this.scene.remove(view.person.root);
      view.person.dispose();
      this.peers.delete(id);
    }
  }

  // --- queries ------------------------------------------------------------------

  /** A worker waiting at the stand-up for a task, near you (within radius), if any. */
  waitingWorkerNear(x: number, z: number, radius = 1.6): string | null {
    let best: string | null = null;
    let bestD = radius;
    for (const [id, s] of this.waitingAt) {
      const view = this.workers.get(id);
      // Only once it's there, not while it's still walking over.
      if (!view || Math.hypot(view.pos.x - s.x, view.pos.z - s.z) > 0.6) continue;
      const d = Math.hypot(view.pos.x - x, view.pos.z - z);
      if (d < bestD) {
        best = id;
        bestD = d;
      }
    }
    return best;
  }

  /** The desk whose chair you're nearest, if any. */
  nearestDesk(x: number, z: number): { id: string; dist: number } | null {
    let best: { id: string; dist: number } | null = null;
    for (const view of this.office.desks.values()) {
      const seat = deskSeat(view.def, 1.2);
      const dist = Math.min(Math.hypot(seat.x - x, seat.z - z), Math.hypot(view.def.x - x, view.def.z - z) + 0.3);
      if (!best || dist < best.dist) best = { id: view.def.id, dist };
    }
    return best;
  }

  /** Whether you're in your office (where you hold reviews). */
  inMyOffice(x: number, z: number): boolean {
    return inMyOffice({ x, z });
  }

  /** Whether the camera at (x, y, z) would be in (or too close to) a wall, the wall over a door, the roof or the elevator shaft. */
  cameraBlocked(x: number, y: number, z: number): boolean {
    const m = 0.28;
    for (const c of this.occluders) {
      if (x > c.minX - m && x < c.maxX + m && z > c.minZ - m && z < c.maxZ + m && y > c.minY - m && y < c.maxY + m) return true;
    }
    return false;
  }

  /** Sit down in a chair, or get up. */
  setSeated(on: boolean): void {
    this.me.seated = on;
  }

  /** Hop on or off the skateboard. */
  setBoard(on: boolean): void {
    this.board.visible = on;
    this.me.riding = on;
  }
  private board = skateboard();

  /** Your own avatar fades out when the camera is pulled in tight behind it. */
  setSelfHidden(hidden: boolean): void {
    if (this.selfHidden === hidden) return;
    this.selfHidden = hidden;
    if (!this.firstPerson && !this.xr) this.me.root.visible = !hidden && !this.inCar;
  }
  private selfHidden = false;

  /** You're in a car: your avatar is inside it (out of sight). */
  setInCar(on: boolean): void {
    this.inCar = on;
    this.me.root.visible = !on && !this.selfHidden && !this.xr && !this.firstPerson;
  }
  private inCar = false;

  /** How high the camera may go at (x, z): under the ceiling indoors. */
  ceilingAt(x: number, z: number): number {
    if (floorOf(x) > 1) return UP_HEIGHT - 0.4;
    return isIndoors(x, z) ? WALL_HEIGHT - 0.4 : 16;
  }

  /** Where the workers are, for the minimap. */
  workerSpots(): { x: number; z: number; status: string }[] {
    return [...this.workers.entries()].map(([id, v]) => ({
      x: v.pos.x,
      z: v.pos.z,
      status: this.desks.find((d) => d.id === id)?.worker?.status ?? "idle",
    }));
  }

  /** Daylight outside right now: 0 night … 1 day (the ambience's birds keep its hours). */
  get dayLevel(): number {
    return this.daylight;
  }

  /** Where the other people are, for the minimap. */
  peerSpots(): { x: number; z: number }[] {
    return [...this.peers.values()].map((v) => ({ x: v.person.root.position.x, z: v.person.root.position.z }));
  }

  nearReviewDesk(x: number, z: number): boolean {
    return Math.hypot(x - REVIEW_SPOT.x, z - REVIEW_SPOT.z) < 2.2;
  }

  /** Drive a car one frame; how hard it hit something (0 if it didn't). */
  driveCar(car: Car, input: DriveInput, dt: number): number {
    return drive(car, input, dt, this.colliders.filter((c) => c !== car.collider));
  }

  resolveCollision(x: number, z: number): [number, number] {
    const r = PLAYER_RADIUS;
    const b = this.boundsAt(x);
    let nx = THREE.MathUtils.clamp(x, b.minX, b.maxX);
    let nz = THREE.MathUtils.clamp(z, b.minZ, b.maxZ);
    for (let pass = 0; pass < 2; pass++) {
      for (const c of this.colliders) {
        const minX = c.minX - r;
        const maxX = c.maxX + r;
        const minZ = c.minZ - r;
        const maxZ = c.maxZ + r;
        if (nx <= minX || nx >= maxX || nz <= minZ || nz >= maxZ) continue;
        const pushes = [nx - minX, maxX - nx, nz - minZ, maxZ - nz];
        const i = pushes.indexOf(Math.min(...pushes));
        if (i === 0) nx = minX;
        else if (i === 1) nx = maxX;
        else if (i === 2) nz = minZ;
        else nz = maxZ;
      }
    }
    return [nx, nz];
  }

  // --- loop -------------------------------------------------------------------------

  /** Things that happened in the minigames this frame. */
  readonly events: { hoop: "score" | "miss" | null; goal: "west" | "east" | null } = { hoop: null, goal: null };

  update(dt: number, playerVelocity: { x: number; z: number } = { x: 0, z: 0 }): void {
    const now = performance.now();
    const pp = this.player.position;
    // The sun's shadows follow you round the campus.
    // They move by whole shadow pixels, so edges hold still instead of crawling or jumping.
    const box = this.sun.shadow.camera;
    const at = this.sun.target.position.set(pp.x, 0, pp.z);
    for (const [axis, span, px] of [[SUN_RIGHT, box.right - box.left, this.sun.shadow.mapSize.x], [SUN_UP, box.top - box.bottom, this.sun.shadow.mapSize.y]] as const) {
      const texel = span / px;
      const d = at.dot(axis);
      at.addScaledVector(axis, Math.round(d / texel) * texel - d);
    }
    this.sun.position.copy(at).add(SUN_FROM);
    this.rooms.update(dt, now, { x: pp.x, z: pp.z });
    this.cullAreas();
    this.gameRoom.update(dt, now);
    // Workers on a break at the pool table take their shots.
    let atPool = 0;
    for (const v of this.workers.values()) if (v.destKey.startsWith("pool-") && !v.path.length) atPool++;
    this.pool.setPlayers(atPool);
    this.props.update(dt, now, this.props.group.visible);
    // Breaks start (and move on) with time, not just when the office changes.
    if (now - this.lastBreakLook > 3000 && this.desks.length) {
      this.lastBreakLook = now;
      this.syncWorkers(this.desks, this.line);
    }
    this.upstairs.update(dt);
    if (this.west.group.visible) this.west.update(dt, now);
    this.sky.update(now, this.camera.getWorldPosition(this.camAt));
    this.park.update(dt, now);
    this.events.hoop = this.hoops.update(dt);
    this.updateSky();
    this.updateLight(dt);
    if (this.promptAt) {
      this.prompt.position.copy(this.promptAt);
      this.prompt.position.y += Math.sin(now * 0.005) * 0.06;
    }
    this.events.goal = this.ball.update(dt, { x: pp.x, z: pp.z, vx: playerVelocity.x, vz: playerVelocity.z }, this.colliders);
    // You: walk animation from how far you moved this frame.
    const moved = this.player.position.distanceTo(this.lastMe) / Math.max(dt, 1e-3);
    this.lastMe.copy(this.player.position);
    this.me.update(dt, moved);
    if (this.board.visible) {
      this.board.position.set(this.player.position.x, this.player.position.y, this.player.position.z);
      this.board.rotation.y = this.player.rotation.y;
      // The wheels roll with how fast you're going.
      for (const w of this.board.userData.wheels as THREE.Mesh[]) w.rotation.x += moved * dt * 9;
    }

    for (const view of this.peers.values()) {
      const root = view.person.root;
      const d = root.position.distanceTo(view.target);
      const k = Math.min(1, dt * 10);
      root.position.lerp(view.target, k);
      root.rotation.y += normalizeAngle(view.facing - root.rotation.y) * k;
      view.person.update(dt, d / Math.max(dt, 1e-3) > 0.3 ? 3 : 0);
    }

    for (const [deskId, view] of this.workers) {
      // It stops to talk with you, wherever it was off to.
      const walking = view.path.length > 0 && deskId !== this.talkingTo;
      if (walking) {
        const next = view.path[0] as WalkPt;
        if (next.lift) {
          // Into the elevator here, out of it on the other floor.
          view.pos.set(next.x, 0, next.z);
          view.path.shift();
          continue;
        }
        const dx = next.x - view.pos.x;
        const dz = next.z - view.pos.z;
        const dist = Math.hypot(dx, dz);
        const step = WORKER_SPEED * dt;
        if (dist <= step) {
          view.pos.set(next.x, 0, next.z);
          view.path.shift();
        } else {
          view.pos.x += (dx / dist) * step;
          view.pos.z += (dz / dist) * step;
        }
        if (dist > 0.01) view.facing = turnToward(view.facing, Math.atan2(dx, dz), dt * 10);
        if (!view.path.length) view.seated = view.dest.seated;
      } else {
        // Talking with you, it turns to you (its chair swivels); else it's back to what it was at.
        const p = this.player.position;
        view.facing = turnToward(view.facing, deskId === this.talkingTo ? Math.atan2(p.x - view.pos.x, p.z - view.pos.z) : view.dest.facing, dt * 6);
      }
      const root = view.bot.root;
      root.position.copy(view.pos);
      root.position.y = view.seated ? SEAT_Y : 0;
      // At its desk it gets up and steps out from behind its chair to talk (the chair's back would hide it).
      const up = view.seated && deskId === this.talkingTo ? 1 : 0;
      view.up = view.seated ? view.up + (up - view.up) * (1 - Math.exp(-dt * 7)) : 0;
      if (view.up > 0.002) {
        root.position.x -= Math.sin(view.dest.facing) * STAND_BACK * view.up;
        root.position.z -= Math.cos(view.dest.facing) * STAND_BACK * view.up;
        root.position.y = SEAT_Y * (1 - view.up);
      }
      root.rotation.y = view.facing;
      const desk = this.desks.find((d) => d.id === deskId);
      view.bot.update(dt, { seated: view.seated && view.up < 0.5, walking, status: desk?.worker?.status ?? "idle" });
      if (view.speech) {
        view.speech.left -= dt;
        if (view.speech.left <= 0) {
          root.remove(view.speech.sprite);
          disposeSprite(view.speech.sprite);
          view.speech = null;
        }
      }
    }

    // Vacant desks' "+" markers bob; laptops near you repaint more often.
    const bob = Math.sin(now * 0.004) * 0.06;
    const p = this.player.position;
    for (const [id, view] of this.office.desks) {
      if (view.vacancy.visible) {
        // The + floats over its head.
        view.vacancy.position.set(0, 1.68 + bob, 0.93);
        view.vacancy.scale.setScalar(THREE.MathUtils.clamp(Math.hypot(view.def.x - p.x, view.def.z - p.z) - 1.9, 0.001, 0.75));
        view.vacancy.rotation.y += dt * 1.5;
        if (view.colleague) {
          // Breathing, and rocking a little in its chair: each in its own time.
          const t = now * 0.001 + view.def.x * 1.7 + view.def.z;
          view.colleague.position.y = Math.sin(t * 1.9) * 0.012;
          // Come close and it swivels round to see who it is.
          const seat = deskSeat(view.def, 0.93);
          const dx = p.x - seat.x;
          const dz = p.z - seat.z;
          const look = Math.hypot(dx, dz) < 3.4 ? Math.atan2(dx, dz) - view.def.rotY - Math.PI : Math.sin(t * 0.45) * 0.16;
          view.colleague.rotation.y = turnToward(view.colleague.rotation.y, look, dt * 5);
        }
      }
      const near = Math.hypot(view.def.x - p.x, view.def.z - p.z) < 9;
      this.laptops.get(id)?.update(now, near);
    }

    // The monitor wall cycles its cameras, and its clock ticks.
    if (this.cctv.cycle && now >= this.cctvNext) {
      this.cctvNext = now + CCTV_CYCLE_MS;
      this.cctv.cam = stepCamera(this.desks, this.cctv.cam, 1);
    }
    this.markBoards("monitorWall");

    // The gong swings and settles.
    if (this.gongT > 0) {
      this.gongT = Math.max(0, this.gongT - dt);
      const t = 2.5 - this.gongT;
      this.office.gong.rotation.x = Math.sin(t * 9) * 0.35 * Math.exp(-t * 1.4);
    }
    // Task clocks on the workers' cards tick over every few seconds.
    if (now - this.lastCardTick > 5000) {
      this.lastCardTick = now;
      this.syncWorkers(this.desks, this.line);
    }
    // The TV counts down a focus session once a second.
    const session = this.progress?.session;
    if (session) {
      const sec = Math.floor(Date.now() / 1000);
      if (sec !== this.lastTvSecond) {
        this.lastTvSecond = sec;
        // The clock is only on these two.
        this.markBoards("tv", "standup");
      }
    }
    if (this.boardsDirty) {
      this.boardsDirty = false;
      this.markBoards();
      const line = this.pipeline();
      this.west.setPipeline(line?.progress ?? 0, LANES.map((l) => line?.lanes[l.id].length ?? 0));
    }
    this.paintABoard(now);
  }

  // --- the live boards ---------------------------------------------------------------
  //
  // Repainting a board means redrawing a big canvas and uploading it to the
  // GPU — a few milliseconds each. Doing all of them whenever anything in the
  // office changed (several times a second with busy workers, and every second
  // in a focus session) made the game hitch. Now a board is repainted only
  // when what it shows has changed, only while you can see it, and at most one
  // a frame.

  private boardList: { name: string; tex: THREE.Texture; visible: () => boolean; key: () => string; paint: () => void; every?: number; dirty: boolean; lastKey: string; lastAt: number }[] | null = null;

  private boards() {
    if (this.boardList) return this.boardList;
    const b = this.office.boards;
    const gm = this.gameRoom.monitors;
    const here = () => roomAt(this.player.position.x, this.player.position.z).id;
    const onFloor = () => this.office.group.visible;
    const inGameRoom = () => this.gameRoom.group.visible && here() === "game";
    const session = () => this.progress?.session ?? null;
    const current = () => this.line.find((l) => l.deskId === this.presenting) ?? null;
    const desksKey = () => JSON.stringify(this.desks);
    const goalsKey = () => JSON.stringify(this.progress?.goals ?? null) + JSON.stringify(session());
    const list: { name: string; tex: THREE.Texture; visible: () => boolean; key: () => string; paint: () => void; every?: number }[] = [
      {
        // Every terminal on one big screen: only while you're in your office, about once a second.
        name: "monitorWall",
        tex: this.office.monitorWall.texture,
        visible: () => onFloor() && here() === "office",
        // The clock on it ticks, so it changes every second while you're there.
        key: () => `${desksKey()}|${goalsKey()}|${this.desks.map((d) => this.terminalVersion(d.id)).join(",")}|${JSON.stringify(this.cctv)}|${Math.floor(Date.now() / 1000)}`,
        paint: () => paintMonitorWall(this.office.monitorWall.canvas, this.desks, this.progress, (id, g, x, y, w, h) => this.paintTerminal(id, g, x, y, w, h), this.cctv),
        every: 1000,
      },
      { name: "workers", tex: b.workers.texture, visible: onFloor, key: desksKey, paint: () => paintWorkersBoard(b.workers.canvas, this.desks) },
      { name: "line", tex: b.line.texture, visible: onFloor, key: () => JSON.stringify(this.line), paint: () => paintLineBoard(b.line.canvas, this.line) },
      { name: "goals", tex: b.goals.texture, visible: onFloor, key: goalsKey, paint: () => this.progress && paintGoalsBoard(b.goals.canvas, this.progress) },
      {
        name: "tv",
        tex: this.office.tv.texture,
        visible: onFloor,
        key: () => `${JSON.stringify(this.line)}|${this.presenting}|${JSON.stringify(session())}|${session() ? Math.floor(Date.now() / 1000) : 0}`,
        paint: () => {
          const s = session();
          const goalTitle = s?.goalId ? (this.progress!.goals.find((g) => g.id === s.goalId)?.title ?? null) : null;
          paintTv(this.office.tv.canvas, this.line, current(), s, goalTitle);
        },
      },
      {
        name: "pipeline",
        tex: this.west.wall.texture,
        visible: () => this.west.group.visible && ["mission", "atrium", "floor"].includes(here()),
        // The minutes on its cards tick over.
        key: () => `${goalsKey()}|${desksKey()}|${JSON.stringify(this.line)}|${Math.floor(Date.now() / 60_000)}`,
        paint: () => paintPipelineBoard(this.west.wall.canvas, this.pipeline(), this.desks),
        every: 1000,
      },
      { name: "slide", tex: this.office.screen.texture, visible: onFloor, key: () => `${JSON.stringify(current())}|${this.slide}|${this.line.length}`, paint: () => paintSlide(this.office.screen.canvas, current(), this.slide, this.line.length) },
      { name: "gameWorkers", tex: gm.workers.texture, visible: inGameRoom, key: desksKey, paint: () => paintWorkersBoard(gm.workers.canvas, this.desks) },
      { name: "gameGoals", tex: gm.goals.texture, visible: inGameRoom, key: goalsKey, paint: () => this.progress && paintGoalsBoard(gm.goals.canvas, this.progress) },
      {
        name: "standup",
        tex: this.rooms.standupScreen.texture,
        visible: () => this.rooms.areas.standup.visible && (here() === "standup" || here() === "hall"),
        key: () => `${goalsKey()}|${desksKey()}|${session() ? Math.floor(Date.now() / 1000) : new Date().toDateString()}`,
        paint: () => paintStandupBoard(this.rooms.standupScreen.canvas, this.progress, this.desks),
      },
    ];
    this.boardList = list.map((x) => ({ ...x, dirty: true, lastKey: "", lastAt: 0 }));
    return this.boardList;
  }

  /** These boards (or all of them) may show something new. */
  private markBoards(...names: string[]): void {
    for (const b of this.boards()) if (!names.length || names.includes(b.name)) b.dirty = true;
  }

  /** Repaint one board that changed and that you can see (the rest wait their turn). */
  private paintABoard(now: number): void {
    for (const b of this.boards()) {
      if (!b.dirty || now - b.lastAt < (b.every ?? 250) || !b.visible()) continue;
      b.dirty = false;
      const key = b.key();
      if (key === b.lastKey) continue;
      b.lastKey = key;
      b.lastAt = now;
      b.paint();
      b.tex.needsUpdate = true;
      return;
    }
    // Nothing you can see needed it: now and then, repaint one you can't, so none goes stale.
    // The first look at the monitor wall had a whole session of terminal output to catch up
    // on — a 25–45 ms frame; a little every few seconds, nobody notices.
    if (now - this.awayPaintAt < AWAY_PAINT_MS) return;
    for (const b of this.boards()) {
      if (!b.dirty || now - b.lastAt < AWAY_PAINT_MS || b.visible()) continue;
      b.dirty = false;
      const key = b.key();
      if (key === b.lastKey) continue;
      b.lastKey = key;
      b.lastAt = now;
      b.paint();
      b.tex.needsUpdate = true;
      this.awayPaintAt = now;
      return;
    }
  }
  private awayPaintAt = 0;
  /** Resolved by the first sync() (the office from the server). */
  private synced: () => void = () => {};
  private firstSync = new Promise<void>((r) => (this.synced = r));

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(): void {
    fitLabels(this.camera.getWorldPosition(this.camAt));
    // In VR: one plain pass per eye, and the
    // quality stays where it is — the headset sets its own frame rate.
    if (this.renderer.xr.isPresenting) {
      this.portals.update(this.camAt, false);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.updateOcclusion();
    if (this.portalsReady) {
      const eye = this.camera.getWorldPosition(this.camAt);
      const room = roomAt(eye.x, eye.z).id;
      this.portals.update(eye, room === "floor" || room === "office");
    }
    const relight = this.dimHiddenLights();
    // Shadows: every frame on High; every other frame otherwise (they mostly
    // follow you and the workers — at 30 a second nobody can tell, and it
    // halves the shadow pass).
    this.shadowTick = (this.shadowTick + 1) % 2;
    this.renderer.shadowMap.needsUpdate = this.quality === "high" || this.shadowTick === 0;
    this.renderer.render(this.scene, this.camera);
    relight();
    this.trackFrame();
  }
  private shadowTick = 0;
  /** What shows through the doors (see portals.ts); off until everything's been drawn once, in precompile. */
  readonly portals = new Portals();
  private portalsReady = false;

  /** How the furniture merge went (for the perf scripts). */
  get merged(): typeof mergeStats {
    return mergeStats;
  }

  /** Lights moved out of their rooms (see the constructor), and the room each belongs to. */
  private areaLights: { light: THREE.Light; home: THREE.Object3D }[] = [];

  /** Dim the lights whose room is hidden, for this frame's render; returns how to put them back. */
  private dimHiddenLights(): () => void {
    const saved: [THREE.Light, number][] = [];
    for (const { light, home } of this.areaLights) {
      let shown = true;
      for (let o: THREE.Object3D | null = home; o; o = o.parent) if (!o.visible && !o.userData.behindWall) shown = false;
      if (!shown && light.intensity !== 0) {
        saved.push([light, light.intensity]);
        light.intensity = 0;
      }
    }
    return () => {
      for (const [l, i] of saved) l.intensity = i;
    };
  }

  /**
   * Compile every shader up front (behind the loading screen): otherwise the
   * first time a room or prop comes into view, the GPU stops to compile it and
   * the game hitches. Hidden areas are shown for the one off-screen frame.
   */
  async precompile(): Promise<void> {
    // The model files first (they're small and local), so they're warmed up too, and the
    // office from the server (its workers are drawn, and its boards painted, below: the first
    // paint of the monitor wall's terminals took 30–50 ms) — but never wait long.
    await Promise.race([Promise.all([modelsPlaced(), studioPlaced(), this.firstSync]), new Promise((r) => setTimeout(r, 4000))]);
    // Every board painted once now, seen or not, so the first look at one is just a look.
    for (const b of this.boards()) {
      b.paint();
      b.tex.needsUpdate = true;
      b.lastKey = b.key();
      b.dirty = false;
    }
    // Everything is drawn once, wherever it is: three.js uploads an object's
    // geometry and textures the first time it's drawn, and doing that the
    // first time you looked at the lobby or stepped outside froze the game for
    // up to a quarter of a second. Behind the loading screen, nobody notices.
    // (Merged furniture's originals stay hidden: their merged pieces draw them.)
    const showAll = (): (() => void) => {
      const hidden: THREE.Object3D[] = [];
      const culled: THREE.Object3D[] = [];
      this.scene.traverse((o) => {
        if (!o.visible && !isMergedPart(o)) {
          hidden.push(o);
          o.visible = true;
        }
        if (o.frustumCulled) {
          culled.push(o);
          o.frustumCulled = false;
        }
      });
      return () => {
        for (const o of hidden) o.visible = false;
        for (const o of culled) o.frustumCulled = true;
      };
    };
    // Workers come later: one of each stands in, so the first you see doesn't stop the game (it did, for a third of a second).
    const stand = new THREE.Group();
    for (const face of ["smile", "cool"] as const) stand.add(new Bot("claude", { color: "#c96f4a", face, hat: "headset", accessory: "badge" }).root);
    this.scene.add(stand);
    let restore = showAll();
    try {
      await this.renderer.compileAsync(this.scene, this.camera);
      // The frames drawn while that compiled hid the areas you can't see again: show it all
      // once more for the draw that compiles the shadow materials (three makes
      // those the first time it draws each thing — so far, only what's seen from the door).
      restore();
      restore = showAll();
      this.renderer.shadowMap.needsUpdate = true;
      this.renderer.render(this.scene, this.camera);
    } catch {
      /* compiling ahead is only an optimization */
    } finally {
      restore();
      this.portals.collect([this.office.group, this.rooms.group, this.west.group, this.gameRoom.group]);
      this.portalsReady = true;
      // Kept, unseen: with nothing using them, the shaders would be let go again.
      stand.visible = false;
    }
  }

  /** A model that arrived after the warm-up: its textures go up to the GPU now, not the first time you see it. */
  private warm(model: THREE.Object3D): void {
    model.traverse((o) => {
      const mats = (o as THREE.Mesh).material;
      for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
        for (const v of Object.values(m)) if (v instanceof THREE.Texture) this.renderer.initTexture(v);
      }
    });
  }

  /** Run `frame` every frame — in the window or, in VR, at the headset's rate. */
  loop(frame: (now: number) => void): void {
    this.renderer.setAnimationLoop(frame);
  }

  /**
   * Entering or leaving VR: your avatar and hand hide (you're behind your own
   * eyes, with controllers for hands), and shadows go to keep the headset's
   * frame rate up.
   */
  setXR(on: boolean): void {
    this.xr = on;
    this.renderer.shadowMap.enabled = !on && this.quality !== "fast";
    this.setFirstPerson(this.firstPerson);
  }

  // --- graphics quality ------------------------------------------------------------

  private quality: Quality = "balanced";
  private pace = new Pace();
  private lastFrameAt = 0;
  /** Called when the game drops its own quality because frames were slow. */
  onAutoQuality: ((q: Quality) => void) | null = null;
  /** Whether quality may drop by itself when frames are slow. */
  autoQuality = true;

  /**
   * High: sharp shadows, drawn finer than the screen so edges are smooth. Balanced:
   * lighter shadows. Fast: no shadows, standard resolution — for
   * machines where the office feels sluggish.
   */
  setQuality(q: Quality): void {
    this.quality = q;
    this.pace.reset();
    this.renderer.setPixelRatio(this.fineness());
    const shadows = q !== "fast";
    const flipped = this.renderer.shadowMap.enabled !== shadows;
    this.renderer.shadowMap.enabled = shadows;
    const size = q === "high" ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null as never;
    }
    // Shadows follow you, so a tighter box keeps them crisp at the lower size.
    const r = q === "high" ? 24 : 18;
    Object.assign(this.sun.shadow.camera, { left: -r, right: r, top: r * 0.85, bottom: -r * 0.85 });
    this.sun.shadow.camera.updateProjectionMatrix();
    // Shadows on or off is another shader for everything; anything else isn't (and
    // building them all again stopped the game for a second or two).
    if (flipped) this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.material) for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.needsUpdate = true;
    });
    this.resize();
  }

  /** The graphics card restarted and gave the picture back: shadows are drawn anew (three.js sends the rest up again by itself). */
  graphicsBack(): void {
    this.renderer.shadowMap.needsUpdate = true;
    this.lastFrameAt = performance.now();
    this.pace.reset();
    this.renderer.setPixelRatio(this.fineness());
  }

  /** Pixels drawn for each of the screen's, at this quality and pace. */
  private fineness(): number {
    const q = this.quality;
    return (q === "high" ? THREE.MathUtils.clamp(devicePixelRatio, 1.5, 2) : q === "balanced" ? Math.min(devicePixelRatio, 1.25) : 1) * this.pace.scale;
  }

  /** Whether this computer's graphics card is a strong one (High suits it). */
  get strongGpu(): boolean {
    const gl = this.renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return !!info && /RTX|GTX|Radeon(\(TM\))? (RX|Pro)|Arc\b.*[AB]\d{3}|Apple M\d/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)));
  }

  /** Keep it smooth: a coarser picture first, a lower quality only if that wasn't enough (see pace.ts). */
  private trackFrame(): void {
    const now = performance.now();
    const ms = now - this.lastFrameAt;
    this.lastFrameAt = now;
    if (!this.autoQuality) return;
    const change = this.pace.frame(ms);
    if (change === "scale") this.renderer.setPixelRatio(this.fineness());
    else if (change === "drop" && this.quality !== "fast") {
      const next: Quality = this.quality === "high" ? "balanced" : "fast";
      this.setQuality(next);
      this.onAutoQuality?.(next);
    }
  }

  // --- keeping the view clear ------------------------------------------------------

  /**
   * Don't draw what can't be seen from here: outside, the building's insides
   * (its walls and roof stay); inside, the grounds — unless you or the camera
   * are where they show through (the lobby's front doors, the hallway).
   */
  private cullAreas(): void {
    const p = this.player.position;
    // In VR the camera hangs off a rig: its world position is what counts.
    const c = this.camera.getWorldPosition(this.camAt);
    const rp = roomAt(p.x, p.z).id;
    const rc = roomAt(c.x, c.z).id;
    const outside = rp === "outside" && rc === "outside";
    const inWing = [rp, rc].some((r) => r === "mission" || r === "atrium");
    // From the work floor, the wing's doors and windows — and the lawn through its glass — show only when you look west.
    const e = this.camera.matrixWorld.elements;
    const west = (rp === "floor" || rc === "floor") && -e[8] < 0.62;
    const seeGrounds = west || [rp, rc].some((r) => r === "outside" || r === "lobby" || r === "hall" || r === "mission" || r === "atrium");
    // Right outside the atrium, you can see through it onto the work floor (from further off, a stand-in does: see `shut`).
    const byGlass = outside && p.x < WEST.maxX && p.x > WEST.minX - 7 && p.z > WEST_SPLIT_Z && p.z < WEST.maxZ + 7;
    const a = this.rooms.areas;
    // Upstairs, floor 2 is all there is (the city's painted outside its windows).
    // Upstairs, only that floor is there (the city's painted outside its windows).
    const floor = floorOf(p.x);
    const up = floor !== 1;
    this.upstairs.group.visible = floor === 2;
    this.teamFloor.group.visible = floor === 3;
    this.moreTeamFloors.forEach((f, i) => (f.group.visible = floor === i + 4));
    this.rooms.group.visible = !up;
    // (The track and the pond are round the back: out of sight from the desks.)
    const roam = seeGrounds && !(west && rp === "floor" && rc === "floor");
    this.park.group.visible = !up && roam;
    this.extras.grounds.visible = !up && roam;
    this.extras.upstairs.visible = floor === 2;
    this.west.group.visible = !up && (outside || inWing || west);
    this.office.group.visible = (!outside || byGlass) && !up;
    this.gameRoom.group.visible = !outside && !up;
    this.west.shut.visible = !this.office.group.visible;
    this.props.group.visible = (!outside || byGlass) && !up;
    a.kitchen.visible = !outside;
    a.standup.visible = !outside;
    // Across the hallway, what no doorway gives onto from here isn't drawn.
    // (Its lights stay: see dimHiddenLights.)
    const inWingRoom = (r: string): r is HallRoom => r in HALL_ROOMS;
    const eyes = [p, c];
    for (const [room, group] of [["kitchen", a.kitchen], ["standup", a.standup], ["game", this.gameRoom.group]] as const) {
      const near = !up && [rp, rc].every((r) => r === "floor" || r === "office" || r === "mission" || r === "atrium");
      const hidden = near && !eyes.some((e) => seesAcrossHall(e, room));
      group.userData.behindWall = hidden && group.visible;
      if (hidden) group.visible = false;
    }
    const g = this.office.group;
    const hidden = !up && inWingRoom(rp) && inWingRoom(rc) && !([[rp, p], [rc, c]] as const).some(([r, e]) => seesAcrossHall(e, r as HallRoom));
    g.userData.behindWall = hidden && g.visible;
    if (hidden) g.visible = false;
    a.grounds.visible = seeGrounds;
    // Workers you can see: the ones on your floor.
    for (const w of this.workers.values()) w.bot.root.visible = floorOf(w.pos.x) === floor && (floor !== 1 || !outside || byGlass);
  }

  /** Small static things (lamps, signs, plants, furniture) that may be hidden when in the way. */
  private occludable: { mesh: THREE.Object3D; box: THREE.Box3 }[] = [];
  private hiddenNow = new Set<THREE.Object3D>();
  private ray = new THREE.Ray();
  private hit = new THREE.Vector3();

  private collectOccludable(groups: THREE.Object3D[]): void {
    const size = new THREE.Vector3();
    for (const g of groups) {
      g.updateMatrixWorld(true);
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if ((!m.isMesh && !(o as THREE.Sprite).isSprite) || o.userData.keep) return;
        const box = new THREE.Box3().setFromObject(m);
        box.getSize(size);
        // Walls, floors, ceilings and the roof are wide: they're never hidden
        // (the camera keeps out of them instead). Height doesn't count, so a
        // lamp's long cord or a lamp post can still step aside.
        if (Math.max(size.x, size.z) > 3.6) return;
        this.occludable.push({ mesh: m, box });
      });
    }
  }

  /**
   * Hide anything small sitting between the camera and you, or right up
   * against the lens — a hanging lamp, a sign over a door, a plant — so the
   * view never clips through a prop or loses you behind one.
   */
  private updateOcclusion(): void {
    // In first person you're looking out of your own eyes: nothing stands
    // between you and you, and leaning over a desk shouldn't make it vanish.
    if (this.firstPerson) {
      if (this.hiddenNow.size) {
        for (const m of this.hiddenNow) m.visible = true;
        this.hiddenNow.clear();
      }
      return;
    }
    const cam = this.camera.position;
    const head = this.tmp.copy(this.player.position).setY(this.player.position.y + 1.2);
    const toHead = head.clone().sub(cam);
    const len = toHead.length();
    this.ray.set(cam, toHead.normalize());
    const now = new Set<THREE.Object3D>();
    // A merged piece of furniture is hidden as one (what draws the mesh: see mergeStatic).
    for (const o of this.occludable) {
      if (o.box.distanceToPoint(cam) < 1.1) now.add(drawnBy(o.mesh));
      else if (len > 0.3 && this.ray.intersectBox(o.box, this.hit) && this.hit.distanceTo(cam) < len - 0.35) now.add(drawnBy(o.mesh));
    }
    for (const m of this.hiddenNow) if (!now.has(m)) m.visible = true;
    for (const m of now) m.visible = false;
    this.hiddenNow = now;
  }

  /** Where a worker's head is on screen, for the HUD (null if behind you). */
  workerScreenPos(deskId: string): { x: number; y: number } | null {
    const view = this.workers.get(deskId);
    if (!view) return null;
    this.tmp.copy(view.pos).setY(1.6).project(this.camera);
    if (this.tmp.z > 1) return null;
    return { x: ((this.tmp.x + 1) / 2) * window.innerWidth, y: ((1 - this.tmp.y) / 2) * window.innerHeight };
  }
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function turnToward(from: number, to: number, k: number): number {
  return from + normalizeAngle(to - from) * Math.min(1, k);
}

/** A keyboard key floating in the world, e.g. the E over something you can use. */
function keySprite(key: string): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#b9b1a2";
  g.beginPath();
  g.roundRect(14, 18, 100, 100, 16);
  g.fill();
  g.fillStyle = "#fbf8f1";
  g.beginPath();
  g.roundRect(14, 8, 100, 98, 16);
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = "rgba(38,36,31,.35)";
  g.stroke();
  g.fillStyle = "#26241f";
  g.font = `800 64px ${DISPLAY}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(key, 64, 62);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set(0.34, 0.34, 1);
  sprite.renderOrder = 20;
  return label(sprite);
}

export type Quality = "high" | "balanced" | "fast";

/** A skateboard: a deck with kicked-up ends, trucks and four wheels. */
function skateboard(): THREE.Group {
  const g = new THREE.Group();
  const deckMat = new THREE.MeshToonMaterial({ color: "#ff8a5b" });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.62), deckMat);
  deck.position.y = 0.11;
  g.add(deck);
  for (const sz of [-1, 1]) {
    const kick = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.12), deckMat);
    kick.position.set(0, 0.135, sz * 0.36);
    kick.rotation.x = sz * -0.45;
    g.add(kick);
  }
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.005, 0.58), new THREE.MeshToonMaterial({ color: "#2b2d42" }));
  grip.position.y = 0.128;
  g.add(grip);
  const wheels: THREE.Mesh[] = [];
  const wheelMat = new THREE.MeshToonMaterial({ color: "#ffd166" });
  for (const z of [-0.2, 0.2]) {
    const truck = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.04), new THREE.MeshToonMaterial({ color: "#c9ced8" }));
    truck.position.set(0, 0.075, z);
    g.add(truck);
    for (const x of [-0.12, 0.12]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 12), wheelMat);
      w.rotation.z = Math.PI / 2;
      w.position.set(x, 0.04, z);
      g.add(w);
      wheels.push(w);
    }
  }
  g.userData.wheels = wheels;
  return g;
}

/** Free workers are at their desks most of the time, and take a break for part of each cycle. */
const WAIT_CYCLE_MS = 6 * 60_000;
const BREAK_MS = 90_000;


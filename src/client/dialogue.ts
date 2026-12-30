import { isGoodbye } from "../shared/voice.js";

/**
 * A conversation out loud with one worker: you talk, it's sent to that
 * worker, its answer is spoken in its own voice, and then it's your turn
 * again — until you say goodbye, walk away or press Esc. This is the turn
 * taking; the microphone, the voices and the card on screen are handed in
 * (main.ts), so the order of things can be tested without any of them.
 *
 * The microphone is open only while it's your turn: never while the worker
 * talks (it would hear itself), nor while it's thinking.
 */

export type TalkPhase =
  /** Your turn: the microphone's open. */
  | "listening"
  /** Turning what you said into words. */
  | "hearing"
  /** Said: the worker's working out its answer. */
  | "waiting"
  | "speaking"
  /** Nobody said anything for a while: the microphone's off until you ask. */
  | "paused"
  /** No way to listen here: type instead. */
  | "typing"
  | "ended";

export interface TalkLine {
  from: "you" | "agent";
  text: string;
}

/** The microphone, for one turn. */
export interface Ear {
  /** That's it: what was said, now. */
  finish(): void;
  /** Never mind. */
  cancel(): void;
}
export interface EarHandlers {
  /** The microphone's open: how loud it is, and whether you've started talking. */
  onLevel(level: number, talking: boolean): void;
  /** You stopped talking; the words are on their way. `note`: what's taking a while (a download). */
  onHearing(note?: string): void;
  onText(text: string): void;
  /** `gone`: there's no way to listen here. */
  onFail(why: string, gone: boolean): void;
}

export interface DialogueDeps {
  /** Open the microphone for a turn (null: there isn't one). */
  listen(h: EarHandlers): Ear | null;
  speak(text: string, done: () => void): void;
  hush(): void;
  send(text: string): void;
  /** Something changed: draw it. */
  changed(d: Dialogue): void;
  ended(): void;
}

/** Turns with nothing said before the microphone goes off by itself. */
const QUIET_TURNS = 2;

export class Dialogue {
  phase: TalkPhase = "paused";
  lines: TalkLine[] = [];
  /** How loud you are, 0..1 or so. */
  level = 0;
  /** What to say about where things are (a download, why it couldn't hear). */
  note = "";
  private talking = false;
  private ear: Ear | null = null;
  /** Counts turns, so a late callback from an earlier one is ignored. */
  private turn = 0;
  private quiet = 0;
  /** Answers that came while you were talking: said after your turn. */
  private held: string[] = [];

  constructor(
    readonly deskId: string,
    readonly name: string,
    private deps: DialogueDeps,
  ) {}

  get over(): boolean {
    return this.phase === "ended";
  }

  start(): void {
    this.listen();
  }

  /** Your turn. */
  private listen(note = ""): void {
    if (this.over) return;
    this.stopEar();
    const turn = this.turn;
    this.talking = false;
    this.level = 0;
    const mine = () => turn === this.turn && !this.over;
    this.set("listening", note);
    const ear = this.deps.listen({
      onLevel: (level, talking) => {
        if (!mine()) return;
        this.level = level;
        this.talking = talking;
        if (talking) this.note = "";
        this.deps.changed(this);
      },
      onHearing: (n = "") => mine() && this.set("hearing", n),
      onText: (text) => {
        if (!mine()) return;
        this.ear = null;
        if (text.trim()) return this.say(text);
        this.nothing();
      },
      onFail: (why, gone) => {
        if (!mine()) return;
        this.ear = null;
        if (gone) return this.set("typing", why);
        this.nothing(why);
      },
    });
    // It may have failed already, on the spot.
    if (!mine()) return ear?.cancel();
    if (this.phase === "listening" || this.phase === "hearing") {
      if (ear) this.ear = ear;
      else this.set("typing");
    }
  }

  /** A turn with nothing in it: once more, then the microphone goes off. */
  private nothing(why = ""): void {
    if (this.sayHeld()) return;
    if (++this.quiet >= QUIET_TURNS) this.set("paused", why);
    else this.listen(why);
  }

  /** Say something to the worker (spoken, or typed on the card). */
  say(text: string): void {
    const t = text.trim();
    if (!t || this.over) return;
    this.stopEar();
    this.deps.hush();
    this.quiet = 0;
    this.lines.push({ from: "you", text: t });
    if (isGoodbye(t)) return this.end();
    this.deps.send(t);
    if (!this.sayHeld()) this.set("waiting");
  }

  /** The worker said something. */
  answered(text: string): void {
    const t = text.trim();
    if (!t || this.over) return;
    if ((this.phase === "listening" && this.talking) || this.phase === "hearing") {
      // You have the floor.
      this.held.push(t);
      return;
    }
    if (this.phase === "speaking") {
      this.held.push(t);
      return;
    }
    this.speak(t);
  }

  private speak(text: string): void {
    this.stopEar();
    const turn = this.turn;
    this.quiet = 0;
    this.lines.push({ from: "agent", text });
    this.set("speaking");
    this.deps.speak(text, () => {
      if (turn !== this.turn || this.over) return;
      if (!this.sayHeld()) this.listen();
    });
  }

  private sayHeld(): boolean {
    const next = this.held.shift();
    if (next === undefined) return false;
    this.speak(next);
    return true;
  }

  /** The talk key: interrupt, finish your turn now, or start one. */
  press(): void {
    if (this.over || this.phase === "hearing") return;
    if (this.phase === "listening" && this.ear && this.talking) return this.ear.finish();
    if (this.phase === "listening") {
      this.stopEar();
      return this.set("paused");
    }
    this.deps.hush();
    this.quiet = 0;
    this.listen();
  }

  end(): void {
    if (this.over) return;
    this.stopEar();
    this.deps.hush();
    this.set("ended");
    this.deps.ended();
  }

  private stopEar(): void {
    this.turn++;
    const ear = this.ear;
    this.ear = null;
    ear?.cancel();
  }

  private set(phase: TalkPhase, note = ""): void {
    this.phase = phase;
    this.note = note;
    this.deps.changed(this);
  }
}

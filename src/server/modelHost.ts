import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import type { WhisperState } from "../shared/voice.js";

/**
 * A model that runs on this computer in a worker thread, so the office never
 * waits on it: Whisper (whisper.ts, hearing you) and Supertonic (speech.ts,
 * the workers' voices). It's loaded the first time it's needed — downloading
 * its files once, with progress for everyone to see — and let go again after
 * a while unused.
 */

/** Unused this long, the model's let go (it loads again in a second or two). */
const IDLE_MS = 10 * 60_000;

/** The part of a worker thread this uses (tests stand in for it). */
export interface WorkerLike {
  postMessage(m: unknown, transfer?: ArrayBuffer[]): void;
  on(e: "message", f: (m: any) => void): unknown;
  on(e: "error" | "exit", f: (x: unknown) => void): unknown;
  terminate(): unknown;
}

/** What a worker says besides its answers. */
export type HostNews = { type: "progress"; loaded: number; total: number } | { type: "ready"; ms: number };
/** An answer that went wrong; `fatal`: the engine can't run on this computer at all. */
export type HostError = { id: number; error: string; fatal: boolean };

const here = dirname(fileURLToPath(import.meta.url));

/** A worker thread by its file's name, built (dist) or from source (tsx, which carries over into workers). */
export function modelWorker(name: string, workerData: object): WorkerLike {
  const js = join(here, `${name}.js`);
  const w = new Worker(existsSync(js) ? js : join(here, `${name}.ts`), { workerData });
  // Never what keeps the office running when it's closing.
  w.unref();
  return w as unknown as WorkerLike;
}

export interface HostDeps {
  model: string;
  /** The download's size, to say before it starts (and the size on disk after). */
  bytes?: number;
  onDisk: () => boolean;
  spawn: (offline: boolean) => WorkerLike;
  idleMs?: number;
  /** Timings, for the log. */
  onTiming?: (what: "load" | "run", ms: number) => void;
}

/** One model, loaded on demand, and how it is. `Done` is what the worker answers a run with. */
export class ModelHost<Done extends { id: number; ms?: number }> {
  private worker: WorkerLike | null = null;
  private seq = 0;
  private waiting = new Map<number, { resolve: (d: Done) => void; reject: (e: Error) => void }>();
  private idle: ReturnType<typeof setTimeout> | null = null;
  private s: WhisperState;
  /** Run when the state changes (downloading, ready, failed…). */
  onState: (s: WhisperState) => void = () => {};

  constructor(private host: HostDeps) {
    this.s = { model: host.model, status: host.onDisk() ? "ready" : "absent", ...(host.bytes ? { bytes: host.bytes } : {}) };
  }

  get state(): WhisperState {
    return { ...this.s };
  }

  private set(patch: Partial<WhisperState>): void {
    const next = { ...this.s, ...patch };
    for (const k of Object.keys(next) as (keyof WhisperState)[]) if (next[k] === undefined) delete next[k];
    this.s = next;
    this.onState(this.state);
  }

  private start(): WorkerLike {
    if (this.worker) return this.worker;
    const onDisk = this.host.onDisk();
    if (!onDisk) this.set({ status: "downloading", progress: 0, error: undefined });
    const w = this.host.spawn(onDisk);
    this.worker = w;
    w.on("message", (m: HostNews | HostError | Done) => {
      if ("type" in m) {
        if (m.type === "progress" && this.s.status === "downloading") this.set({ bytes: m.total, progress: Math.min(1, m.loaded / m.total) });
        if (m.type === "ready") {
          this.host.onTiming?.("load", m.ms);
          this.set({ status: "ready", progress: undefined, error: undefined, bytes: this.s.bytes });
        }
        return;
      }
      const p = this.waiting.get(m.id);
      this.waiting.delete(m.id);
      if ("error" in m) {
        if (m.fatal) this.set({ status: "failed", error: m.error, progress: undefined });
        else if (this.s.status === "downloading") this.set({ status: "absent", error: m.error, progress: undefined });
        p?.reject(new Error(m.error));
      } else {
        if (m.ms !== undefined) this.host.onTiming?.("run", m.ms);
        p?.resolve(m);
      }
    });
    const gone = (why: unknown) => {
      if (this.worker !== w) return;
      this.worker = null;
      const err = new Error(why instanceof Error ? why.message : "the voice model stopped");
      for (const p of this.waiting.values()) p.reject(err);
      this.waiting.clear();
      if (this.s.status === "downloading") this.set({ status: "absent", progress: undefined, error: err.message });
    };
    w.on("error", gone);
    w.on("exit", gone);
    return w;
  }

  /** Have the worker do something (loading the model first if it isn't). */
  protected ask(m: { type: "load" | "run" } & Record<string, unknown>, transfer: ArrayBuffer[] = []): Promise<Done> {
    if (this.s.status === "failed") return Promise.reject(new Error(this.s.error ?? "the voice model can't run here"));
    const w = this.start();
    const id = ++this.seq;
    this.touch();
    return new Promise<Done>((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      w.postMessage({ id, ...m }, transfer);
    }).finally(() => this.touch());
  }

  /** Let go of the model after a while unused (the files stay). */
  private touch(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      if (this.waiting.size) return this.touch();
      this.stop();
    }, this.host.idleMs ?? IDLE_MS);
    (this.idle as { unref?: () => void }).unref?.();
  }

  /** Download (once) and load the model. */
  prepare(): Promise<void> {
    return this.ask({ type: "load" }).then(() => undefined);
  }

  stop(): void {
    const w = this.worker;
    this.worker = null;
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    for (const p of this.waiting.values()) p.reject(new Error("stopped"));
    this.waiting.clear();
    if (w) void w.terminate();
  }
}

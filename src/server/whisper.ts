import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { WebSocket } from "ws";
import type { Routes, ServerCtx } from "./ctx.js";
import { ModelHost, modelWorker, type HostError, type HostNews, type WorkerLike } from "./modelHost.js";
import { DEFAULT_WHISPER_MODEL, checkPcm, cleanTranscript, int16ToFloat, pcmFromBytes } from "../shared/voice.js";

/**
 * Speech to text on this computer: the 🎤 button records you and sends the
 * audio here, and Whisper (transformers.js on onnxruntime — no compiler, no
 * GPU, no account) turns it into words. Free and private, like a local
 * model: the audio never leaves the computer, and after the model's one
 * download (≈80 MB, into ~/.domain/models, shared by the desktop app and
 * the dev server) it works offline.
 *
 * The model runs in a worker thread, so the office never waits on it; it's
 * loaded the first time someone talks (or Settings → Voice → Download now),
 * and let go again after a while unused. One recording at a time each.
 */

/** The size of the default model's download (quantized), to say before it starts. */
const KNOWN_BYTES: Record<string, number> = {
  "onnx-community/whisper-base.en|q8": 79_586_556,
  "onnx-community/whisper-base|q8": 79_600_000,
  "onnx-community/whisper-tiny.en|q8": 41_000_000,
  "onnx-community/whisper-tiny|q8": 41_000_000,
};

export interface WhisperConfig {
  model: string;
  dtype: string;
  cacheDir: string;
  language: string;
}

export function whisperConfig(env: NodeJS.ProcessEnv = process.env): WhisperConfig {
  return {
    model: env.DOMAIN_WHISPER_MODEL?.trim() || DEFAULT_WHISPER_MODEL,
    dtype: env.DOMAIN_WHISPER_DTYPE?.trim() || "q8",
    cacheDir: env.DOMAIN_MODELS?.trim() || join(homedir(), ".domain", "models"),
    language: env.DOMAIN_WHISPER_LANG?.trim() || "",
  };
}

/** The ONNX file suffix transformers.js uses for each dtype. */
const SUFFIX: Record<string, string> = { fp32: "", fp16: "_fp16", q8: "_quantized", int8: "_int8", uint8: "_uint8", q4: "_q4", q4f16: "_q4f16", bnb4: "_bnb4" };

/** Whether the model's files are all in the models folder already. */
export function modelOnDisk(c: WhisperConfig): boolean {
  const dir = join(c.cacheDir, ...c.model.split("/"));
  const sfx = SUFFIX[c.dtype] ?? "_quantized";
  return ["config.json", "tokenizer.json", "preprocessor_config.json", `onnx/encoder_model${sfx}.onnx`, `onnx/decoder_model_merged${sfx}.onnx`].every((f) => existsSync(join(dir, f)));
}

/** How much a folder holds. */
export function bytesOnDisk(dir: string): number {
  let n = 0;
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) n += e.isDirectory() ? bytesOnDisk(join(dir, e.name)) : statSync(join(dir, e.name)).size;
  } catch {
    /* not there */
  }
  return n;
}

export type { WorkerLike } from "./modelHost.js";

export type WorkerReply = HostNews | HostError | { id: number; text: string; ms?: number };

export interface TranscriberDeps {
  config: WhisperConfig;
  spawn?: (c: WhisperConfig, offline: boolean) => WorkerLike;
  onDisk?: (c: WhisperConfig) => boolean;
  idleMs?: number;
  /** Timings, for the log. */
  onTiming?: (what: "load" | "run", ms: number) => void;
}

/** One Whisper, loaded on demand, its state for the 🎤 buttons and Settings. */
export class Transcriber extends ModelHost<{ id: number; text: string; ms?: number }> {
  constructor(deps: TranscriberDeps) {
    const c = deps.config;
    const onDisk = () => (deps.onDisk ?? modelOnDisk)(c);
    super({
      model: c.model,
      bytes: onDisk() ? bytesOnDisk(join(c.cacheDir, ...c.model.split("/"))) : KNOWN_BYTES[`${c.model}|${c.dtype}`],
      onDisk,
      spawn: (offline) => (deps.spawn ? deps.spawn(c, offline) : modelWorker("whisperWorker", { ...c, offline })),
      idleMs: deps.idleMs,
      onTiming: deps.onTiming,
    });
  }

  /** 16 kHz mono samples to words. */
  async transcribe(pcm: Float32Array): Promise<string> {
    return cleanTranscript((await this.ask({ type: "run", pcm }, [pcm.buffer as ArrayBuffer])).text);
  }
}

/**
 * The 🎤's messages: "transcribe" (audio in, words back as "transcribed"),
 * "whisperGet" (how the model is), "whisperPrepare" (download it now).
 * Visitors can't transcribe (permissions.ts); everyone hears how the model is.
 */
export function whisperModule(ctx: ServerCtx, t: Transcriber = new Transcriber({ config: whisperConfig(), onTiming: (what, ms) => console.log(`[voice] Whisper ${what === "load" ? "loaded" : "transcribed"} in ${ms} ms`) })): Routes {
  const busy = new WeakSet<WebSocket>();
  t.onState = (state) => ctx.broadcast({ t: "whisper", state });
  const str = (v: unknown, max: number) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);
  return {
    whisperGet: (_m, _c, ws) => ctx.send(ws, { t: "whisper", state: t.state }),
    whisperPrepare: (_m, _c, ws) => {
      t.prepare().catch(() => ctx.send(ws, { t: "whisper", state: t.state }));
    },
    transcribe: (msg, _client, ws) => {
      const id = str(msg.id, 40);
      if (!id) return;
      const why = checkPcm(msg.pcm);
      if (why) return ctx.send(ws, { t: "transcribed", id, error: why });
      if (busy.has(ws)) return ctx.send(ws, { t: "transcribed", id, error: "one recording at a time" });
      busy.add(ws);
      const pcm = int16ToFloat(pcmFromBytes(Buffer.from(msg.pcm as string, "base64")));
      t.transcribe(pcm)
        .then((text) => ctx.send(ws, { t: "transcribed", id, text }))
        .catch((e: unknown) => ctx.send(ws, { t: "transcribed", id, error: e instanceof Error ? e.message : String(e), ...(t.state.status === "failed" ? { fallback: true } : {}) }))
        .finally(() => busy.delete(ws));
    },
  };
}

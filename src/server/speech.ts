import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DEFAULT_SPEECH_MODEL, NATURAL_VOICES, floatToInt16, wavBytes } from "../shared/voice.js";
import { ModelHost, modelWorker, type WorkerLike } from "./modelHost.js";
import { bytesOnDisk } from "./whisper.js";

/**
 * Natural voices for the workers, made on this computer: Supertonic
 * (transformers.js, the same engine Whisper runs on) turns what a worker
 * says into speech, several times faster than it takes to say. Free, private
 * and offline after one download (≈262 MB, into ~/.domain/models); ten
 * voices, so workers sound like themselves. The messages are in voices.ts.
 */

/** The size of the model's download, to say before it starts. */
const KNOWN_BYTES: Record<string, number> = { [DEFAULT_SPEECH_MODEL]: 262_000_000 };

export interface SpeechConfig {
  model: string;
  cacheDir: string;
  steps: number;
}

export function speechConfig(env: NodeJS.ProcessEnv = process.env): SpeechConfig {
  return {
    model: env.DOMAIN_SPEECH_MODEL?.trim() || DEFAULT_SPEECH_MODEL,
    cacheDir: env.DOMAIN_MODELS?.trim() || join(homedir(), ".domain", "models"),
    steps: Math.max(1, Math.min(20, Math.round(Number(env.DOMAIN_SPEECH_STEPS)) || 5)),
  };
}

/** Whether the model and all its voices are in the models folder already. */
export function speechOnDisk(c: SpeechConfig): boolean {
  const dir = join(c.cacheDir, ...c.model.split("/"));
  const parts = ["text_encoder", "latent_denoiser", "voice_decoder"].flatMap((p) => [`onnx/${p}.onnx`, `onnx/${p}.onnx_data`]);
  return ["config.json", "tokenizer.json", ...parts, ...NATURAL_VOICES.map((v) => `voices/${v.id}.bin`)].every((f) => existsSync(join(dir, f)));
}

/** The most sentences waiting to be spoken at once: past this, the browser's own voice says it. */
const MAX_WAITING = 12;

export interface SpeakerDeps {
  config: SpeechConfig;
  spawn?: (c: SpeechConfig, offline: boolean) => WorkerLike;
  onDisk?: (c: SpeechConfig) => boolean;
  idleMs?: number;
  onTiming?: (what: "load" | "run", ms: number) => void;
}

/** The voices, loaded on demand. */
export class Speaker extends ModelHost<{ id: number; audio: Float32Array; rate: number; ms?: number }> {
  private inLine = 0;

  constructor(deps: SpeakerDeps) {
    const c = deps.config;
    const onDisk = () => (deps.onDisk ?? speechOnDisk)(c);
    super({
      model: c.model,
      bytes: onDisk() ? bytesOnDisk(join(c.cacheDir, ...c.model.split("/"))) : KNOWN_BYTES[c.model],
      onDisk,
      spawn: (offline) => (deps.spawn ? deps.spawn(c, offline) : modelWorker("speechWorker", { ...c, offline, voices: NATURAL_VOICES.map((v) => v.id) })),
      idleMs: deps.idleMs,
      onTiming: deps.onTiming,
    });
  }

  /** A sentence as a WAV. Never starts the download: until the voices are here, the browser's own speak. */
  async say(text: string, voice: string): Promise<Uint8Array> {
    if (this.state.status !== "ready") throw new Error("the natural voices aren't here yet");
    if (this.inLine >= MAX_WAITING) throw new Error("too much to say at once");
    this.inLine++;
    try {
      const { audio, rate } = await this.ask({ type: "run", text, voice });
      return wavBytes(floatToInt16(audio), rate);
    } finally {
      this.inLine--;
    }
  }
}

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";

/**
 * The workers' voices, in a thread of their own: loads Supertonic
 * (transformers.js on onnxruntime-node) the first time it's asked,
 * downloading it once into the models folder, then turns a sentence into
 * sound, one at a time. See speech.ts. (Nothing of ours is imported here:
 * run from source, a worker thread can't find it.)
 */

interface Data {
  model: string;
  cacheDir: string;
  /** Its files are all here already: don't touch the network. */
  offline: boolean;
  /** More steps sound a little better and take a little longer. */
  steps: number;
  /** The voices to have. */
  voices: string[];
}

type Say = (text: string, voice: string) => Promise<{ audio: Float32Array; rate: number }>;

const data = workerData as Data;
const port = parentPort!;
let ready: Promise<Say> | null = null;

/** Each voice is a small file of its own (51 kB) next to the model: fetched with it, so any of them works offline after. */
async function fetchVoices(dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  await Promise.all(
    data.voices.map(async (v) => {
      const file = join(dir, `${v}.bin`);
      if (existsSync(file)) return;
      const r = await fetch(`https://huggingface.co/${data.model}/resolve/main/voices/${v}.bin`);
      if (!r.ok) throw new Error(`Couldn't download a voice (${r.status})`);
      const bytes = Buffer.from(await r.arrayBuffer());
      if (!bytes.length || bytes.length % 4) throw new Error("A voice came down broken — try again");
      writeFileSync(`${file}.part`, bytes);
      renameSync(`${file}.part`, file);
    }),
  );
}

async function load(): Promise<Say> {
  const t0 = Date.now();
  let tf: typeof import("@huggingface/transformers");
  try {
    tf = await import("@huggingface/transformers");
  } catch (e) {
    throw Object.assign(new Error(`The voice engine can't run here (${e instanceof Error ? e.message.split("\n")[0] : String(e)})`), { fatal: true });
  }
  tf.env.cacheDir = data.cacheDir;
  tf.env.allowLocalModels = false;
  const dir = join(data.cacheDir, ...data.model.split("/"), "voices");
  let lastSent = 0;
  const make = async (offline: boolean) => {
    tf.env.allowRemoteModels = !offline;
    // The voices first: they're what's left out if the download stops halfway through the model.
    if (!offline) await fetchVoices(dir);
    return tf.pipeline("text-to-speech", data.model, {
      dtype: "fp32",
      device: "cpu",
      // Two threads: it's several times faster than talking as it is, and the game needs the rest.
      session_options: { intraOpNumThreads: 2 },
      progress_callback: (p: { status: string; loaded?: number; total?: number }) => {
        if (p.status !== "progress_total" || !p.total) return;
        const now = Date.now();
        if (now - lastSent < 250 && (p.loaded ?? 0) < p.total) return;
        lastSent = now;
        port.postMessage({ type: "progress", loaded: p.loaded ?? 0, total: p.total });
      },
    });
  };
  let pipe: unknown;
  try {
    pipe = await make(data.offline);
  } catch (e) {
    // Something's missing after all: fetch it.
    if (!data.offline) throw e;
    pipe = await make(false);
  }
  const run = pipe as (text: string, o: object) => Promise<{ audio: Float32Array; sampling_rate: number }>;
  const styles = new Map<string, Float32Array>();
  const style = (voice: string): Float32Array => {
    let s = styles.get(voice);
    if (!s) {
      const b = readFileSync(join(dir, `${voice}.bin`));
      s = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
      styles.set(voice, s);
    }
    return s;
  };
  port.postMessage({ type: "ready", ms: Date.now() - t0 });
  return async (text, voice) => {
    const out = await run(`<en>${text}</en>`, { speaker_embeddings: style(voice), num_inference_steps: data.steps, speed: 1.05 });
    return { audio: out.audio, rate: out.sampling_rate };
  };
}

const fail = (id: number, e: unknown, fatal = false) => port.postMessage({ id, error: e instanceof Error ? e.message : String(e), fatal });

async function handle(m: { id: number; type: "load" } | { id: number; type: "run"; text: string; voice: string }): Promise<void> {
  let say: Say;
  try {
    ready ??= load();
    say = await ready;
  } catch (e) {
    // Couldn't load (no network for the first download, say): the next try starts over.
    ready = null;
    return fail(m.id, e, (e as { fatal?: boolean })?.fatal === true);
  }
  if (m.type === "load") return port.postMessage({ id: m.id, audio: new Float32Array(), rate: 0 });
  try {
    const t0 = Date.now();
    const { audio, rate } = await say(m.text, m.voice);
    port.postMessage({ id: m.id, audio, rate, ms: Date.now() - t0 });
  } catch (e) {
    fail(m.id, e);
  }
}

// One at a time, in the order asked.
let line = Promise.resolve();
port.on("message", (m) => {
  line = line.then(() => handle(m));
});

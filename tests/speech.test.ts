import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NATURAL_VOICES, isGoodbye, naturalVoiceFor, spokenText, speechChunks, wavBytes } from "../src/shared/voice.ts";
import { Speaker, speechConfig, speechOnDisk } from "../src/server/speech.ts";
import { voicesModule } from "../src/server/voices.ts";
import { allowed } from "../src/server/permissions.ts";
import type { WorkerLike } from "../src/server/modelHost.ts";
import type { ServerMessage } from "../src/shared/protocol.ts";
import type { ServerCtx } from "../src/server/ctx.ts";

test("what an agent writes is said the way you'd say it, a sentence or two at a time", () => {
  assert.equal(spokenText("# Done\n- Added `dark_mode`\n- See [the docs](https://x.y)\n```ts\nfoo()\n```\nAll pass 🎉!"), "Done. Added dark mode. See the docs. All pass!");
  assert.equal(spokenText("Look at src/auth/login.ts"), "Look at src auth login dot ts");
  const text = "Sure. I can do that. Version v1.2 of the parser is 3.14 times faster than the old one was. Next I'll write the tests for it.";
  const pieces = speechChunks(text);
  assert.equal(pieces[0], "Sure. I can do that. Version v1.2 of the parser is 3.14 times faster than the old one was.", "short ones go together; a number isn't an end");
  assert.equal(pieces.join(" "), text);
  const long = speechChunks("word, ".repeat(200));
  assert.ok(long.length > 3 && long.every((c) => c.length <= 240));
  assert.equal(long.join(" ").match(/word/g)!.length, 200, "nothing left out");
  assert.ok(speechChunks("x".repeat(1000)).every((c) => c.length <= 240), "even with nowhere to break");
  assert.deepEqual(speechChunks("🎉 ```code```"), []);
});

test("goodbyes end a talk; talking about one doesn't", () => {
  for (const t of ["Bye", "Okay, thanks, bye!", "That's all.", "See you later"]) assert.ok(isGoodbye(t), t);
  for (const t of ["Thanks", "Add a goodbye page", "That's all broken", "Say bye to the bug"]) assert.ok(!isGoodbye(t), t);
});

test("each worker keeps a voice of its own, and a team doesn't all sound the same", () => {
  assert.equal(naturalVoiceFor("ada"), naturalVoiceFor("ada"));
  const used = new Set(Array.from({ length: 12 }, (_, i) => naturalVoiceFor(`desk-${i}`)));
  assert.ok(used.size >= 5, `${used.size} voices`);
  assert.equal(new Set(NATURAL_VOICES.map((v) => v.id)).size, 10);
});

test("a WAV says what it is", () => {
  const w = Buffer.from(wavBytes(new Int16Array([1, -2]), 44_100));
  assert.equal(w.toString("latin1", 0, 4) + w.toString("latin1", 8, 16), "RIFFWAVEfmt ");
  assert.equal(w.readUInt32LE(24), 44_100);
  assert.equal(w.readUInt32LE(40), 4);
  assert.equal(w.readInt16LE(46), -2);
});

class FakeWorker extends EventEmitter implements WorkerLike {
  asked: { id: number; type: string; text?: string; voice?: string }[] = [];
  postMessage(m: unknown): void {
    const msg = m as FakeWorker["asked"][number];
    this.asked.push(msg);
    setImmediate(() => {
      this.emit("message", { type: "ready", ms: 1 });
      this.emit("message", { id: msg.id, audio: new Float32Array([0.5]), rate: 44_100 });
    });
  }
  terminate(): void {}
}

test("natural voices over the socket: never a surprise download, only known voices, short pieces", async () => {
  const sent: ServerMessage[] = [];
  const ctx = { send: (_ws: unknown, m: ServerMessage) => sent.push(m), broadcast: (m: ServerMessage) => sent.push(m), log: { start: () => ({ done: () => {} }) } } as unknown as ServerCtx;
  const env = { DOMAIN_PREFS: join(mkdtempSync(join(tmpdir(), "speech-")), "prefs.json") };
  const w = new FakeWorker();
  let spawned = 0;
  const speaker = new Speaker({ config: { model: "m/x", cacheDir: "/nowhere", steps: 5 }, onDisk: () => false, spawn: () => (spawned++, w) });
  const routes = voicesModule(ctx, env, fetch, speaker);
  const tts = async (id: string, voice: string, text = "Hi.") => {
    routes.tts!({ t: "tts", id, text, voice } as never, {} as never, {} as never);
    await new Promise((r) => setTimeout(r, 15));
    return sent.find((m) => m.t === "ttsAudio" && m.id === id) as Extract<ServerMessage, { t: "ttsAudio" }>;
  };
  assert.match((await tts("1", "st:F1")).error ?? "", /aren't here yet/);
  assert.equal(spawned, 0, "asking for speech doesn't start the download");
  routes.speechPrepare!({ t: "speechPrepare" } as never, {} as never, {} as never);
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(sent.some((m) => m.t === "speech" && m.state.status === "ready"));
  const ok = await tts("2", "st:F1");
  assert.equal(ok.type, "audio/wav");
  const wav = Buffer.from(ok.audio!, "base64");
  assert.equal(wav.length, 46);
  assert.equal(wav.readInt16LE(44), 16384);
  assert.deepEqual([w.asked.at(-1)!.text, w.asked.at(-1)!.voice], ["Hi.", "F1"]);
  const before = w.asked.length;
  assert.ok((await tts("3", "st:../../x")).error);
  assert.ok((await tts("4", "st:F1", "a".repeat(400))).error);
  assert.equal(w.asked.length, before);
  speaker.stop();
});

test("only the host downloads the voices; visitors can't use them", () => {
  assert.equal(allowed("teammate", "speechPrepare"), false);
  assert.equal(allowed("host", "speechPrepare"), true);
  assert.equal(allowed("visitor", "speechGet"), true);
  assert.equal(allowed("visitor", "tts"), false);
  assert.equal(speechOnDisk({ ...speechConfig({}), cacheDir: "/nowhere" }), false);
});

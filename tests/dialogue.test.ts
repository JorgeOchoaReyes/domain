import { test } from "node:test";
import assert from "node:assert/strict";
import { Dialogue, type EarHandlers } from "../src/client/dialogue.ts";

/** A conversation with a pretend microphone and voice. */
function setup(mic = true) {
  const log: string[] = [];
  let h: EarHandlers | null = null;
  let done: (() => void) | null = null;
  let ears = 0;
  const d = new Dialogue("desk-1", "Ada", {
    listen: (handlers) => {
      if (!mic) return null;
      h = handlers;
      ears++;
      const me = ears;
      return { finish: () => log.push("finish"), cancel: () => log.push(`mic ${me} off`) };
    },
    speak: (text, end) => {
      log.push(`speak ${text}`);
      done = end;
    },
    hush: () => log.push("hush"),
    send: (t) => log.push(`send ${t}`),
    changed: () => {},
    ended: () => log.push("ended"),
  });
  return { d, log, ear: () => h!, finishSpeaking: () => done!(), ears: () => ears };
}

test("you talk, it goes to that worker, the answer's spoken, and it's your turn again", () => {
  const { d, log, ear, finishSpeaking, ears } = setup();
  d.start();
  assert.equal(d.phase, "listening");
  ear().onLevel(0.1, true);
  ear().onHearing();
  assert.equal(d.phase, "hearing");
  ear().onText("How's it going?");
  assert.equal(d.phase, "waiting");
  assert.ok(log.includes("send How's it going?"));
  assert.equal(ears(), 1, "the microphone stays off while it thinks");
  d.answered("Nearly done.");
  assert.equal(d.phase, "speaking");
  assert.equal(ears(), 1, "and while it talks, or it would hear itself");
  finishSpeaking();
  assert.equal(d.phase, "listening");
  assert.equal(ears(), 2);
  assert.deepEqual(d.lines.map((l) => l.from), ["you", "agent"]);
});

test("an answer never talks over you, and what it says meanwhile isn't lost", () => {
  const { d, log, ear, finishSpeaking } = setup();
  d.start();
  // You're quiet: it may speak up, and the microphone closes first.
  d.answered("By the way, tests pass.");
  assert.equal(d.phase, "speaking");
  assert.ok(log.indexOf("mic 1 off") < log.indexOf("speak By the way, tests pass."));
  d.answered("And I pushed it.");
  finishSpeaking();
  assert.equal(log.at(-1), "speak And I pushed it.");
  finishSpeaking();
  // You're talking: it waits.
  ear().onLevel(0.2, true);
  d.answered("One more thing.");
  assert.equal(d.phase, "listening");
  ear().onText("Great work.");
  assert.ok(log.indexOf("send Great work.") < log.indexOf("speak One more thing."));
});

test("X interrupts it, finishes your turn, or turns the microphone off and on; a late voice is ignored", () => {
  const { d, log, ear, finishSpeaking, ears } = setup();
  d.start();
  ear().onText("Explain it all");
  d.answered("It's a long story");
  d.press();
  assert.equal(log.at(-1), "hush");
  assert.equal(d.phase, "listening");
  finishSpeaking(); // the interrupted voice's end arrives late
  assert.equal(ears(), 2, "no second microphone");
  ear().onLevel(0.2, true);
  d.press();
  assert.equal(log.at(-1), "finish");
  ear().onText("Never mind");
  d.answered("Sure");
  finishSpeaking();
  d.press();
  assert.equal(d.phase, "paused", "nothing said yet: X turns the microphone off");
  d.press();
  assert.equal(d.phase, "listening");
});

test("silence turns the microphone off, no microphone means typing, and goodbye or leaving ends it", () => {
  const a = setup();
  a.d.start();
  a.ear().onFail("Didn't hear anything", false);
  assert.equal(a.d.phase, "listening", "one more try");
  a.ear().onFail("Didn't hear anything", false);
  assert.equal(a.d.phase, "paused");

  const b = setup(false);
  b.d.start();
  assert.equal(b.d.phase, "typing");
  b.d.say("  Hello  ");
  assert.ok(b.log.includes("send Hello"));
  b.d.answered("Hi!");
  assert.equal(b.d.phase, "speaking");

  const c = setup();
  c.d.start();
  c.ear().onText("Okay, thanks, bye!");
  assert.equal(c.d.phase, "ended");
  assert.ok(!c.log.some((l) => l.startsWith("send")), "a goodbye isn't work for the agent");
  c.d.answered("Bye!");
  c.d.press();
  c.d.end();
  assert.equal(c.log.filter((l) => l === "ended").length, 1);
  assert.ok(!c.log.some((l) => l.startsWith("speak")));

  const e = setup();
  e.d.start();
  e.d.end();
  assert.ok(e.log.includes("mic 1 off"), "leaving closes the microphone");
  e.ear().onText("too late");
  assert.ok(!e.log.some((l) => l.startsWith("send")));
});

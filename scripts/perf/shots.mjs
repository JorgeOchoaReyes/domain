// Pictures of the office from set spots, to compare how it looks before and after a change.
//
//   node scripts/perf/shots.mjs <outDir> [name,name…]
//
// Expects the simulated office and dev client from README.md (page on 5199, or PAGE=url).
// WHY=1 breaks each down by part of the scene.
// Prints draw calls, triangles and the median frame time at each spot.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";

const out = process.argv[2];
const only = process.argv[3]?.split(",");
mkdirSync(out, { recursive: true });
/** name: camera x,y,z → looking at x,y,z; `me` is where you stand (what's drawn depends on it). */
const SPOTS = {
  floor: { cam: [7.5, 3.4, 4.5], at: [-6, 0.8, -4], me: [5, 1] },
  desk: { cam: [-6.2, 1.9, -1.2], at: [-9.5, 0.8, -4], me: [-5.5, 0] },
  lounge: { cam: [7.6, 2.4, 2.6], at: [15, 1, -2.5], me: [7, 3] },
  office: { cam: [9, 2.7, 6.9], at: [15, 0.9, 12], me: [10, 8] },
  kitchen: { cam: [-10, 2.6, 18], at: [-16.5, 0.9, 25], me: [-11, 19] },
  standup: { cam: [-8, 2.8, 17.4], at: [-3.5, 1, 26], me: [-7, 18.5] },
  lobby: { cam: [0.8, 2.7, 17.6], at: [3.8, 1, 27], me: [2, 19] },
  game: { cam: [6.9, 2.8, 17.6], at: [14, 0.8, 26], me: [8, 19] },
  outside: { cam: [14, 5.5, 52], at: [-1, 2.5, 26], me: [10, 49] },
  aerial: { cam: [-46, 24, 40], at: [-8, 0, 6], me: [-34, 30] },
  west: { cam: [-41, 4.5, 14], at: [-22, 2, -2], me: [-39, 12] },
  library: { cam: [73, 2.6, 6], at: [64, 1, -5], me: [72, 3] },
  gym: { cam: [87, 2.7, 6], at: [94, 0.8, -8], me: [88, 2] },
  team: { cam: [121, 3, -8], at: [107, 0.6, 4], me: [120, -6] },
  mission: { cam: [-19.2, 3, 2.2], at: [-28, 1.4, -9], me: [-20.5, 0.5] },
  atrium: { cam: [-19.3, 3, 4.6], at: [-28, 0.8, 11], me: [-20.5, 5.5] },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CDP = 9341;
const chrome = spawn(process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", "--mute-audio", `--remote-debugging-port=${CDP}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "cdp-"))}`, "--window-size=1500,900", "--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11", "about:blank"]);
let tabs;
for (let i = 0; i < 40 && !tabs; i++) {
  try { tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json(); } catch { await sleep(250); }
}
const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl, { maxPayload: 1 << 30 });
await new Promise((r) => ws.once("open", r));
let id = 0;
const wait = new Map();
const errors = [];
ws.on("message", (d) => {
  const m = JSON.parse(d);
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); }
});
const cmd = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (fn, arg) => {
  const r = await cmd("Runtime.evaluate", { expression: `(${fn})(${JSON.stringify(arg ?? null)})`, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) errors.push("eval: " + r.result.exceptionDetails.exception?.description);
  return r.result?.result?.value;
};
await cmd("Runtime.enable");
await cmd("Page.enable");
await cmd("Page.navigate", { url: process.env.PAGE ?? "http://localhost:5199/" });
for (let i = 0; i < 80 && !(await ev(() => !!window.domain)); i++) await sleep(250);
await sleep(1500);
await ev(() => [...document.querySelectorAll("button")].find((b) => /Enter the office/.test(b.textContent ?? ""))?.click());
await sleep(1500);
await ev(async () => {
  const d = window.domain;
  const busy = d.office().desks.filter((x) => x.worker).length;
  const free = d.office().desks.filter((x) => !x.worker).slice(0, Math.max(0, 6 - busy));
  free.forEach((desk, i) => d.net.send({ t: "hire", deskId: desk.id, agent: ["claude", "codex", "opencode", "gemini"][i % 4] }));
  d.world.setDayNight(false);
  if (free.length) await new Promise((r) => setTimeout(r, 2500));
  const css = document.createElement("style");
  css.textContent = "body > *:not(canvas):not(:has(canvas)) { visibility: hidden !important }";
  document.head.append(css);
});
if (process.env.TOD) await ev((h) => { const D = Date; window.Date = class extends D { constructor(...a) { super(...a); if (!a.length) this.setHours(h, 0, 0, 0); } }; window.domain.world.setDayNight(true); }, Number(process.env.TOD));
for (const [name, s] of Object.entries(SPOTS)) {
  if (only && !only.includes(name)) continue;
  await ev(({ me }) => window.domain.player.placeAt(me[0], me[1], 0), s);
  await sleep(500);
  // Take the picture through our own camera, inside a frame, after the game has placed its own.
  const info = await ev(async (s) => {
    const w = window.domain.world;
    const c = w.camera;
    const real = w.render;
    let n = 0;
    const times = [];
    w.render = function () {
      c.position.set(...s.cam);
      c.lookAt(...s.at);
      c.updateMatrixWorld(true);
      const r = w.renderer.info;
      r.autoReset = false;
      r.reset();
      real.call(w);
      s.calls = r.render.calls;
      s.tris = r.render.triangles;
      r.autoReset = true;
      times.push(performance.now());
      n++;
    };
    const t0 = performance.now();
    while (n < 45 && performance.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 30));
    s.url = w.renderer.domElement.toDataURL ? await new Promise((res) => { const cur = w.render; w.render = function () { cur.call(w); w.render = cur; res(w.renderer.domElement.toDataURL("image/jpeg", 0.88)); }; }) : null;
    delete w.render;
    // What's in view, by where it hangs in the scene (WHY=1 prints it).
    const why = {};
    const f = new (Object.getPrototypeOf(w.camera.projectionMatrix).constructor)().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements;
    const inView = (o) => {
      const g = o.geometry;
      if (!g || !o.frustumCulled || !o.isMesh || o.isInstancedMesh) return true;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const p = g.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
      const r = g.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis();
      for (const [i, k] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
        const pl = [0, 1, 2, 3].map((j) => f[j * 4 + 3] + k * f[j * 4 + i]);
        if (pl[0] * p.x + pl[1] * p.y + pl[2] * p.z + pl[3] < -r * Math.hypot(pl[0], pl[1], pl[2])) return false;
      }
      return true;
    };
    const names = new Map();
    for (const [k, v] of Object.entries(w)) { if (v?.isObject3D) names.set(v, k); else if (v?.group?.isObject3D) names.set(v.group, k); }
    for (const [k, v] of Object.entries(w.rooms.areas)) names.set(v, `rooms.${k}`);
    const walk = (o, at) => {
      if (!o.visible) return;
      const here = names.get(o) ?? at;
      if ((o.isMesh || o.isSprite) && inView(o)) {
        const e = (why[here] ??= { n: 0, tris: 0, shadow: 0, merged: 0 });
        e.n++;
        e.tris += ((o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
        if (o.castShadow) e.shadow++;
        if (o.name === "merged") e.merged++;
      }
      for (const x of o.children) walk(x, here);
    };
    walk(w.scene, "scene");
    const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
    return { calls: s.calls, tris: s.tris, p50: gaps[gaps.length >> 1], url: s.url, why };
  }, s);
  if (!info?.url) { console.log(name, "FAILED"); continue; }
  writeFileSync(join(out, `${name}.jpg`), Buffer.from(info.url.split(",")[1], "base64"));
  console.log(name.padEnd(9), String(info.calls).padStart(5), "calls", String(Math.round(info.tris / 1000)).padStart(6), "k tris", info.p50.toFixed(1).padStart(6), "ms");
  if (process.env.WHY) for (const [k, v] of Object.entries(info.why).sort((x, y) => y[1].n - x[1].n)) console.log("   ", k.padEnd(16), String(v.n).padStart(5), "drawn", String(v.merged).padStart(4), "merged", String(v.shadow).padStart(4), "cast", String(Math.round(v.tris / 1000)).padStart(5), "k tris");
}
console.log(errors.length ? `ERRORS:\n${[...new Set(errors)].slice(0, 8).join("\n")}` : "no page errors");
chrome.kill();
process.exit(0);

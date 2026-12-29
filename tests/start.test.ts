import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
// @ts-expect-error plain JavaScript: it runs before anything's installed
import { chooseFolder, needsBuild, needsInstall, parseArgs } from "../scripts/start.mjs";

const put = (root: string, file: string, text = "", at?: number) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
  if (at) utimesSync(join(root, file), at, at);
};
const temp = (t: { after(fn: () => void): void }) => {
  const dir = mkdtempSync(join(tmpdir(), "domain-start-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test("npm start: a folder and flags, in any order", () => {
  assert.deepEqual(parseArgs([]), { demo: false, open: true, folder: null });
  assert.deepEqual(parseArgs(["--demo", "some/where", "--no-open"]), { demo: true, open: false, folder: resolve("some/where") });
});

test("it builds when there's no build, or something's newer than it", (t) => {
  const root = temp(t);
  put(root, "src/a/b.ts", "", 1000);
  assert.equal(needsBuild(root), true);
  put(root, "dist/client/index.html", "", 2000);
  assert.equal(needsBuild(root), true, "half a build");
  put(root, "dist/server/server/index.js", "", 2000);
  assert.equal(needsBuild(root), false);
  put(root, "src/a/b.ts", "", 3000);
  assert.equal(needsBuild(root), true);
});

test("it installs when a library's missing, or the lock file moved on since it last did", (t) => {
  const root = temp(t);
  put(root, "package.json", JSON.stringify({ dependencies: { ws: "1" } }));
  put(root, "package-lock.json", "one");
  assert.equal(needsInstall(root), true);
  for (const d of ["ws", "vite", "typescript"]) put(root, `node_modules/${d}/package.json`, "{}");
  assert.equal(needsInstall(root), false, "installed by hand: left alone");
  put(root, "node_modules/.domain-lock", "an older one");
  assert.equal(needsInstall(root), true);
});

test("workers go to the folder you named, then DOMAIN_CWD, then the last one you picked, then a workspace", (t) => {
  const home = temp(t);
  const [a, b] = ["a", "b"].map((d) => (mkdirSync(join(home, d)), join(home, d)));
  assert.equal(chooseFolder(null, {}, home), join(home, "domain-workspace"));
  put(home, ".domain/prefs.json", JSON.stringify({ project: a }));
  assert.equal(chooseFolder(null, {}, home), a);
  assert.equal(chooseFolder(null, { DOMAIN_CWD: b }, home), b);
  assert.equal(chooseFolder("/named", { DOMAIN_CWD: b }, home), "/named");
  put(home, ".domain/prefs.json", JSON.stringify({ project: join(home, "gone") }));
  assert.equal(chooseFolder(null, {}, home), join(home, "domain-workspace"), "it's been moved or deleted");
});

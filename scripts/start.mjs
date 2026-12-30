// domain, in one step: `npm start` (or double-click "Start domain").
//
//   npm start                     set up whatever's missing, then open the office in your browser
//   npm start -- path/to/project  …with your workers in that folder
//   npm run demo                  …with pretend workers: no AI agent needed, nothing real changes
//   --no-open                     don't open the browser
//
// It installs and builds only when something changed, picks a free port, and
// restarts the office when you pick another folder in it. Only Node's own
// modules here: it runs before anything is installed.
import { execFileSync, fork, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The newest change under these files and folders. */
export function newest(paths) {
  let t = 0;
  for (const p of paths) {
    if (!existsSync(p)) continue;
    const s = statSync(p);
    t = Math.max(t, s.isDirectory() ? newest(readdirSync(p).map((f) => join(p, f))) : s.mtimeMs);
  }
  return t;
}

/** Whether anything it's built from changed since the last build (or there isn't one). */
export function needsBuild(root) {
  const built = [join(root, "dist", "client", "index.html"), join(root, "dist", "server", "server", "index.js")];
  if (!built.every(existsSync)) return true;
  return newest(["src", "package.json", "vite.config.ts", "tsconfig.base.json", "tsconfig.server.json"].map((f) => join(root, f))) > Math.min(...built.map((f) => statSync(f).mtimeMs));
}

const lockHash = (root) => createHash("sha1").update(readFileSync(join(root, "package-lock.json"))).digest("hex");
const stampOf = (root) => join(root, "node_modules", ".domain-lock");

/** Whether the libraries are missing, or not the ones this version asks for. */
export function needsInstall(root) {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  if (![...Object.keys(pkg.dependencies ?? {}), "vite", "typescript"].every((d) => existsSync(join(root, "node_modules", d, "package.json")))) return true;
  try {
    return readFileSync(stampOf(root), "utf8") !== lockHash(root);
  } catch {
    return false; // installed by hand: it's all there, so take it as it is
  }
}

/** The arguments: a folder, --demo, --no-open. */
export function parseArgs(argv) {
  const folder = argv.find((a) => !a.startsWith("-"));
  return { demo: argv.includes("--demo"), open: !argv.includes("--no-open"), folder: folder ? resolve(folder) : null };
}

const isFolder = (p) => typeof p === "string" && existsSync(p) && statSync(p).isDirectory();

/** Where the workers work: the folder you named, else DOMAIN_CWD, else the last one you picked, else a workspace of their own. */
export function chooseFolder(folder, env, home) {
  if (folder) return folder;
  if (isFolder(env.DOMAIN_CWD)) return env.DOMAIN_CWD;
  try {
    const { project } = JSON.parse(readFileSync(env.DOMAIN_PREFS || join(home, ".domain", "prefs.json"), "utf8"));
    if (isFolder(project)) return project;
  } catch {
    /* none picked yet */
  }
  return join(home, "domain-workspace");
}

const has = (cmd) => {
  try {
    execFileSync(cmd, ["--version"], { stdio: "ignore", windowsHide: true });
    return true;
  } catch {
    return false;
  }
};

/** A folder of the office's own, ready for git so each worker can have its own copy. */
function makeWorkspace(dir) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  // (Anything already in it is yours: leave it be.)
  if (existsSync(join(dir, ".git")) || readdirSync(dir).length || !has("git")) return;
  writeFileSync(join(dir, "README.md"), "# My project\n\nBuilt by the team in domain.\n");
  const git = (...a) => execFileSync("git", a, { cwd: dir, stdio: "ignore", windowsHide: true });
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=domain", "-c", "user.email=domain@localhost", "commit", "-q", "-m", "Start the project");
}

function npm(...args) {
  // (npm is a script on Windows, which needs a shell; these arguments are all ours.)
  execFileSync("npm", args, { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" });
}

/** The first free port from this one up. */
async function freePort(from) {
  for (let p = from; p < from + 50; p++) {
    const ok = await new Promise((r) => {
      const s = createServer();
      s.once("error", () => r(false));
      s.listen(p, "127.0.0.1", () => s.close(() => r(true)));
    });
    if (ok) return p;
  }
  throw new Error(`no free port between ${from} and ${from + 49}`);
}

function openBrowser(url) {
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  spawn(cmd, args, { stdio: "ignore", detached: true, windowsHide: true })
    .on("error", () => {})
    .unref();
}

async function main() {
  const say = (s) => console.log(`  ${s}`);
  if (Number(process.versions.node.split(".")[0]) < 20) {
    say(`domain needs Node.js 20 or newer (you have ${process.versions.node}). Get it from https://nodejs.org`);
    process.exit(1);
  }
  let { demo, open, folder } = parseArgs(process.argv.slice(2));
  if (folder && !isFolder(folder)) {
    say(`There's no folder at ${folder}`);
    process.exit(1);
  }
  console.log("\n🏢 domain\n");
  if (needsInstall(ROOT)) {
    say("Getting the libraries it needs (the first time takes a few minutes)…");
    npm("install", "--no-audit", "--no-fund");
    writeFileSync(stampOf(ROOT), lockHash(ROOT));
  }
  if (needsBuild(ROOT)) {
    say("Building the office…");
    npm("run", "build", "--silent");
  }
  if (!has("git")) say("Tip: install git (https://git-scm.com) so each helper can work on its own copy.");

  // (A demo keeps to a folder of its own, away from your projects.)
  const demoDir = join(tmpdir(), "domain-demo");
  const mine = () => chooseFolder(folder, process.env, homedir());
  let cwd = demo && !folder ? demoDir : mine();
  if (cwd !== folder) makeWorkspace(cwd);
  const port = await freePort(Number(process.env.PORT) || 8787);
  const url = `http://localhost:${port}`;
  let child = null;
  let next = null; // the folder to restart on
  let back = null; // …and the one to go back to after a demo
  let opened = false;
  const run = () => {
    next = null;
    child = fork(join(ROOT, "bin", "domain.js"), [], { cwd, env: { ...process.env, PORT: String(port), DOMAIN_CWD: cwd, DOMAIN_LAUNCHER: "1", ...(demo ? { DOMAIN_SIMULATE: "1" } : {}) } });
    child.on("message", (m) => {
      if (m?.t === "ready") {
        say(`Open:    ${url}${demo ? "  (demo: pretend workers)" : ""}`);
        say(`Folder:  ${cwd}`);
        say("Close this window, or press Ctrl+C, to stop.\n");
        if (open && !opened) openBrowser(url);
        opened = true;
      } else if (m?.t === "relaunch" && isFolder(m.path)) {
        next = m.path;
        child.send({ t: "shutdown" });
      } else if (m?.t === "demo") {
        // "Try the demo" (or back to your own work), from inside the office.
        if (!demo) back = cwd;
        demo = m.on === true;
        next = demo ? demoDir : (back ?? mine());
        if (demo) makeWorkspace(demoDir);
        child.send({ t: "shutdown" });
      }
    });
    child.on("exit", (code) => {
      if (!next) process.exit(code ?? 0);
      cwd = next;
      run();
    });
  };
  // Ctrl+C reaches the office too: it closes its terminals, and then this ends with it.
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => child?.connected && child.send({ t: "shutdown" }));
  run();
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(`\n  That didn't work: ${e.message}\n  Fix what's above and start it again.`);
    process.exit(1);
  });
}

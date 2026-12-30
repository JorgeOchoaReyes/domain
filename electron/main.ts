import { app, BrowserWindow, Menu, dialog, session, shell, utilityProcess, type UtilityProcess } from "electron";
import { fileURLToPath } from "node:url";
import { execFile, execFileSync } from "node:child_process";
import { defaultsReader, startMacDictation, type DictateResult } from "./dictation.js";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

/**
 * Electron main process.
 *
 * Starts the embedded domain server (which serves the built client and the
 * WebSocket, and spawns real local terminals for workers) and opens it in a
 * native window. The server only ever listens on 127.0.0.1, so the office is
 * reachable from this machine alone.
 *
 * Workers work in a project folder the app works out on its own (see
 * resolveProject); File → Open project folder… (Ctrl+O) switches to another
 * and restarts the app.
 *
 * In development, set DOMAIN_ELECTRON_URL to the Vite dev server (e.g.
 * http://localhost:5173) to get hot reload; the embedded server still runs so
 * the client can reach the WebSocket on :8787.
 */

// Keep everything local to this machine.
process.env.HOST = "127.0.0.1";

// --- which project the workers work in ---------------------------------------------

/**
 * Shared with the server (src/server/prefs.ts): ~/.domain/prefs.json holds the
 * project to open and your recent ones, so switching projects in the game and
 * in the File menu agree.
 */
interface Prefs {
  project?: string;
  recent?: unknown[];
}

const prefsFile = () => process.env.DOMAIN_PREFS || join(homedir(), ".domain", "prefs.json");

function loadPrefs(): Prefs {
  try {
    return JSON.parse(readFileSync(prefsFile(), "utf8")) as Prefs;
  } catch {
    // Earlier versions kept the project in the app's own folder: carry it over.
    try {
      const old = JSON.parse(readFileSync(join(app.getPath("userData"), "prefs.json"), "utf8")) as Prefs;
      return { project: old.project };
    } catch {
      return {};
    }
  }
}

function savePrefs(p: Prefs): void {
  try {
    mkdirSync(dirname(prefsFile()), { recursive: true });
    writeFileSync(prefsFile(), JSON.stringify(p, null, 2));
  } catch {
    /* best effort */
  }
}

/** Open the office on another project: remember it and restart on it. */
function relaunchOn(path: string): void {
  savePrefs({ ...loadPrefs(), project: path });
  app.relaunch({ args: process.argv.slice(1).filter((a) => a !== "--demo") });
  app.exit(0);
}

/** Started as a demo (pretend workers, a folder of its own): asked for inside the office. */
const inDemo = process.argv.includes("--demo");
if (inDemo) process.env.DOMAIN_SIMULATE = "1";

/** Restart as a demo, or back on your project (which it never forgot). */
function relaunchDemo(on: boolean): void {
  app.relaunch({ args: [...process.argv.slice(1).filter((a) => a !== "--demo"), ...(on ? ["--demo"] : [])] });
  app.exit(0);
}

function isFolder(p: string | undefined): p is string {
  try {
    return !!p && existsSync(p) && statSync(p).isDirectory();
  } catch {
    return false;
  }
}

async function pickProject(): Promise<string | null> {
  const r = await dialog.showOpenDialog({
    title: "Choose your project folder",
    buttonLabel: "Work here",
    message: "Your workers open their terminals in this folder (ideally a git repo).",
    properties: ["openDirectory", "createDirectory"],
  });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
}

/**
 * The folder workers work in, without asking: DOMAIN_CWD if set; else one you
 * chose with File → Open project folder…; else the folder the app was started
 * from (`npm run electron` in your repo); else — an installed app started from
 * a shortcut has no meaningful folder — a workspace of its own in
 * Documents/domain/workspace, made ready for git.
 */
function resolveProject(): string {
  if (inDemo) return ensureWorkspace(join(app.getPath("temp"), "domain-demo"));
  if (isFolder(process.env.DOMAIN_CWD)) return process.env.DOMAIN_CWD;
  const saved = loadPrefs().project;
  if (isFolder(saved)) return saved;
  if (!app.isPackaged && isFolder(process.cwd())) return process.cwd();
  return ensureWorkspace(join(app.getPath("documents"), "domain", "workspace"));
}

/** Make (once) a folder for the workers, as a git repo with a first commit so each can have its own branch. */
function ensureWorkspace(dir: string): string {
  mkdirSync(dir, { recursive: true });
  if (!existsSync(join(dir, ".git"))) {
    try {
      const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore", windowsHide: true });
      if (!existsSync(join(dir, "README.md"))) writeFileSync(join(dir, "README.md"), "# My project\n\nBuilt by the team in domain.\n");
      git("init", "-q");
      git("add", "-A");
      git("-c", "user.name=domain", "-c", "user.email=domain@localhost", "commit", "-q", "-m", "Start the project");
    } catch {
      /* no git: workers still work here, just without their own branches */
    }
  }
  return dir;
}

function buildMenu(project: string): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "File",
        submenu: [
          { label: `Project: ${basename(project)}`, enabled: false },
          {
            label: "Open project folder…",
            accelerator: "CmdOrCtrl+O",
            click: async () => {
              const p = await pickProject();
              if (p && p !== project) relaunchOn(p);
            },
          },
          { label: "Show project folder", click: () => void shell.openPath(project) },
          { type: "separator" },
          { role: "quit" },
        ],
      },
      // macOS: an Edit menu (copy and paste, and the system's own Edit → Start Dictation…).
      ...(process.platform === "darwin" ? [{ role: "editMenu" as const }] : []),
      { role: "viewMenu" },
      { role: "windowMenu" },
    ]),
  );
}

/**
 * The 🎤 button on macOS: start the Mac's dictation in the box that has
 * focus (electron/dictation.ts). Windows voice typing is started by the
 * server itself (src/server/dictate.ts), so this is macOS-only.
 */
function dictate(): Promise<DictateResult> {
  if (process.platform !== "darwin") return Promise.resolve({ ok: false, error: "Use your computer's dictation to talk" });
  BrowserWindow.getAllWindows()[0]?.focus();
  return startMacDictation({
    sendAction: (action) => Menu.sendActionToFirstResponder(action),
    readDefault: defaultsReader(execFile as never),
  });
}

/**
 * On macOS and Linux an app opened from the Dock or a launcher doesn't get
 * your shell's PATH (Homebrew, npm's global folder, nvm…), so the agent CLIs
 * would look missing. Take PATH from your login shell, as a terminal would.
 */
function loadShellPath(): void {
  if (process.platform === "win32") return;
  const shell = process.env.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/bash");
  try {
    const out = execFileSync(shell, ["-ilc", 'printf "__PATH__%s__PATH__" "$PATH"'], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] });
    const path = /__PATH__(.*)__PATH__/s.exec(out)?.[1]?.trim();
    if (path) process.env.PATH = [...new Set([...path.split(":"), ...(process.env.PATH ?? "").split(":")])].filter(Boolean).join(":");
  } catch {
    /* keep the PATH we have */
  }
}

async function createWindow(): Promise<void> {
  loadShellPath();
  // Workers need a folder to work in before the server starts.
  const project = resolveProject();
  process.env.DOMAIN_CWD = project;
  buildMenu(project);
  // The usual port, or any free one if something else has it (another app, a dev server).
  if (!process.env.PORT) process.env.PORT = String(await freePort(8787));

  // In development the office's server is already running (npm run electron:dev starts it):
  // a second one here would race it for the port. Otherwise start ours — and whatever
  // happens, the window opens (with the reason, if the office couldn't start).
  let serverUrl = "";
  let failed = "";
  if (!process.env.DOMAIN_EXTERNAL_SERVER) {
    try {
      serverUrl = await startServer();
    } catch (e) {
      failed = e instanceof Error ? e.message : String(e);
      console.error("The office's server couldn't start:", failed);
    }
  }
  const target = process.env.DOMAIN_ELECTRON_URL || serverUrl;

  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    backgroundColor: "#bfe3ff",
    title: `domain — ${basename(project)}`,
    autoHideMenuBar: true,
    webPreferences: {
      // The page is plain web content talking to the local server over HTTP +
      // WebSocket; it needs no Node access, so keep the renderer sandboxed.
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Keep the project's name in the title (the page would set its own).
  win.on("page-title-updated", (e) => e.preventDefault());

  // Open external links (e.g. GitHub) in the user's real browser, not in-app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) {
      void shell.openExternal(url);
      return { action: "deny" };
    }
    return { action: "allow" };
  });

  // The office is a local page and asks for two things: the microphone (the
  // 🎤 records you, and Whisper on this computer writes it down) and the mouse
  // (clicking the game captures it to steer the view). Nothing else — and only
  // for the office's own page: never the camera, never another site.
  const officeOrigin = (() => {
    try {
      return target ? new URL(target).origin : "";
    } catch {
      return "";
    }
  })();
  const fromOffice = (url: string | undefined) => {
    try {
      return !!url && !!officeOrigin && new URL(url).origin === officeOrigin;
    } catch {
      return false;
    }
  };
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (!fromOffice((details as { requestingUrl?: string }).requestingUrl ?? wc.getURL())) return callback(false);
    if (permission === "pointerLock") return callback(true);
    if (permission === "media") {
      const kinds = (details as { mediaTypes?: string[] }).mediaTypes ?? [];
      return callback(kinds.length > 0 && kinds.every((k) => k === "audio"));
    }
    callback(false);
  });
  // Checks (as opposed to requests) keep Electron's default, except the microphone's.
  session.defaultSession.setPermissionCheckHandler((_wc, permission, requestingOrigin) => (permission === "media" ? fromOffice(requestingOrigin) : true));

  if (!target) {
    dialog.showErrorBox("domain couldn't open the office", `${failed || "The office's server didn't start."}\n\nTry quitting and opening domain again. If it keeps happening, another program may be using its port.`);
    await win.loadURL(WAITING_PAGE).catch(() => {});
    return;
  }
  await openOffice(win, target);
}

/** What the window shows until the office answers: the same card as the page's own loading screen. */
const WAITING_PAGE = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><meta charset="utf-8"><title>domain</title>
<style>html,body{margin:0;height:100%;font-family:"Segoe UI",system-ui,sans-serif;color:#26241f;background:#e9e2d5}
body{display:grid;place-items:center}
.c{text-align:center;padding:34px 46px 30px;background:#fbf8f1;border-top:5px solid #b8502f;box-shadow:0 8px 22px rgba(45,34,18,.2)}h1{margin:6px 0 2px;font-size:40px;font-weight:700}
p{margin:0 0 16px;font-weight:500;color:#756e61}.bar{width:220px;height:5px;margin:0 auto;background:#ddd5c6;overflow:hidden}
.bar span{display:block;width:40%;height:100%;background:#b8502f;animation:s 1.1s ease-in-out infinite}
@keyframes s{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}</style>
<div class="c"><h1>domain</h1><p>Opening the office…</p><div class="bar"><span></span></div></div>`)}`;

/**
 * Load the office into the window — and never leave it blank. The waiting
 * card shows at once; the office loads as soon as it answers (in development
 * the page comes from Vite, which may still be starting, or busy re-bundling
 * after an install). A load that fails later is retried too.
 */
async function openOffice(win: BrowserWindow, target: string): Promise<void> {
  let waiting = false;
  const loadWhenUp = async () => {
    if (waiting) return;
    waiting = true;
    await win.loadURL(WAITING_PAGE).catch(() => {});
    for (let i = 0; i < 240 && !win.isDestroyed(); i++) {
      if (await reachable(target)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    waiting = false;
    if (!win.isDestroyed()) await win.loadURL(target).catch(() => {});
  };
  win.webContents.on("did-fail-load", (_e, code, _desc, url, isMainFrame) => {
    // -3 is a navigation that was superseded (e.g. a reload): nothing to retry.
    if (!isMainFrame || code === -3 || url.startsWith("data:") || win.isDestroyed()) return;
    setTimeout(() => void loadWhenUp(), 1000);
  });
  await loadWhenUp();
}

/** Whether the page's server answers yet. */
async function reachable(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch {
    return false;
  }
}

// --- the office's server -------------------------------------------------------------------

/**
 * The server (every worker's terminal, git, the WebSocket) runs in a
 * background process of its own, so busy terminals or a long git command
 * never hold up this process — which is the one that delivers your keyboard
 * and mouse to the game. It asks this process for the few things only the
 * app can do (the folder picker, restarting on another project) and is told
 * to close up when you quit. If it can't start that way, it runs in here.
 */
let server: UtilityProcess | null = null;

async function startServer(): Promise<string> {
  const entry = fileURLToPath(new URL("../server/server/index.js", import.meta.url));
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = utilityProcess.fork(entry, [], { env: { ...process.env }, serviceName: "domain office", stdio: "inherit" });
      const timer = setTimeout(() => reject(new Error("the office's server didn't start in time")), 30_000);
      child.on("message", (m: { t?: string; url?: string; path?: string; id?: number; on?: boolean }) => {
        if (m.t === "ready" && m.url) {
          clearTimeout(timer);
          resolve(m.url);
        } else if (m.t === "relaunch" && m.path) {
          const path = m.path;
          setTimeout(() => relaunchOn(path), 600);
        } else if (m.t === "demo") {
          setTimeout(() => relaunchDemo(m.on === true), 600);
        } else if (m.t === "pickFolder") {
          void pickProject().then((path) => child.postMessage({ t: "pickedFolder", id: m.id, path }));
        } else if (m.t === "dictate") {
          void dictate().then((r) => child.postMessage({ t: "dictated", id: m.id, ...r }));
        }
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        if (server === child) server = null;
        reject(new Error(`the office's server stopped (code ${code})`));
      });
      server = child;
    });
  } catch (e) {
    console.error("Running the office's server in the app instead:", (e as Error).message);
    server?.kill();
    server = null;
    // In here: the same hooks, as globals.
    Object.assign(globalThis, {
      __domainRelaunch: (path: string) => setTimeout(() => relaunchOn(path), 600),
      __domainDemo: (on: boolean) => setTimeout(() => relaunchDemo(on), 600),
      __domainPickFolder: () => pickProject(),
      __domainDictate: () => dictate(),
    });
    // The specifier is held in a variable so TypeScript does not try to
    // resolve the separately-built server bundle at typecheck time.
    const serverEntry = "../server/server/index.js";
    const { serverReady } = (await import(serverEntry)) as { serverReady: Promise<string> };
    return serverReady;
  }
}

/** `preferred` if nothing's listening on it, else a port the system picks. */
function freePort(preferred: number): Promise<number> {
  const tryPort = (port: number) =>
    new Promise<number | null>((done) => {
      const srv = createServer();
      srv.once("error", () => done(null));
      srv.listen(port, "127.0.0.1", () => {
        const got = (srv.address() as { port: number }).port;
        srv.close(() => done(got));
      });
    });
  return tryPort(preferred).then((p) => p ?? tryPort(0).then((q) => q ?? preferred));
}

// On a computer with two graphics cards, Windows gives the app the weak one (the one the
// screen hangs off), and the office stutters. Ask for the strong one.
app.commandLine.appendSwitch("force_high_performance_gpu");

// One office at a time: opening the app again brings the open window forward.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(createWindow).catch((err: Error) => {
    console.error("Failed to start domain:", err);
    dialog.showErrorBox("domain couldn't start", `${err.message}\n\nIf this keeps happening, run it from a terminal (npm run electron) to see the details.`);
    app.quit();
  });
}

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) void createWindow();
});

// Quitting ends every worker's terminal cleanly (the team is remembered for
// next time): the server is told to close up, and the app waits for it.
let closedUp = false;
app.on("before-quit", (e) => {
  if (closedUp) return;
  const child = server;
  if (!child) {
    closedUp = true;
    try {
      (globalThis as { __domainShutdown?: () => void }).__domainShutdown?.();
    } catch {
      /* quitting anyway */
    }
    return;
  }
  e.preventDefault();
  const done = () => {
    if (closedUp) return;
    closedUp = true;
    app.quit();
  };
  child.once("exit", done);
  child.postMessage({ t: "shutdown" });
  // Don't hang if it doesn't answer.
  setTimeout(() => {
    child.kill();
    done();
  }, 4000);
});

app.on("window-all-closed", () => {
  // Standard macOS behavior: stay alive until Cmd+Q; quit elsewhere.
  if (process.platform !== "darwin") app.quit();
});

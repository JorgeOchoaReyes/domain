/**
 * When the desktop app runs the server in its own background process (an
 * Electron utility process), the few things only the app can do — show the
 * folder picker, restart on another project, start macOS dictation — go to
 * it over this channel, and it tells the server to close up when you quit.
 * `npm start` (scripts/start.mjs) does the restarting part for a browser.
 * Elsewhere (npm run dev) none of this is here and nothing changes.
 */

interface ParentPort {
  postMessage(message: unknown): void;
  on(event: "message", listener: (e: { data: unknown }) => void): void;
}

const port = (process as unknown as { parentPort?: ParentPort }).parentPort ?? null;

/** Whether the server is running inside the desktop app's utility process. */
export const inUtilityProcess = port !== null;

let nextId = 0;
const waiting = new Map<number, (path: string | null) => void>();
const dictating = new Map<number, (r: { ok: boolean; error?: string }) => void>();

/**
 * Set up the app's hooks (picker, relaunch, dictation) before anything reads
 * them, and hear "shutdown" from the app (close up, then exit). Returns a
 * function that tells the app the server is listening.
 */
export function connectToApp(closeUp: () => void): (url: string) => void {
  if (!port) return connectToLauncher(closeUp);
  Object.assign(globalThis, {
    __domainRelaunch: (path: string) => port.postMessage({ t: "relaunch", path }),
    __domainDemo: (on: boolean) => port.postMessage({ t: "demo", on }),
    __domainPickFolder: () =>
      new Promise<string | null>((resolve) => {
        const id = ++nextId;
        waiting.set(id, resolve);
        port.postMessage({ t: "pickFolder", id });
      }),
    // macOS: the app starts dictation itself (electron/dictation.ts). No answer in time: "no".
    __domainDictate: () =>
      new Promise<{ ok: boolean; error?: string }>((resolve) => {
        const id = ++nextId;
        dictating.set(id, resolve);
        setTimeout(() => {
          if (dictating.delete(id)) resolve({ ok: false, error: "Couldn't start dictation — press Fn twice (or 🌐 D)" });
        }, 5000).unref();
        port.postMessage({ t: "dictate", id });
      }),
  });
  port.on("message", (e) => {
    const m = e.data as { t?: string; id?: number; path?: string | null; ok?: boolean; error?: string };
    if (m.t === "pickedFolder" && typeof m.id === "number") {
      waiting.get(m.id)?.(m.path ?? null);
      waiting.delete(m.id);
    } else if (m.t === "dictated" && typeof m.id === "number") {
      dictating.get(m.id)?.({ ok: m.ok === true, ...(m.error ? { error: m.error } : {}) });
      dictating.delete(m.id);
    } else if (m.t === "shutdown") {
      try {
        closeUp();
      } finally {
        // A moment for terminals to finish closing.
        setTimeout(() => process.exit(0), 300);
      }
    }
  });
  return (url) => port.postMessage({ t: "ready", url });
}

/** Started by `npm start`: it restarts the office on another project, and says when to close up. */
function connectToLauncher(closeUp: () => void): (url: string) => void {
  if (process.env.DOMAIN_LAUNCHER !== "1" || !process.send) return () => {};
  Object.assign(globalThis, {
    __domainRelaunch: (path: string) => process.send!({ t: "relaunch", path }),
    __domainDemo: (on: boolean) => process.send!({ t: "demo", on }),
  });
  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    try {
      closeUp();
    } finally {
      setTimeout(() => process.exit(0), 300);
    }
  };
  process.on("message", (m) => (m as { t?: string } | null)?.t === "shutdown" && close());
  // Its window was closed: the office goes with it.
  process.on("disconnect", close);
  return (url) => process.send!({ t: "ready", url });
}

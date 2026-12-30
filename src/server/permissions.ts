import type { ClientMessage } from "../shared/protocol.js";
import type { Role } from "./ctx.js";

/**
 * What a guest on your local network may do. Visitors walk around, watch and
 * read; teammates also run the work — hire, hand out tasks, type into
 * workers' terminals (which run on the host's computer), review and ship.
 * Some things stay with the host whatever the role: your GitHub sign-in and
 * repos, switching or cloning projects, opening the office to the network,
 * and adding or checking MCP servers (which start programs on this computer).
 */

type T = ClientMessage["t"];

/** The host's own terminals (💻 Mine): real shells on this computer. */
export const MINE_MESSAGES: readonly T[] = ["mineGet", "mineOpen", "mineAttach", "mineInput", "mineResize", "mineClose", "mineReveal"];

const VISITOR: ReadonlySet<T> = new Set<T>(["join", "move", "open", "logs", "projectInfo", "ideasGet", "agentsGet", "chatGet", "historyGet", "skillsGet", "lessonsGet", "alumniGet", "voicesGet", "whisperGet", "speechGet", "peopleSend", "podsGet", "demoGet", "arcadeGet", "arcadeScore"]);

const HOST_ONLY: ReadonlySet<T> = new Set<T>([
  "projectOpen",
  "officeDemo",
  "projectClone",
  "repoAdd",
  "repoClose",
  "repoHire",
  "githubSignIn",
  "githubRepos",
  "repoFind",
  "repoCreate",
  "mcpAdopt",
  "lanStart",
  "lanStop",
  "lanDiscover",
  "mcpSave",
  "mcpDelete",
  "mcpCheck",
  "mcpScan",
  "probe",
  "agentInstall",
  "agentUpdate",
  "agentPin",
  "agentsCheck",
  "localCopy",
  "trustWorkers",
  "voicesKey",
  // Presses keys on this computer.
  "dictate",
  // Downloads the voice model onto this computer (teammates' 🎤 still can, by talking).
  "whisperPrepare",
  "speechPrepare",
  // 💻 Mine: your own shells on this computer — not even their output is anyone else's.
  ...MINE_MESSAGES,
]);

export function allowed(role: Role, t: string): boolean {
  if (role === "host") return true;
  if (role === "visitor") return VISITOR.has(t as T);
  return !HOST_ONLY.has(t as T);
}

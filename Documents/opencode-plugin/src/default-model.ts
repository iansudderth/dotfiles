import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export interface ModelRef {
  providerID: string;
  id: string;
}

export const FALLBACK_MODEL: ModelRef = { providerID: "opencode", id: "claude-sonnet-5-5" };

// Where the OpenCode TUI remembers the models you used, most recent first.
// It's the TUI's own state, not a server default, so it may change between releases.
function defaultStateFile(): string {
  const stateHome = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  return join(stateHome, "opencode", "model.json");
}

/** The first entry of `{ "recent": [{ "providerID": ..., "modelID": ... }] }`, if the file has that shape. */
function firstRecentModel(state: unknown): ModelRef | undefined {
  const recent = (state as { recent?: unknown } | null)?.recent;
  if (!Array.isArray(recent)) return undefined;

  const { providerID, modelID } = recent[0] ?? {};
  if (typeof providerID !== "string" || typeof modelID !== "string") return undefined;
  return { providerID, id: modelID };
}

/**
 * The model you last used in the TUI, or `FALLBACK_MODEL` if that
 * can't be read for any reason (missing, unparseable, or an unexpected shape).
 */
export async function getDefaultModel(stateFile = defaultStateFile()): Promise<ModelRef> {
  try {
    return firstRecentModel(JSON.parse(await readFile(stateFile, "utf8"))) ?? FALLBACK_MODEL;
  } catch {
    return FALLBACK_MODEL;
  }
}

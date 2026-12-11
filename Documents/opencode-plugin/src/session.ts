import type { ModelRef } from "./default-model";
import type { Logger } from "./log";

const SESSION_TITLE = "Comment watcher";

/** Settings for new sessions. */
export interface SessionOptions {
  agent?: string;
  model?: ModelRef;
}

/** Reads `agent` and `model` (written `providerID/modelID`) from the plugin's options. */
export function readSessionOptions(options: Readonly<Record<string, unknown>>, log: Logger): SessionOptions {
  const { agent, model } = options;
  const result: SessionOptions = {};

  if (typeof agent === "string") result.agent = agent;

  if (model !== undefined) {
    const [providerID, ...rest] = typeof model === "string" ? model.split("/") : [];
    const id = rest.join("/");
    if (providerID && id) result.model = { providerID, id };
    else log.error('ignoring invalid "model" option, expected "providerID/modelID"', { model });
  }
  return result;
}

// Just the parts of the plugin context that this module uses.
export interface SessionDeps {
  storage: {
    get(key: string): Promise<unknown>;
    set(key: string, value: string): Promise<void>;
  };
  session: {
    get(input: { sessionID: string }): Promise<unknown>;
    create(input: {
      title: string;
      location: { directory: string };
      agent?: string;
      model?: ModelRef;
    }): Promise<{ id: string }>;
  };
  options: SessionOptions;
  /** The model for a new session when the options don't name one. */
  defaultModel(): Promise<ModelRef>;
  log: Logger;
}

/**
 * The project's long-lived session, created on first use.
 *
 * Plugin storage is shared by every project, so the saved ID is keyed by
 * directory. Otherwise one project's prompts would land in another project's session.
 * The model and agent apply only when the session is created, so changing
 * the model in the UI afterwards sticks.
 */
export async function getOrCreateSessionID(
  root: string,
  { storage, session, options, defaultModel, log }: SessionDeps,
): Promise<string> {
  const key = `sessionID:${root}`;

  const stored = await storage.get(key);
  if (typeof stored === "string" && (await sessionExists(session, stored))) return stored;

  // Always name a model: with none, OpenCode may pick a free, rate-limited one.
  const model = options.model ?? (await defaultModel());
  const created = await session.create({ title: SESSION_TITLE, location: { directory: root }, ...options, model });
  await storage.set(key, created.id);
  log.info("created session", { sessionID: created.id, model });
  return created.id;
}

function sessionExists(session: SessionDeps["session"], sessionID: string): Promise<boolean> {
  return session.get({ sessionID }).then(
    () => true,
    () => false,
  );
}

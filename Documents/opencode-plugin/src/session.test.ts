import { FALLBACK_MODEL } from "./default-model";
import type { Logger } from "./log";
import { getOrCreateSessionID, readSessionOptions, type SessionDeps, type SessionOptions } from "./session";

function makeDeps(existing: string[] = [], options: SessionOptions = {}) {
  const store = new Map<string, unknown>();
  const created: { title: string; directory: string; id: string; agent?: string; model?: object }[] = [];
  const log: Logger = { error: jest.fn(), info: jest.fn(), debug: jest.fn() };

  const deps: SessionDeps = {
    storage: {
      get: async (key) => store.get(key),
      set: async (key, value) => void store.set(key, value),
    },
    session: {
      get: async ({ sessionID }) => {
        if (!existing.includes(sessionID)) throw new Error("not found");
      },
      create: async ({ title, location, agent, model }) => {
        const id = `ses_${created.length + 1}`;
        created.push({ title, directory: location.directory, id, ...(agent && { agent }), ...(model && { model }) });
        existing.push(id);
        return { id };
      },
    },
    options,
    defaultModel: async () => FALLBACK_MODEL,
    log,
  };
  return { deps, store, created, log };
}

describe("getOrCreateSessionID", () => {
  it("creates a session in the project's directory", async () => {
    const { deps, created } = makeDeps();

    const id = await getOrCreateSessionID("/proj/a", deps);

    expect(id).toBe("ses_1");
    expect(created).toEqual([
      { title: "Comment watcher", directory: "/proj/a", id: "ses_1", model: FALLBACK_MODEL },
    ]);
  });

  it("reuses the saved session for the same project", async () => {
    const { deps, created } = makeDeps();

    const first = await getOrCreateSessionID("/proj/a", deps);
    const second = await getOrCreateSessionID("/proj/a", deps);

    expect(second).toBe(first);
    expect(created).toHaveLength(1);
  });

  it("gives each project its own session even though storage is shared", async () => {
    const { deps, created } = makeDeps();

    const a = await getOrCreateSessionID("/proj/a", deps);
    const b = await getOrCreateSessionID("/proj/b", deps);

    expect(a).not.toBe(b);
    expect(created.map((session) => session.directory)).toEqual(["/proj/a", "/proj/b"]);
  });

  it("creates a new session when the saved one no longer exists", async () => {
    const { deps, store } = makeDeps();
    store.set("sessionID:/proj/a", "ses_gone");

    expect(await getOrCreateSessionID("/proj/a", deps)).toBe("ses_1");
  });
});

describe("session model", () => {
  it("uses the default model when the options don't name one", async () => {
    const { deps, created } = makeDeps();
    deps.defaultModel = async () => ({ providerID: "anthropic", id: "claude-opus-5-5" });

    await getOrCreateSessionID("/proj/a", deps);

    expect(created[0].model).toEqual({ providerID: "anthropic", id: "claude-opus-5-5" });
  });

  it("prefers the model from the options and doesn't look up a default", async () => {
    const { deps, created } = makeDeps([], { model: { providerID: "openai", id: "gpt" } });
    deps.defaultModel = jest.fn();

    await getOrCreateSessionID("/proj/a", deps);

    expect(created[0].model).toEqual({ providerID: "openai", id: "gpt" });
    expect(deps.defaultModel).not.toHaveBeenCalled();
  });

  it("creates the session with the configured agent and model", async () => {
    const options = { agent: "build", model: { providerID: "opencode", id: "claude-sonnet-5-5" } };
    const { deps, created } = makeDeps([], options);

    await getOrCreateSessionID("/proj/a", deps);

    expect(created[0]).toMatchObject(options);
  });
});

describe("readSessionOptions", () => {
  const log: Logger = { error: jest.fn(), info: jest.fn(), debug: jest.fn() };

  it("returns nothing when no options are set", () => {
    expect(readSessionOptions({}, log)).toEqual({});
  });

  it("splits the model on the first slash", () => {
    expect(readSessionOptions({ agent: "build", model: "openrouter/anthropic/claude-sonnet" }, log)).toEqual({
      agent: "build",
      model: { providerID: "openrouter", id: "anthropic/claude-sonnet" },
    });
  });

  it.each(["claude-sonnet-5-5", "/model", "provider/", 3])("ignores the invalid model %j and logs an error", (model) => {
    expect(readSessionOptions({ model }, log)).toEqual({});
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining("invalid"), { model });
  });
});

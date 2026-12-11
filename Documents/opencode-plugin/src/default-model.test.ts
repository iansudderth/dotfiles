import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FALLBACK_MODEL, getDefaultModel } from "./default-model";

describe("getDefaultModel", () => {
  let dir: string;
  let file: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "comment-watcher-model-"));
    file = join(dir, "model.json");
  });

  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("uses the most recent model from the TUI state", async () => {
    await writeFile(
      file,
      JSON.stringify({
        recent: [
          { providerID: "anthropic", modelID: "claude-opus-5-5" },
          { providerID: "opencode", modelID: "claude-sonnet-5-5" },
        ],
        favorite: [],
      }),
    );

    expect(await getDefaultModel(file)).toEqual({ providerID: "anthropic", id: "claude-opus-5-5" });
  });

  it("falls back when the file doesn't exist", async () => {
    expect(await getDefaultModel(join(dir, "missing.json"))).toEqual(FALLBACK_MODEL);
  });

  it.each([
    ["isn't valid JSON", "{not json"],
    ["isn't an object", "null"],
    ["has no recent list", JSON.stringify({ favorite: [] })],
    ["has an empty recent list", JSON.stringify({ recent: [] })],
    ["has an entry of the wrong shape", JSON.stringify({ recent: [{ providerID: "x" }] })],
    ["has an entry of the wrong type", JSON.stringify({ recent: ["opencode/sonnet"] })],
  ])("falls back when the file %s", async (_name, content) => {
    await writeFile(file, content);

    expect(await getDefaultModel(file)).toEqual(FALLBACK_MODEL);
  });
});

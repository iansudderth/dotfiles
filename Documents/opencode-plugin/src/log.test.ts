import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger, readLogOptions } from "./log";

describe("createLogger", () => {
  let dir: string;
  let file: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "comment-watcher-log-"));
    file = join(dir, "nested", "test.log");
  });

  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("writes a line with level, scope, message and data, creating the directory", async () => {
    createLogger({ file, level: "info" }, "/proj").info("sent prompt", { files: ["a.py"] });

    expect(await readFile(file, "utf8")).toMatch(
      /^\d{4}-\d\d-\d\dT[\d:.]+Z INFO \[\/proj\] sent prompt {"files":\["a.py"\]}\n$/,
    );
  });

  it("drops messages below its level", async () => {
    const log = createLogger({ file, level: "info" }, "/proj");

    log.debug("noisy");
    log.info("kept");
    log.error("also kept");

    const lines = (await readFile(file, "utf8")).trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("ERROR");
  });

  it("writes everything at debug level", async () => {
    createLogger({ file, level: "debug" }, "/proj").debug("noisy");

    expect(await readFile(file, "utf8")).toContain("DEBUG");
  });

  it("doesn't throw when the file can't be written", async () => {
    await writeFile(join(dir, "plain-file"), "");
    const log = createLogger({ file: join(dir, "plain-file", "test.log"), level: "debug" }, "/proj");

    expect(() => log.error("boom")).not.toThrow();
  });

  it("doesn't throw when the data can't be serialised", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    expect(() => createLogger({ file, level: "debug" }, "/proj").error("boom", circular)).not.toThrow();
  });
});

describe("readLogOptions", () => {
  it("uses defaults when nothing is set", () => {
    expect(readLogOptions({})).toEqual({ file: expect.stringContaining("comment-watcher.log"), level: "info" });
  });

  it("reads valid options", () => {
    expect(readLogOptions({ logFile: "/x.log", logLevel: "debug" })).toEqual({ file: "/x.log", level: "debug" });
  });

  it("ignores invalid options", () => {
    expect(readLogOptions({ logFile: 3, logLevel: "loud" })).toEqual({
      file: expect.stringContaining("comment-watcher.log"),
      level: "info",
    });
  });
});

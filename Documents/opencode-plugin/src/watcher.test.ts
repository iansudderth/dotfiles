import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Logger } from "./log";
import { watchDirectory, type Watcher } from "./watcher";

const silentLog: Logger = { error: jest.fn(), info: jest.fn(), debug: jest.fn() };

describe("watchDirectory", () => {
  let root: string;
  let watcher: Watcher | undefined;
  let batches: string[][];

  const start = async () => {
    watcher = await watchDirectory(
      root,
      async (paths) => {
        batches.push(paths);
      },
      silentLog,
    );
  };
  // Long enough for the debounce to fire.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 700));

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "comment-watcher-"));
    batches = [];
  });

  afterEach(async () => {
    watcher?.close();
    await rm(root, { recursive: true, force: true });
  });

  it("reports top-level and nested files as root-relative paths", async () => {
    await mkdir(join(root, "src", "deep"), { recursive: true });
    await start();

    await writeFile(join(root, "top.py"), "x");
    await writeFile(join(root, "src", "deep", "nested.py"), "x");
    await settle();

    expect(batches.flat().sort()).toEqual(expect.arrayContaining(["src/deep/nested.py", "top.py"]));
  });

  it("batches rapid saves of one file into one call", async () => {
    await start();

    await writeFile(join(root, "a.py"), "1");
    await writeFile(join(root, "a.py"), "2");
    await writeFile(join(root, "a.py"), "3");
    await settle();

    expect(batches).toEqual([["a.py"]]);
  });

  it("skips gitignored directories and editor leftovers", async () => {
    await writeFile(join(root, ".gitignore"), "build/\n");
    await mkdir(join(root, "build"));
    await mkdir(join(root, "node_modules"));
    await start();

    await writeFile(join(root, "build", "out.js"), "x");
    await writeFile(join(root, "node_modules", "dep.js"), "x");
    await writeFile(join(root, "a.py.swp"), "x");
    await writeFile(join(root, "kept.py"), "x");
    await settle();

    expect(batches.flat()).toEqual(["kept.py"]);
  });
});

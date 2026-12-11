import { watch, type FSWatcher } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { debounce } from "es-toolkit";
import ignore from "ignore";
import type { Logger } from "./log";

const DEBOUNCE_MS = 300;

// Always ignored, on top of the project's .gitignore. Mostly editor leftovers.
const DEFAULT_IGNORES = [
  ".git",
  "node_modules",
  "*~",
  "*.swp",
  "*.swo",
  ".#*",
  "#*#",
  "*.tmp",
  "*.bak",
  ".DS_Store",
  ".idea/",
  ".vscode/",
];

export interface Watcher {
  close(): void;
}

async function loadIgnore(root: string) {
  const gitignore = await readFile(join(root, ".gitignore"), "utf8").catch(() => "");
  return ignore().add(DEFAULT_IGNORES).add(gitignore);
}

/**
 * Calls `onChanges` with the root-relative paths of changed files, batched
 * so one editor save is one call. Calls never overlap.
 *
 * Watches the top-level files and each non-ignored top-level directory,
 * so ignored trees like `node_modules` are never crawled. A top-level
 * directory created after this starts isn't watched.
 */
export async function watchDirectory(
  root: string,
  onChanges: (paths: string[]) => Promise<void>,
  log: Logger,
): Promise<Watcher> {
  const ignored = await loadIgnore(root);
  const changed = new Set<string>();
  let queue = Promise.resolve();

  const flush = debounce(() => {
    const paths = [...changed];
    changed.clear();
    log.debug("flushing changes", paths);
    queue = queue.then(() => onChanges(paths)).catch((error) => log.error("handling changes failed", { error: String(error) }));
  }, DEBOUNCE_MS);

  const recordChange = (path: string) => {
    const isIgnored = ignored.ignores(path);
    log.debug(isIgnored ? "ignored change" : "change", path);
    if (isIgnored) return;
    changed.add(path);
    flush();
  };

  const entries = await readdir(root, { withFileTypes: true });
  const directories = entries.filter((entry) => entry.isDirectory());
  const watchers: FSWatcher[] = [
    // Top-level files, including new ones. Directories show up here too and
    // are filtered out when the changed paths are read.
    watch(root, (_event, filename) => {
      if (filename) recordChange(filename);
    }),
    ...directories
      .filter((entry) => !ignored.ignores(`${entry.name}/`))
      .map((entry) =>
        watch(join(root, entry.name), { recursive: true }, (_event, filename) => {
          if (filename) recordChange(join(entry.name, filename));
        }),
      ),
  ];

  watchers.forEach((watcher) => watcher.on("error", (error) => log.error("watcher failed", { error: String(error) })));
  log.info("watching", { directories: directories.map((entry) => entry.name) });

  return {
    close() {
      log.info("stopped watching");
      flush.cancel();
      watchers.forEach((watcher) => watcher.close());
    },
  };
}

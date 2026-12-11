import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { Plugin } from "@opencode/plugin";
import { getDefaultModel } from "./default-model";
import { createLogger, readLogOptions } from "./log";
import { buildPrompt } from "./prompt";
import { getOrCreateSessionID, readSessionOptions } from "./session";
import { CommentTracker } from "./tracker";
import { watchDirectory } from "./watcher";

const MAX_FILE_BYTES = 1024 * 1024;

/** The file's text, or undefined if it's gone, unreadable, not a file, too large, or binary. */
async function readText(path: string): Promise<string | undefined> {
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size > MAX_FILE_BYTES) return undefined;

    const content = await readFile(path, "utf8");
    return content.includes("\0") ? undefined : content;
  } catch {
    return undefined;
  }
}

export default Plugin.define({
  id: "comment-watcher",
  async setup(ctx) {
    const root = ctx.location.directory;
    const log = createLogger(readLogOptions(ctx.options), root);
    const sessionOptions = readSessionOptions(ctx.options, log);
    const tracker = new CommentTracker();
    log.info("starting");

    async function handleChanges(paths: string[]) {
      for (const path of paths) {
        const content = await readText(join(root, path));
        log.debug(content === undefined ? "skipped file" : "read file", path);
        tracker.update(path, content);
      }

      const batch = tracker.takeBatch();
      if (!batch) {
        log.debug("no new AI comments");
        return;
      }

      const files = batch.files.map((file) => file.path);
      try {
        const sessionID = await getOrCreateSessionID(root, { storage: ctx.storage, session: ctx.session, options: sessionOptions, defaultModel: getDefaultModel, log });
        // Queued, so a request made while the agent is busy waits its turn.
        await ctx.session.prompt({ sessionID, text: buildPrompt(batch), delivery: "queue" });
        log.info("sent prompt", { sessionID, mode: batch.mode, files });
      } catch (error) {
        log.error("sending prompt failed", { files, error: String(error) });
        tracker.release(batch);
      }
    }

    const watcher = await watchDirectory(root, handleChanges, log).catch((error) => {
      log.error("starting failed", { error: String(error) });
      throw error;
    });

    return () => watcher.close();
  },
});

import { intersection } from "es-toolkit";
import { findAiComments, type AiAction, type AiComment } from "./comments";

export interface FileComments {
  path: string;
  content: string;
  comments: AiComment[];
}

export interface Batch {
  /** "change" if any comment asks for a change, "ask" if they are all questions. */
  mode: AiAction;
  files: FileComments[];
}

interface TrackedFile extends FileComments {
  // Text of the comments already sent. Forgotten once a comment is gone,
  // so writing the same comment again later counts as a new request.
  sent: Set<string>;
}

/**
 * Remembers the AI comments in each file and which of them were already
 * sent, so every batch holds only new work and a comment the model leaves
 * behind can't trigger itself again.
 */
export class CommentTracker {
  private files = new Map<string, TrackedFile>();

  /** Records a file's latest content. Pass `undefined` if the file was deleted. */
  update(path: string, content: string | undefined) {
    const comments = content === undefined ? [] : findAiComments(content);
    if (content === undefined || comments.length === 0) {
      this.files.delete(path);
      return;
    }

    const previouslySent = [...(this.files.get(path)?.sent ?? [])];
    const current = comments.map((comment) => comment.text);
    this.files.set(path, { path, content, comments, sent: new Set(intersection(previouslySent, current)) });
  }

  /**
   * Returns every unsent comment and marks them as sent.
   * Returns undefined if there are none.
   */
  takeBatch(): Batch | undefined {
    const files = [...this.files.values()]
      .map(({ path, content, comments, sent }) => ({
        path,
        content,
        comments: comments.filter((comment) => !sent.has(comment.text)),
      }))
      .filter((file) => file.comments.length > 0);

    if (files.length === 0) return undefined;

    const actions = files.flatMap((file) => file.comments.map((comment) => comment.action));
    const mode = actions.includes("change") ? "change" : "ask";

    this.setSent(files, true);
    return { mode, files };
  }

  /** Marks a batch as unsent again, for when sending it failed. */
  release(batch: Batch) {
    this.setSent(batch.files, false);
  }

  private setSent(files: FileComments[], sent: boolean) {
    for (const file of files) {
      const tracked = this.files.get(file.path);
      if (!tracked) continue;

      for (const comment of file.comments) {
        if (sent) tracked.sent.add(comment.text);
        else tracked.sent.delete(comment.text);
      }
    }
  }
}

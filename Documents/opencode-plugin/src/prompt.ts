import { range, uniq } from "es-toolkit";
import type { Batch, FileComments } from "./tracker";

const CONTEXT_LINES = 3;

const CHANGE_INSTRUCTIONS = `I've written instructions for you in comments in the code, marked with "AI", "@AI", "AI!" or "AI?".
The comments are shown below, marked with █. Follow their instructions and make the requested changes.
Be sure to remove all of these AI comments from the code when you're done.`;

const ASK_INSTRUCTIONS = `I've written questions for you in comments in the code, marked with "AI", "@AI", "AI!" or "AI?".
The comments are shown below, marked with █. Answer my questions and follow any other instructions in them.
Do not change any files.`;

const LINE_NUMBER_NOTE =
  "Line numbers are from when I saved the file and may have shifted. Find each comment by its text.";

/** Shows each comment line (marked with █) with a few lines of context around it. */
function formatFile({ path, content, comments }: FileComments): string {
  const lines = content.split("\n");
  const commentLines = new Set(comments.map((comment) => comment.line));

  const contextLines = comments.flatMap(({ line }) =>
    range(Math.max(1, line - CONTEXT_LINES), Math.min(lines.length, line + CONTEXT_LINES) + 1),
  );
  const visibleLines = uniq(contextLines).sort((a, b) => a - b);

  const formatted = visibleLines.map((line, index) => {
    const gap = index > 0 && line !== visibleLines[index - 1] + 1 ? "⋮\n" : "";
    const marker = commentLines.has(line) ? "█" : "│";
    return `${gap}${marker} ${line}: ${lines[line - 1]}`;
  });

  return `${path}:\n${formatted.join("\n")}`;
}

export function buildPrompt(batch: Batch): string {
  const instructions = batch.mode === "change" ? CHANGE_INSTRUCTIONS : ASK_INSTRUCTIONS;
  return [instructions, LINE_NUMBER_NOTE, ...batch.files.map(formatFile)].join("\n\n");
}

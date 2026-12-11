/**
 * What an AI comment asks for:
 * - "change": `AI`, `AI!`, `@AI` — edit the code
 * - "ask": `AI?`, `@AI?` — answer a question without editing
 */
export type AiAction = "change" | "ask";

export interface AiComment {
  /** 1-based line number. */
  line: number;
  /** The whole comment, from its marker to the end of the line. */
  text: string;
  action: AiAction;
}

// One-liner comment markers, as in Aider: `#`, `//`, `--` and `;`.
const COMMENT_PATTERN = /(?:#+|\/\/+|--|;+)\s*(.*)$/;

// A comment is for the AI if it starts or ends with `AI` or `@AI`,
// optionally followed by `!` or `?`.
const STARTS_WITH_MARKER = /^@?ai(?!\w)([!?]?)/i;
const ENDS_WITH_MARKER = /(?<!\w)@?ai([!?]?)$/i;

/** Reads the action from whichever ends of the comment carry a marker. */
function getAction(body: string): AiAction | undefined {
  const symbols = [STARTS_WITH_MARKER, ENDS_WITH_MARKER]
    .map((marker) => marker.exec(body))
    .filter((match) => match !== null)
    .map((match) => match[1]);

  if (symbols.length === 0) return undefined;
  // `AI? ... AI!` is a change request: `!` wins over `?`.
  return symbols.includes("?") && !symbols.includes("!") ? "ask" : "change";
}

/** Finds every AI comment in a file's content. */
export function findAiComments(content: string): AiComment[] {
  return content.split("\n").flatMap((line, index) => {
    const match = COMMENT_PATTERN.exec(line);
    if (!match) return [];

    const action = getAction(match[1].trim());
    if (!action) return [];

    return [{ line: index + 1, text: match[0].trim(), action }];
  });
}

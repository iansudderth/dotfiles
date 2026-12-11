import { findAiComments } from "./comments";
import { buildPrompt } from "./prompt";
import type { AiAction } from "./comments";
import type { Batch } from "./tracker";

function makeBatch(mode: AiAction, content: string): Batch {
  return { mode, files: [{ path: "src/app.py", content, comments: findAiComments(content) }] };
}

describe("buildPrompt", () => {
  const makeLines = () => Array.from({ length: 20 }, (_, i) => `line${i + 1}`);

  it("marks the comment line and shows three lines of context either side", () => {
    const lines = makeLines();
    lines[9] = "# fix this AI!";

    const prompt = buildPrompt(makeBatch("change", lines.join("\n")));

    expect(prompt).toContain("src/app.py:\n│ 7: line7\n│ 8: line8\n│ 9: line9\n█ 10: # fix this AI!\n│ 11: line11");
    expect(prompt).toContain("│ 13: line13");
    expect(prompt).not.toContain("line6");
    expect(prompt).not.toContain("line14");
  });

  it("separates distant comments with a gap marker", () => {
    const content = makeLines().map((line, i) => (i === 1 || i === 17 ? "# AI" : line)).join("\n");

    expect(buildPrompt(makeBatch("change", content))).toContain("│ 5: line5\n⋮\n│ 15: line15");
  });

  it("clamps the context to the file", () => {
    const prompt = buildPrompt(makeBatch("change", "# AI!\nx = 1"));

    expect(prompt).toContain("src/app.py:\n█ 1: # AI!\n│ 2: x = 1");
  });

  it("asks the model to remove the comments in change mode", () => {
    expect(buildPrompt(makeBatch("change", "# AI!"))).toContain("remove all of these AI comments");
  });

  it("forbids edits in ask mode", () => {
    expect(buildPrompt(makeBatch("ask", "# why AI?"))).toContain("Do not change any files");
  });
});

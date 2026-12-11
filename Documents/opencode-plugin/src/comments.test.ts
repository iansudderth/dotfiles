import { findAiComments } from "./comments";

describe("findAiComments", () => {
  it.each([
    ["# Make a snake game. AI!", "change"],
    ["// Write an engine. AI!", "change"],
    ["-- What does this do? AI?", "ask"],
    ["; lisp comment ai!", "change"],
    ["# AI: refactor this...", "change"],
    ["// ... into a function. AI", "change"],
    ["// ai add factorial", "change"],
    ["// @AI add factorial", "change"],
    ["// @AI! add factorial", "change"],
    ["// add factorial @ai!", "change"],
    ["// @AI? why is this slow", "ask"],
    ["/// doc comment AI!", "change"],
    ["## heading AI?", "ask"],
  ])("reads %j as %s", (line, action) => {
    expect(findAiComments(line)).toEqual([{ line: 1, text: line, action }]);
  });

  it("finds trailing comments and keeps only the comment as text", () => {
    const [comment] = findAiComments("function factorial(n) // Implement this. AI!");

    expect(comment).toEqual({ line: 1, text: "// Implement this. AI!", action: "change" });
  });

  it("lets ! win over ? when both ends carry a marker", () => {
    expect(findAiComments("# AI? is this slow? AI!")[0].action).toBe("change");
  });

  it.each([
    "# just a comment",
    "// said the maid",
    "// the main AIM of this",
    "// AIRPORT code",
    "const ai = 1",
    "ai!",
    "//",
  ])("ignores %j", (line) => {
    expect(findAiComments(line)).toEqual([]);
  });

  it("reports 1-based line numbers across lines", () => {
    const content = ["a = 1", "# first AI", "b = 2", "# second AI!"].join("\n");

    expect(findAiComments(content).map(({ line, action }) => [line, action])).toEqual([
      [2, "change"],
      [4, "change"],
    ]);
  });
});

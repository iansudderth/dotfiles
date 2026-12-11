import { CommentTracker } from "./tracker";

describe("CommentTracker", () => {
  it("returns nothing when no file has AI comments", () => {
    const tracker = new CommentTracker();
    tracker.update("a.py", "x = 1");

    expect(tracker.takeBatch()).toBeUndefined();
  });

  it("includes every file with AI comments", () => {
    const tracker = new CommentTracker();
    tracker.update("a.py", "# first part AI");
    tracker.update("b.py", "# second part AI!");

    const batch = tracker.takeBatch();

    expect(batch?.mode).toBe("change");
    expect(batch?.files.map((file) => file.path)).toEqual(["a.py", "b.py"]);
  });

  it("uses ask mode when there are only questions", () => {
    const tracker = new CommentTracker();
    tracker.update("a.py", "# why? AI?");

    expect(tracker.takeBatch()?.mode).toBe("ask");
  });

  it("prefers change mode when changes and questions are mixed", () => {
    const tracker = new CommentTracker();
    tracker.update("a.py", "# why? AI?\n# fix it AI!");

    expect(tracker.takeBatch()?.mode).toBe("change");
  });

  it("sends each comment once, so queued batches are separate tasks", () => {
    const tracker = new CommentTracker();
    tracker.update("a.py", "# one AI!");
    tracker.takeBatch();

    tracker.update("a.py", "# one AI!\n# two AI!");
    const second = tracker.takeBatch();

    expect(second?.files[0].comments.map((comment) => comment.text)).toEqual(["# two AI!"]);
  });

  it("doesn't re-trigger on a comment the model left in place", () => {
    const tracker = new CommentTracker();
    tracker.update("a.py", "# one AI!");
    tracker.takeBatch();

    tracker.update("a.py", "x = 1\n# one AI!");

    expect(tracker.takeBatch()).toBeUndefined();
  });

  it("treats a comment written again after it was removed as new", () => {
    const tracker = new CommentTracker();
    tracker.update("a.py", "# one AI!");
    tracker.takeBatch();
    tracker.update("a.py", "x = 1");

    tracker.update("a.py", "x = 1\n# one AI!");

    expect(tracker.takeBatch()).toBeDefined();
  });

  it("forgets a deleted file", () => {
    const tracker = new CommentTracker();
    tracker.update("a.py", "# one AI!");
    tracker.update("a.py", undefined);

    expect(tracker.takeBatch()).toBeUndefined();
  });

  it("makes a released batch available again", () => {
    const tracker = new CommentTracker();
    tracker.update("a.py", "# one AI!");
    const batch = tracker.takeBatch()!;

    tracker.release(batch);

    expect(tracker.takeBatch()?.files[0].comments).toHaveLength(1);
  });
});

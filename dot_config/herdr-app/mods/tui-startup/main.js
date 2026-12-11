// Gives every new space (and worktree space) three tabs, in order: neovim, opencode, terminal.
// It draws nothing: a floating block in the layout keeps it running.
import { View, div } from "gpui-kit";
import { spaces, run } from "herdr";

const STORAGE_KEY = "known-spaces";

export default class Startup extends View {
  init() {
    // Spaces seen before are never set up again, even after a restart.
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    this.known = new Set(saved ?? spaces().map(space => space.id));
    this.remember();
  }

  remember() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...this.known]));
  }

  // The space's own first tab becomes the terminal, so it is moved to the end.
  setup(space) {
    const terminalTab = space.tabs[0].id;
    const folder = space.folder ? { folder: space.folder } : {};
    run("tab.new", { space: space.id, name: "nvim", argv: ["nvim"], ...folder });
    run("tab.new", { space: space.id, name: "opencode", argv: ["opencode"], ...folder });
    run("tab.rename", { id: terminalTab, name: "terminal" });
    run("tab.move", { id: terminalTab, index: 3 });
    if (space.active) run("tab.select", { index: 1 });
  }

  render() {
    const fresh = spaces().filter(space => !this.known.has(space.id));
    for (const space of fresh) {
      this.known.add(space.id);
      if (space.tabs.length === 1 && space.tabs[0].panes === 1) this.setup(space);
    }
    if (fresh.length) this.remember();
    return div();
  }
}

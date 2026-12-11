// A lazy file browser for the focused pane's folder; opening a file starts neovim in a new tab.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list, VirtualListScrollHandle, InputState, Input } from "gpui-base";
import { spaces, panes, focused, exec, run, watchFolder, theme, window, nextCommand } from "herdr";

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
const PER_FOLDER = 500, TOTAL = 5000;
const MAX_INDEXED = 50000, MAX_RESULTS = 1000;
// Every file under $1, relative to it: git's list (tracked and untracked, minus ignored) or else find's.
const INDEX_SCRIPT = 'cd "$1" || exit 1; git ls-files -z --cached --others --exclude-standard 2>/dev/null || find . -type f -not -path "./.git/*" -print0';

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows") return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    this.handle = cx.focus_handle(); this.scroll = VirtualListScrollHandle.new();
    this.list = []; this.range = { start: 0, end: 0 }; this.cursor = null; this.gPressed = false;
    // query is null when not searching; allFiles is the index searched (null until loaded).
    this.query = null; this.allFiles = null; this.results = []; this.indexing = false; this.typing = false;
    this.searchInput = InputState.new({ placeholder: "Search file names" });
    this.searchInput.on("change", (_e, cx) => {
      if (this.query === null) return;
      this.query = this.searchInput.value(); this.refilter(); cx.notify();
    });
    this.searchInput.on("submit", (_e, cx) => { this.handle.focus(); cx.notify(); });
    this.searchInput.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.searchInput.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    cx.spawn(async cx => { for (;;) { if (await nextCommand() === "focus") { this.handle.focus(); cx.notify(); } } });
    this.refresh(cx);
    cx.timer.every(10000, cx => this.refresh(cx));
  }

  watch(root, cx) {
    if (this.on || this.watched === root) return;
    this.watched = root;
    const context = this.context;
    cx.spawn(async cx => {
      try { while (this.context === context) { await watchFolder(root); if (this.current(context)) this.refresh(cx); } }
      catch { if (this.context === context) this.watched = null; }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? `${root}/${path}` : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    if (next !== this.context?.key) {
      if (this.context) this.saved.set(this.context.key, { folders: this.folders });
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.marks = {}; this.cursor = null; this.stopSearch(); this.watched = null; this.error = null; this.limited = false;
      this.loading = false;
    }
    if (!cwd || this.loading) return;
    const context = this.context;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        const marks = {};
        if (top?.code === 0) {
          // Writes nothing under .git (index lock, fsmonitor cookie): the folder watch would refresh again.
          const status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd, on }).catch(() => null);
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[`${top.stdout.trim()}/${entry.slice(3)}`] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        }
        if (!this.current(context)) return;
        this.marks = marks; this.error = null; this.watch(cwd, cx);
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally { if (this.context === context) this.loading = false; cx.notify(); }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  // Opens the file in neovim, in a new tab named after the file.
  openFile(path) {
    run("tab.new", { name: path.split("/").pop(), folder: this.root, argv: ["nvim", `${this.root}/${path}`] });
  }

  // The visible tree, top to bottom: one item per row.
  flat(prefix, depth, out) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path);
      out.push({ path, entry, depth, open, parent: prefix, mark: this.marks[`${this.root}/${path}`] });
      if (entry.dir && open) this.flat(path, depth + 1, out);
    }
    return out;
  }

  startSearch(cx) {
    if (this.query === null) { this.query = ""; this.loadIndex(cx); }
    this.searchInput.focus();
    cx.notify();
  }

  // Leaves search mode and shows the tree again.
  stopSearch() {
    this.query = null; this.allFiles = null; this.results = [];
    this.searchInput.set_value("");
  }

  loadIndex(cx) {
    const context = this.context;
    if (!context?.cwd) return;
    this.indexing = true;
    cx.spawn(async cx => {
      try {
        const r = await exec("sh", ["-c", INDEX_SCRIPT, "files", context.cwd], { on: context.on });
        if (r.code !== 0) throw new Error(r.stderr || "Cannot list files");
        if (this.current(context)) {
          this.allFiles = r.stdout.split("\0").filter(Boolean).slice(0, MAX_INDEXED).map(path => path.replace(/^\.\//, ""));
          this.refilter();
        }
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally { if (this.context === context) this.indexing = false; cx.notify(); }
    });
  }

  // Files whose path contains every word of the query, shortest paths first.
  refilter() {
    const words = (this.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    this.results = !words.length || !this.allFiles ? [] : this.allFiles
      .filter(path => words.every(word => path.toLowerCase().includes(word)))
      .sort((a, b) => a.length - b.length)
      .slice(0, MAX_RESULTS)
      .map(path => {
        const slash = path.lastIndexOf("/");
        return { path, entry: { name: path.slice(slash + 1), dir: false }, depth: 0, open: false, parent: "", hint: path.slice(0, Math.max(0, slash)), mark: this.marks[`${this.root}/${path}`] };
      });
    this.cursor = this.results[0]?.path ?? null;
    if (this.results.length) this.scroll.scroll_to_item(0);
  }

  searchStatus() {
    if (this.error) return this.error;
    if (this.indexing) return "Indexing files…";
    if (!this.query?.trim()) return "Type to search file names";
    if (!this.results.length) return "No matches";
    return `${this.results.length}${this.results.length >= MAX_RESULTS ? "+" : ""} matches`;
  }

  row({ path, entry, depth, open, mark, hint }, t) {
    return h_flex().w_full().h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center()
      .when(this.cursor === path, el => el.bg(t.selected))
      .child(entry.dir ? svg(`mods/tui-files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
      .child(svg(`mods/tui-files/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(t.muted))
      .child(div().min_w(0).truncate().when(!hint, el => el.flex_1()).child(entry.name))
      .when(Boolean(hint), el => el.child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(hint)))
      .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark)));
  }

  click(path, cx) {
    const item = this.list.find(other => other.path === path);
    if (!item) return;
    this.cursor = path;
    this.activate(path, item.entry, cx);
    cx.notify();
  }

  activate(path, entry, cx) {
    if (entry.dir) this.toggle(path, cx);
    else this.openFile(path);
  }

  index() {
    return Math.max(0, this.list.findIndex(item => item.path === this.cursor));
  }

  // Moves the cursor, scrolling only when it would leave the screen.
  move(to, cx) {
    if (!this.list.length) return;
    const i = Math.max(0, Math.min(this.list.length - 1, to));
    this.cursor = this.list[i].path;
    if (i < this.range.start || i >= this.range.end - 1) this.scroll.scroll_to_item(i, "center");
    cx.notify();
  }

  // vim-style keys: j/k move, gg/G ends, J/K half a page, l/h open/close, o toggles, / searches.
  onKey(e, cx) {
    if (this.typing) {
      if (e.key === "escape") { this.stopSearch(); this.handle.focus(); }
      else if (e.key === "down") this.move(this.index() + 1, cx);
      else if (e.key === "up") this.move(this.index() - 1, cx);
      else return;
      cx.stop_propagation(); cx.notify();
      return;
    }
    const m = e.modifiers;
    if (m.control || m.alt || m.platform) return;
    const key = m.shift && e.key.length === 1 ? e.key.toUpperCase() : e.key;
    const afterG = this.gPressed;
    this.gPressed = false;
    if (key === "/") { this.startSearch(cx); cx.stop_propagation(); return; }
    const i = this.index(), item = this.list[i], half = Math.max(1, Math.floor((this.range.end - this.range.start) / 2));
    switch (key) {
      case "j": case "down": this.move(i + 1, cx); break;
      case "k": case "up": this.move(i - 1, cx); break;
      case "J": this.move(i + half, cx); break;
      case "K": this.move(i - half, cx); break;
      case "G": this.move(this.list.length - 1, cx); break;
      case "g": if (afterG) this.move(0, cx); else this.gPressed = true; break;
      case "escape": case "q":
        if (this.query === null) return;
        this.stopSearch();
        break;
      case "o": case "enter": case "space": case " ":
        if (item) { this.cursor = item.path; this.activate(item.path, item.entry, cx); }
        break;
      case "l": case "right":
        if (!item) break;
        if (!item.entry.dir) this.openFile(item.path);
        else if (!item.open) this.toggle(item.path, cx);
        else this.move(i + 1, cx);
        break;
      case "h": case "left": {
        if (!item) break;
        if (item.entry.dir && item.open) { this.toggle(item.path, cx); break; }
        const parent = this.list.findIndex(other => other.path === item.parent);
        if (parent >= 0) this.move(parent, cx);
        break;
      }
      default: return;
    }
    cx.stop_propagation();
  }

  render(cx) {
    if (key() !== this.context?.key) this.refresh(cx);
    const t = theme();
    this.list = this.query === null ? this.flat("", 0, []) : this.results;
    if (!this.list.some(item => item.path === this.cursor)) this.cursor = this.list[0]?.path ?? null;
    return v_flex().id("files").size_full().min_h(0).overflow_hidden().bg(t.background).border_1().border_color(this.handle.is_focused() ? t.accent : t.border).text_color(t.foreground).text_size(13)
      .track_focus(this.handle)
      .on_mouse_down("left", () => { if (!this.typing) this.handle.focus(); })
      .on_key_down((e, cx) => this.onKey(e, cx))
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(this.root?.split(/[\\/]/).pop() ?? "")))
      .child(div().flex_none().overflow_hidden().h(this.query === null ? 0 : 36).border_b(this.query === null ? 0 : 1).border_color(t.border)
        .child(h_flex().h(36).px(14).gap(8).items_center().text_size(12)
          .child(div().text_color(t.dim).child("/"))
          .child(div().id("files-search").flex_1().min_w(0).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(Input.new(this.searchInput).h_full().text_size(12).text_color(t.foreground)))))
      .child(div().flex_1().min_h(0).relative()
        .child(v_virtual_list("files-tree", this.list.length, 28, i => this.list[i].path,
          range => { this.range = range; return this.list.slice(range.start, range.end).map(item => this.row(item, t)); }).track_scroll(this.scroll).on_item_click((path, cx) => this.click(path, cx)).absolute().inset_0())
        .child(Scrollbar.vertical("files-tree").viewport_from_layout().absolute().inset_0()))
      .when(this.query !== null, el => el.child(div().px(14).py(6).text_size(11).text_color(t.dim).child(this.searchStatus())))
      .when(this.query === null && (Boolean(this.error) || !this.entries.get("")?.length), el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
      .when(this.query === null && this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")));
  }
}

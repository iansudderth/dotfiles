# opencode-comment-watcher

An OpenCode plugin that watches your project for [Aider-style](https://aider.chat/docs/usage/watch.html) AI comments and sends them to an OpenCode session.

Write a one-line comment (`#`, `//`, `--` or `;`) that starts or ends with `AI` or `@AI`, then save the file:

| Comment | What happens |
| --- | --- |
| `// add error handling AI` | Requests a change. The model makes the edit and removes the comment. |
| `// add error handling AI!` | Same as above. The `!` is optional. |
| `// why is this slow? AI?` | Asks a question. The model answers and doesn't edit files. |

`@AI`, `@AI!` and `@AI?` work the same way, and matching is case-insensitive. Every AI comment is a request, so saving the file sends it. If one batch holds both questions and changes, it's treated as a change request.

## Sessions

All requests go to one session titled "Comment watcher". The plugin saves its ID, so it's reused after a restart. Prompts are sent with `delivery: "queue"`, so you can keep adding `AI!` comments while the agent is busy. Each one is a separate task and runs in order.

Each comment is sent once. If the model leaves a comment in the file, it won't trigger itself again.

## Model and agent

The session is created with a model, chosen in this order:

1. The `model` plugin option, written `providerID/modelID`.
2. The model you last used in the OpenCode TUI, read from `model.json` in OpenCode's state directory (`$XDG_STATE_HOME/opencode`, normally `~/.local/state/opencode`).
3. `opencode/claude-sonnet-5-5`, if that file is missing or can't be read.

Without an explicit model, OpenCode would fall back to its own default, which can be a free, rate-limited one. That is a common source of "inference service is overloaded" errors.

`model.json` is the TUI's own state file, not a documented interface, so it may change between releases. The plugin checks its shape and uses the fallback if it isn't what's expected.

To override the model, or to set an agent, use the plugin options. Both are optional, and an invalid `model` is ignored and logged as an error:

```jsonc
{
  "plugins": [
    {
      "package": "/path/to/opencode-comment-watcher",
      "options": { "model": "opencode/claude-opus-5-5", "agent": "build" }
    }
  ]
}
```

These apply only when the session is created, so a session that already exists keeps its model until you change it in the UI (**Ctrl+X** then **M**). To get a fresh session with the current model, delete the "Comment watcher" session and save a file with an AI comment.

## Logging

The plugin appends to a log file, which is the place to look when a comment doesn't trigger. Each line is tagged with the project directory, since one plugin instance runs per project.

```
2026-11-26T15:01:51.072Z INFO [/home/me/project] sent prompt {"sessionID":"ses_...","mode":"change","files":["a.py"]}
```

| Level | Logs |
| --- | --- |
| `error` | Failures: startup, watching, sending a prompt |
| `info` (default) | Also startup, the watched directories, session creation, and every prompt sent |
| `debug` | Also every file change seen, ignored paths, and files read or skipped |

The log is at `<tmpdir>/opencode/comment-watcher.log` (`/tmp/opencode/comment-watcher.log` on Linux). To change the file or level, add `logLevel` (`error`, `info` or `debug`) or `logFile` to the same `options` object.

The file is never rotated or truncated.

## Install

Add it to `opencode.jsonc`:

```jsonc
{
  "plugins": ["/path/to/opencode-comment-watcher"]
}
```

## Limits

- Respects the root `.gitignore` only. Nested `.gitignore` files are ignored.
- Top-level directories created after startup aren't watched until the plugin reloads.
- Files over 1 MB and binary files are skipped.
- Only one-line comments are recognised, not block comments.

## Development

```sh
npm test
npm run typecheck
```

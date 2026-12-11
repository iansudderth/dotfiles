import { appendFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Most to least important. A logger writes its level and everything above it.
const LEVELS = ["error", "info", "debug"] as const;

export type LogLevel = (typeof LEVELS)[number];

export interface Logger {
  error(message: string, data?: unknown): void;
  info(message: string, data?: unknown): void;
  debug(message: string, data?: unknown): void;
}

export interface LogOptions {
  file: string;
  level: LogLevel;
}

const DEFAULT_OPTIONS: LogOptions = {
  file: join(tmpdir(), "opencode", "comment-watcher.log"),
  level: "info",
};

/** Reads `logFile` and `logLevel` from the plugin's options, falling back to the defaults. */
export function readLogOptions(options: Readonly<Record<string, unknown>>): LogOptions {
  const { logFile, logLevel } = options;
  return {
    file: typeof logFile === "string" ? logFile : DEFAULT_OPTIONS.file,
    level: LEVELS.find((level) => level === logLevel) ?? DEFAULT_OPTIONS.level,
  };
}

/**
 * Appends lines to a file, tagged with `scope` (the project directory) because
 * one plugin instance runs per project but they all share the file.
 * A write that fails is dropped: logging must never break the plugin.
 */
export function createLogger({ file, level }: LogOptions, scope: string): Logger {
  const threshold = LEVELS.indexOf(level);

  try {
    mkdirSync(dirname(file), { recursive: true });
  } catch {
    // Writes below will fail and be dropped too.
  }

  const write = (messageLevel: LogLevel) => (message: string, data?: unknown) => {
    if (LEVELS.indexOf(messageLevel) > threshold) return;

    try {
      const parts = [new Date().toISOString(), messageLevel.toUpperCase(), `[${scope}]`, message];
      if (data !== undefined) parts.push(JSON.stringify(data));
      appendFileSync(file, `${parts.join(" ")}\n`);
    } catch {
      // Dropped, as described above.
    }
  };

  return { error: write("error"), info: write("info"), debug: write("debug") };
}

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every YAML file the Site manager writes into the repo goes through {@link writeYaml}, so it is
 * laid out the way the repo's YAML formatter lays it out (yamlfmt, with `.config/yamlfmt.yaml`,
 * which `mise run format` runs over every YAML file): a file the tool saves passes `mise run format
 * --check` as it is, and a file already in that layout comes back unchanged, so an edit changes
 * only its own lines. yamlfmt is one of the repo's mise tools; it reads the text on stdin.
 *
 * A big file (a record of thousands of pictures) is formatted with {@link writeYamlAsync}, whose
 * formatter runs beside the server instead of holding it until it is done.
 *
 * @module
 */

import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, resolve } from "node:path";

/** The repo's YAML formatter settings. */
const CONFIG = resolve(import.meta.dirname, "../../../../.config/yamlfmt.yaml");

/** How long one file may take to format before the write is refused. */
const WAIT_MS = 10_000;

/** How much text the formatter may give back: a picture record runs to megabytes. */
export const FORMAT_MAX_BYTES = 64 * 1024 * 1024;

/**
 * YAML text laid out as the repo's formatter lays it out.
 *
 * @param name The file's name, for what a refusal says.
 * @param text The YAML.
 * @param wait How long to wait for the formatter, in ms.
 * @param program The formatter to run: yamlfmt, found on PATH as mise puts it there.
 * @throws Error when the formatter refuses the text, isn't there or doesn't answer in time.
 */
export const formatYaml = (
  name: string,
  text: string,
  wait = WAIT_MS,
  program = "yamlfmt",
): string => {
  const run = spawnSync(program, ["-conf", CONFIG, "-"], {
    input: text,
    encoding: "utf8",
    timeout: wait,
    maxBuffer: FORMAT_MAX_BYTES,
  });
  return formatted(basename(name), program, wait, {
    ...run,
    error: run.error as NodeJS.ErrnoException | undefined,
  });
};

/** How a run of the formatter ended: what it printed, and its status, signal or error. */
interface Ran {
  readonly stdout: string;
  readonly stderr: string;
  readonly status: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly error?: NodeJS.ErrnoException | undefined;
}

/** What the formatter gave back, or why it couldn't format the file. */
const formatted = (file: string, program: string, wait: number, run: Ran): string => {
  const code = run.error?.code;
  if (code === "ENOENT")
    throw new Error(`couldn't format ${file}: ${program} isn't installed; run mise install`);
  if (code === "ETIMEDOUT") throw new Error(`formatting ${file} took over ${wait} ms`);
  // A formatter that stops before reading all its input also leaves an EPIPE: its own reason, in
  // its status and first line, or the signal that stopped it, is the one to give.
  if (typeof run.status === "number" && run.status !== 0) {
    const why = run.stderr.trim().split("\n")[0] || `it stopped with ${run.status}`;
    throw new Error(`couldn't format ${file}: ${why}`);
  }
  if (run.error && code !== "EPIPE")
    throw new Error(`couldn't format ${file}: ${run.error.message}`);
  // One stopped from outside (out of memory, or killed) has no status: what it printed is cut off.
  if (run.status !== 0)
    throw new Error(`couldn't format ${file}: it was stopped by ${run.signal ?? "a signal"}`);
  if (run.error) throw new Error(`couldn't format ${file}: ${run.error.message}`);
  return run.stdout;
};

/**
 * YAML text laid out as {@link formatYaml} lays it out, the formatter run beside the server: the
 * server goes on answering while it works.
 */
export const formatYamlAsync = (
  name: string,
  text: string,
  wait = WAIT_MS,
  program = "yamlfmt",
): Promise<string> =>
  new Promise((done) => {
    const child = spawn(program, ["-conf", CONFIG, "-"], { stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let error: NodeJS.ErrnoException | undefined;
    let ended = false;
    const end = (status: number | null, signal: NodeJS.Signals | null): void => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      const run: Ran = {
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
        status,
        signal,
        error,
      };
      done(
        new Promise<string>((ok) => {
          ok(formatted(basename(name), program, wait, run));
        }),
      );
    };
    // Stopped here, it is done: a program it started may hold its output open for longer.
    const stop = (why: NodeJS.ErrnoException): void => {
      error ??= why;
      child.kill("SIGKILL");
      child.stdout.destroy();
      child.stderr.destroy();
      end(null, "SIGKILL");
    };
    const timer = setTimeout(
      () => stop(Object.assign(new Error("timed out"), { code: "ETIMEDOUT" })),
      wait,
    );
    child.stdout.on("data", (b: Buffer) => {
      size += b.length;
      if (size > FORMAT_MAX_BYTES)
        stop(Object.assign(new Error("ENOBUFS: it gave back too much"), { code: "ENOBUFS" }));
      else out.push(b);
    });
    child.stderr.on("data", (b: Buffer) => err.push(b));
    child.stdin.on("error", (e: NodeJS.ErrnoException) => {
      error ??= e;
    });
    child.on("error", (e: NodeJS.ErrnoException) => {
      error ??= e;
      // A program that never started never closes, whatever kept it from starting.
      if (child.pid === undefined) end(null, null);
    });
    child.on("close", end);
    child.stdin.end(text);
  });

/** The end of a file's name while it is being written: the site's loader passes these by. */
export const WRITING = ".writing";

/**
 * Writes a file whole or not at all. The text goes to a file of its own beside it, named for this
 * write alone (two writes of one file never share one), flushed to the disk, then moved over the
 * file in one step: the dev server's watcher never reads a half-written file, and a crash leaves
 * the file as it was. Its folder is made if it isn't there.
 */
export const writeWhole = (file: string, data: string | Uint8Array): void => {
  mkdirSync(dirname(file), { recursive: true });
  const next = `${file}.${process.pid}-${randomUUID()}${WRITING}`;
  try {
    const fd = openSync(next, "w");
    try {
      writeFileSync(fd, data);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(next, file);
  } catch (error) {
    rmSync(next, { force: true });
    throw error;
  }
};

/**
 * Writes a YAML file, laid out by the repo's formatter, whole.
 *
 * @returns The text written.
 */
export const writeYaml = (file: string, text: string): string => {
  const out = formatYaml(file, text);
  writeWhole(file, out);
  return out;
};

/**
 * Writes a YAML file as {@link writeYaml} does, the formatter run beside the server.
 *
 * @returns The text written.
 */
export const writeYamlAsync = async (file: string, text: string): Promise<string> => {
  const out = await formatYamlAsync(file, text);
  writeWhole(file, out);
  return out;
};

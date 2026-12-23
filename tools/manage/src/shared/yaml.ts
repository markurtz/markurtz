// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every YAML file the Site manager writes into the repo goes through {@link writeYaml}, so it is
 * laid out the way the repo's YAML formatter lays it out (yamlfmt, with `.config/yamlfmt.yaml`,
 * which `mise run format` runs over every YAML file): a file the tool saves passes `mise run format
 * --check` as it is, and a file already in that layout comes back unchanged, so an edit changes
 * only its own lines. yamlfmt is one of the repo's mise tools; it reads the text on stdin.
 *
 * @module
 */

import { spawnSync } from "node:child_process";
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
  const file = basename(name);
  const code = (run.error as NodeJS.ErrnoException | undefined)?.code;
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

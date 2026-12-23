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
import { renameSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";

/** The repo's YAML formatter settings. */
const CONFIG = resolve(import.meta.dirname, "../../../../.config/yamlfmt.yaml");

/** How long one file may take to format before the write is refused. */
const WAIT_MS = 10_000;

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
  });
  const file = basename(name);
  const code = (run.error as NodeJS.ErrnoException | undefined)?.code;
  if (code === "ENOENT")
    throw new Error(`couldn't format ${file}: ${program} isn't installed; run mise install`);
  if (code === "ETIMEDOUT") throw new Error(`formatting ${file} took over ${wait} ms`);
  if (run.status !== 0) {
    const why = run.stderr.trim().split("\n")[0] || `it stopped with ${run.status}`;
    throw new Error(`couldn't format ${file}: ${why}`);
  }
  return run.stdout;
};

/** Writes a file whole or not at all: the dev server's watcher never reads a half-written file. */
export const writeWhole = (file: string, text: string): void => {
  const next = `${file}.writing`;
  writeFileSync(next, text);
  renameSync(next, file);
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

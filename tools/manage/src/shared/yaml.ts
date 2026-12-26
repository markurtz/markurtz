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
import { type Printed, ProgramError, run, runNow, type RunOptions } from "./program.ts";

/** The repo's YAML formatter settings. */
const CONFIG = resolve(import.meta.dirname, "../../../../.config/yamlfmt.yaml");

/** How long one file may take to format before the write is refused. */
const WAIT_MS = 10_000;

/** How much text the formatter may give back: a picture record runs to megabytes. */
const FORMAT_MAX_BYTES = 64 * 1024 * 1024;

/** The formatter's arguments: the repo's settings, the text on its input. */
const ARGS = ["-conf", CONFIG, "-"];

/** How the formatter runs on a text. */
const optionsFor = (text: string, wait: number): RunOptions => ({
  input: text,
  timeout: wait,
  most: FORMAT_MAX_BYTES,
});

/** What the formatter gave back; one that left some of the text unread gave back only a part. */
const whole = ({ stdout, unread }: Printed): string => {
  if (unread) throw new Error("it stopped before the end of the file");
  return stdout;
};

/** Why a file couldn't be formatted. */
const refusal = (name: string, wait: number, error: unknown): Error => {
  const file = basename(name);
  const why = error instanceof ProgramError ? error.why : undefined;
  return new Error(
    why === "slow"
      ? `formatting ${file} took over ${wait} ms`
      : `couldn't format ${file}: ${(error as Error).message}${why === "missing" ? "; run mise install" : ""}`,
    { cause: error },
  );
};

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
  try {
    return whole(runNow(program, ARGS, optionsFor(text, wait)));
  } catch (error) {
    throw refusal(name, wait, error);
  }
};

/**
 * YAML text laid out as {@link formatYaml} lays it out, the formatter run beside the server: the
 * server goes on answering while it works.
 */
export const formatYamlAsync = async (
  name: string,
  text: string,
  wait = WAIT_MS,
  program = "yamlfmt",
): Promise<string> => {
  try {
    return whole(await run(program, ARGS, optionsFor(text, wait)));
  } catch (error) {
    throw refusal(name, wait, error);
  }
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

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every YAML file the Site manager writes into the repo goes through {@link writeYaml}, so it is
 * laid out the way the repo's formatter lays it out (oxfmt, with `.config/oxfmtrc.json`): a file
 * the tool saves passes `mise run format --check` as it is. The YAML package writes a long flow
 * list on one line, `{a: 1}` without spaces and its own quotes; oxfmt breaks the list over lines
 * and settles the rest, so its result is what is written.
 *
 * oxfmt's API is async and the tool's writes are not, so it runs in one worker thread that the
 * write waits on; the first call starts it, and it never keeps the process alive.
 *
 * @module
 */

import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import {
  type MessagePort,
  MessageChannel,
  receiveMessageOnPort,
  Worker,
} from "node:worker_threads";

/** The repo's formatter settings. */
const CONFIG = resolve(import.meta.dirname, "../../../../.config/oxfmtrc.json");

/** How long one file may take to format before the write is refused. */
const WAIT_MS = 10_000;

/** What the worker runs: format each text it is sent, and wake the caller. */
const FORMATTER = `
const { workerData } = require("node:worker_threads");
const { port, flag, module, options } = workerData;
const ready = import(module);
port.on("message", async ({ name, text }) => {
  try {
    const { format } = await ready;
    const out = await format(name, text, options);
    port.postMessage(out.errors?.length ? { error: String(out.errors[0]?.message ?? "unknown") } : { code: out.code });
  } catch (error) {
    port.postMessage({ error: String(error?.message ?? error) });
  }
  Atomics.store(flag, 0, 1);
  Atomics.notify(flag, 0);
});
`;

interface Formatter {
  readonly port: MessagePort;
  readonly flag: Int32Array;
}

let formatter: Formatter | undefined;

/** The formatter's options: the repo's own, without the file list it ignores. */
const optionsOf = (): Record<string, unknown> => {
  const { ignorePatterns: _, ...options } = JSON.parse(readFileSync(CONFIG, "utf8")) as Record<
    string,
    unknown
  >;
  return options;
};

const start = (): Formatter => {
  const { port1, port2 } = new MessageChannel();
  const flag = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(FORMATTER, {
    eval: true,
    workerData: { port: port2, flag, module: import.meta.resolve("oxfmt"), options: optionsOf() },
    transferList: [port2],
  });
  worker.unref();
  port1.unref();
  return { port: port1, flag };
};

/**
 * The formatter's answer, once its flag says it is sent: a message from another thread can reach
 * this port a moment after the flag, so it is looked for again until the call's wait is up.
 */
const answerOn = (port: MessagePort, flag: Int32Array, until: number): unknown => {
  for (;;) {
    const got = receiveMessageOnPort(port);
    if (got || Date.now() >= until) return got?.message;
    /* v8 ignore next -- only when the message trails its flag, a moment's race on a busy machine */
    Atomics.wait(flag, 0, 1, 1);
  }
};

/**
 * YAML text laid out as the repo's formatter lays it out.
 *
 * @param name The file's name, which tells the formatter it is YAML.
 * @param text The YAML.
 * @param wait How long to wait for the formatter, in ms.
 * @throws Error when the formatter refuses the text or doesn't answer in time.
 */
export const formatYaml = (name: string, text: string, wait = WAIT_MS): string => {
  formatter ??= start();
  const { port, flag } = formatter;
  Atomics.store(flag, 0, 0);
  port.postMessage({ name: basename(name), text });
  // One wait in all: for the signal, then for the answer that may trail it.
  const until = Date.now() + wait;
  if (Atomics.wait(flag, 0, 0, wait) === "timed-out") {
    // Its answer would come to the next call: that one starts a formatter of its own.
    formatter = undefined;
    throw new Error(`formatting ${basename(name)} took over ${wait} ms`);
  }
  const answer = answerOn(port, flag, until) as
    | { code: string; error?: undefined }
    | { error: string }
    | undefined;
  if (!answer || answer.error !== undefined)
    throw new Error(`couldn't format ${basename(name)}: ${answer?.error ?? "no answer"}`);
  return answer.code;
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

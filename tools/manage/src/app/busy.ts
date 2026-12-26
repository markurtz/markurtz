// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A port already taken when `manage` starts: by an earlier launch of the app, which it offers to
 * stop unless it is writing into photo files, or by another program, which it names with the flag
 * to start elsewhere. Either way it says so in a line or two, never with a stack trace.
 *
 * @module
 */

import { execFile } from "node:child_process";
import { createServer } from "node:net";
import { createInterface } from "node:readline/promises";
import { BASE } from "../site/integration.ts";
import { writingElsewhere } from "./history/log.ts";
import { MANAGE_HEADER } from "./server.ts";

/** Who holds a port: nobody, an earlier launch of the Site manager, or some other program. */
export type Holder = "free" | "manage" | "other";

/**
 * What an older launch's server says to a browser with no key. A launch now says who it is by a
 * header, so its words can change; the words are still read for a launch from before that.
 */
const MANAGE_ANSWER = /Site manager/;

/** How long an earlier launch has to answer the keyless call, in ms. */
export const ANSWER_MS = 2000;

/** Whether the port takes a listener on 127.0.0.1. */
export const isFree = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const probe = createServer();
    probe.once("error", () => done(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => done(true)));
  });

/** Who holds the port: an earlier launch answers a keyless call with its own words. */
export const holderOf = async (
  port: number,
  free: (port: number) => Promise<boolean> = isFree,
  get: typeof fetch = fetch,
): Promise<Holder> => {
  if (await free(port)) return "free";
  try {
    // A program that takes the call and never answers is another program, not a wait.
    const answer = await get(`http://127.0.0.1:${port}${BASE}/`, {
      redirect: "manual",
      signal: AbortSignal.timeout(ANSWER_MS),
    });
    if (answer.headers.get(MANAGE_HEADER) !== null) return "manage";
    return MANAGE_ANSWER.test(await answer.text()) ? "manage" : "other";
  } catch {
    return "other";
  }
};

/** The process ids listening on the port at 127.0.0.1, from lsof; none where lsof can't tell. */
export const listenersOn = (port: number): Promise<number[]> =>
  new Promise((done) => {
    execFile("lsof", ["-nP", `-iTCP@127.0.0.1:${port}`, "-sTCP:LISTEN", "-t"], (_error, out) =>
      done(
        String(out)
          .split("\n")
          .map(Number)
          .filter((pid) => Number.isInteger(pid) && pid > 0),
      ),
    );
  });

/** The words for a taken port, with a free one to start on instead. */
export const busyWords = (port: number, holder: Exclude<Holder, "free">, next: number): string =>
  holder === "manage"
    ? `The Site manager is already running on port ${port}. Its open tab still works, or stop it with Ctrl-C where it started.`
    : `Port ${port} is in use. Start on another port: manage --port ${next}`;

/** How many ports after a taken one are tried for a free one to name. */
const NEXT_TRIES = 20;

/** The first free port after this one, of the next few; the next one when none is. */
export const nextFree = async (
  port: number,
  free: (port: number) => Promise<boolean>,
): Promise<number> => {
  const from = async (p: number, left: number): Promise<number | undefined> => {
    if (left === 0 || p > 65_535) return undefined;
    return (await free(p)) ? p : from(p + 1, left - 1);
  };
  return (await from(port + 1, NEXT_TRIES)) ?? Math.min(port + 1, 65_535);
};

/** What freeing a port needs from the machine, so tests can stand in for it. */
export interface Machine {
  readonly holder: (port: number) => Promise<Holder>;
  /** Whether someone at a terminal can answer. */
  readonly asking: boolean;
  readonly ask: (question: string) => Promise<string>;
  readonly listeners: (port: number) => Promise<number[]>;
  /** Whether an earlier launch is writing into photo files: it is never stopped partway. */
  readonly writing: () => boolean;
  readonly kill: (pid: number) => void;
  readonly free: (port: number) => Promise<boolean>;
  readonly wait: (ms: number) => Promise<void>;
  readonly say: (line: string) => void;
}

/** The words for an earlier launch that is writing into photo files. */
export const WRITING_WORDS = (port: number): string =>
  `The Site manager on port ${port} is writing into photo files. Let it finish, then run manage again.`;

/** How long an earlier launch has to stop, in steps of a tenth of a second. */
const STOP_STEPS = 50;

/** Whether the port frees within the steps, looking once a tenth of a second. */
const freed = async (port: number, machine: Machine, steps: number): Promise<boolean> => {
  if (await machine.free(port)) return true;
  if (steps <= 1) return false;
  await machine.wait(100);
  return freed(port, machine, steps - 1);
};

/**
 * Makes sure the port is free to start on: an earlier launch of the app is stopped when the
 * person says so at the terminal.
 *
 * @returns Whether the app can start; when not, the reason has been said.
 */
export const claimPort = async (port: number, machine: Machine): Promise<boolean> => {
  const holder = await machine.holder(port);
  if (holder === "free") return true;
  if (holder === "other" || !machine.asking) {
    machine.say(busyWords(port, holder, await nextFree(port, machine.free)));
    return false;
  }
  // Stopped mid-write, files would be left half done: it finishes first.
  const writing = (): boolean => {
    if (!machine.writing()) return false;
    machine.say(WRITING_WORDS(port));
    return true;
  };
  if (writing()) return false;
  const answer = await machine.ask(
    `The Site manager is already running on port ${port}. Stop it and start again here? [y/N] `,
  );
  if (!/^y(es)?$/i.test(answer.trim())) {
    machine.say("Left it running. Its open tab still works.");
    return false;
  }
  if (writing()) return false;
  const pids = await machine.listeners(port);
  for (const pid of pids) {
    try {
      machine.kill(pid);
    } catch {
      // Gone already, or not ours to stop: the wait below says which.
    }
  }
  // With nothing found to stop there is nothing to wait for: the port is asked once.
  if (await freed(port, machine, pids.length ? STOP_STEPS : 1)) {
    machine.say("Stopped the earlier one.");
    return true;
  }
  machine.say(`Couldn't stop it. Stop it with Ctrl-C where it started, then run manage again.`);
  return false;
};

/* v8 ignore start -- the real terminal and processes; claimPort is tested with stand-ins */
/** This machine: its terminal, lsof and signals, and the local settings its writes are kept beside. */
export const thisMachine = (localFile: string): Machine => ({
  holder: (port) => holderOf(port),
  asking: process.stdin.isTTY === true && process.stdout.isTTY === true,
  ask: async (question) => {
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return await terminal.question(question);
    } finally {
      terminal.close();
    }
  },
  listeners: listenersOn,
  writing: () => writingElsewhere(localFile),
  kill: (pid) => process.kill(pid, "SIGTERM"),
  free: isFree,
  wait: (ms) => new Promise((done) => setTimeout(done, ms)),
  say: (line) => console.log(line),
});
/* v8 ignore stop */

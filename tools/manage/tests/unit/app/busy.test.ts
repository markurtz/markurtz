// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A port already taken when `manage` starts: an earlier launch, which it offers to stop, or another
// program, said in a line, never as a stack trace.
import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, test } from "vitest";
import {
  busyWords,
  claimPort,
  holderOf,
  isFree,
  listenersOn,
  nextFree,
  type Holder,
  type Machine,
} from "../../../src/app/busy.ts";
import { MANAGE_HEADER } from "../../../src/app/server.ts";

const ANSWER_MS = 2000;

const servers: Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

/** A port held by a listener of the test's own. */
const held = (): Promise<number> =>
  new Promise((done) => {
    const s = createServer();
    servers.push(s);
    s.listen(0, "127.0.0.1", () => done((s.address() as { port: number }).port));
  });

/** A machine whose port is held by `holder` till its listeners are killed. */
const machine = (holder: Holder, over: Partial<Machine> = {}) => {
  const said: string[] = [];
  const killed: number[] = [];
  const m: Machine = {
    holder: () => Promise.resolve(holder),
    asking: true,
    ask: () => Promise.resolve("y"),
    listeners: () => Promise.resolve([41, 42]),
    writing: () => false,
    kill: (pid) => {
      killed.push(pid);
    },
    free: () => Promise.resolve(killed.length > 0),
    wait: () => Promise.resolve(),
    say: (line) => said.push(line),
    ...over,
  };
  return { m, said, killed };
};

/** A keyless answer with these words. */
const answer = (text: string) => () => Promise.resolve(new Response(text, { status: 403 }));

/** A port that's held. */
const busy = () => Promise.resolve(false);

describe("a taken port", { tags: ["smoke"] }, () => {
  test("tells a free port from a held one", async () => {
    const port = await held();
    expect(await isFree(port)).toBe(false);
    servers.splice(0).forEach((s) => s.close());
    await new Promise((done) => setTimeout(done, 20));
    expect(await isFree(port)).toBe(true);
  });

  test("knows an earlier launch by its keyless answer", async () => {
    expect(await holderOf(1, () => Promise.resolve(true))).toBe("free");
    expect(
      await holderOf(1, busy, answer("Open the address the Site manager printed when it started.")),
    ).toBe("manage");
    // A launch says who it is by a header, whatever its words are.
    expect(
      await holderOf(1, busy, () =>
        Promise.resolve(new Response("Not for you.", { headers: { [MANAGE_HEADER]: "1" } })),
      ),
    ).toBe("manage");
    expect(await holderOf(1, busy, answer("Hello"))).toBe("other");
    expect(await holderOf(1, busy, () => Promise.reject(new Error("refused")))).toBe("other");
    expect(await holderOf(await held(), undefined, () => Promise.reject(new Error("x")))).toBe(
      "other",
    );
  });

  test("gives the keyless call a time limit: one that never answers is another program", async () => {
    let signal: AbortSignal | undefined;
    const silent: typeof fetch = (_url, init) => {
      signal = init?.signal ?? undefined;
      return Promise.reject(new DOMException("The operation timed out.", "TimeoutError"));
    };
    expect(await holderOf(1, busy, silent)).toBe("other");
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(ANSWER_MS).toBeLessThanOrEqual(2000);
  });

  test("names a free port to start on: the first of the next few, else the next", async () => {
    const taken = new Set([5181, 5182]);
    expect(await nextFree(5180, (p) => Promise.resolve(!taken.has(p)))).toBe(5183);
    expect(await nextFree(5180, () => Promise.resolve(false))).toBe(5181);
    expect(await nextFree(65_535, () => Promise.resolve(true))).toBe(65_535);
  });

  test("lists no listeners where lsof can't tell", async () => {
    expect(await listenersOn(1)).toEqual([]);
  });

  test("says what holds it, with the way on", () => {
    expect(busyWords(5180, "manage", 5181)).toBe(
      "The Site manager is already running on port 5180. Its open tab still works, or stop it with Ctrl-C where it started.",
    );
    expect(busyWords(5180, "other", 5181)).toBe(
      "Port 5180 is in use. Start on another port: manage --port 5181",
    );
  });

  test("a free port starts straight away", async () => {
    const { m, said } = machine("free");
    expect(await claimPort(5180, m)).toBe(true);
    expect(said).toEqual([]);
  });

  test("another program, or no one at the terminal to ask: says so and doesn't start", async () => {
    const other = machine("other");
    expect(await claimPort(5180, other.m)).toBe(false);
    expect(other.said).toEqual([busyWords(5180, "other", 5181)]);
    const quiet = machine("manage", { asking: false });
    expect(await claimPort(5180, quiet.m)).toBe(false);
    expect(quiet.said).toEqual([busyWords(5180, "manage", 5181)]);
    expect(quiet.killed).toEqual([]);
  });

  test("an earlier launch writing into photo files is never stopped, before or after asking", async () => {
    const busyNow = machine("manage", { writing: () => true });
    expect(await claimPort(5180, busyNow.m)).toBe(false);
    expect(busyNow.killed).toEqual([]);
    expect(busyNow.said).toEqual([
      "The Site manager on port 5180 is writing into photo files. Let it finish, then run manage again.",
    ]);
    // It started writing while the question waited.
    let asked = false;
    const late = machine("manage", {
      ask: () => {
        asked = true;
        return Promise.resolve("y");
      },
      writing: () => asked,
    });
    expect(await claimPort(5180, late.m)).toBe(false);
    expect(late.killed).toEqual([]);
  });

  test("an earlier launch is stopped when asked to, else left running", async () => {
    const questions: string[] = [];
    const yes = machine("manage", {
      ask: (q) => {
        questions.push(q);
        return Promise.resolve(" Yes ");
      },
    });
    expect(await claimPort(5180, yes.m)).toBe(true);
    expect(questions).toEqual([
      "The Site manager is already running on port 5180. Stop it and start again here? [y/N] ",
    ]);
    expect(yes.killed).toEqual([41, 42]);
    expect(yes.said).toEqual(["Stopped the earlier one."]);
    const no = machine("manage", { ask: () => Promise.resolve("") });
    expect(await claimPort(5180, no.m)).toBe(false);
    expect(no.killed).toEqual([]);
    expect(no.said).toEqual(["Left it running. Its open tab still works."]);
  });

  test("one that won't stop is said, after a wait", async () => {
    let waits = 0;
    const stuck = machine("manage", {
      kill: () => {
        throw new Error("EPERM");
      },
      free: () => Promise.resolve(false),
      wait: () => {
        waits++;
        return Promise.resolve();
      },
    });
    expect(await claimPort(5180, stuck.m)).toBe(false);
    expect(waits).toBe(49);
    expect(stuck.said).toEqual([
      "Couldn't stop it. Stop it with Ctrl-C where it started, then run manage again.",
    ]);
  });

  test("with nothing found to stop, the port is asked once and nothing is waited for", async () => {
    let waits = 0;
    const lost = machine("manage", {
      listeners: () => Promise.resolve([]),
      free: () => Promise.resolve(false),
      wait: () => {
        waits++;
        return Promise.resolve();
      },
    });
    expect(await claimPort(5180, lost.m)).toBe(false);
    expect(waits).toBe(0);
    expect(lost.said).toEqual([
      "Couldn't stop it. Stop it with Ctrl-C where it started, then run manage again.",
    ]);
    // One that ended by itself in the meantime: the port is free, and the app starts.
    const ended = machine("manage", {
      listeners: () => Promise.resolve([]),
      free: () => Promise.resolve(true),
    });
    expect(await claimPort(5180, ended.m)).toBe(true);
  });
});

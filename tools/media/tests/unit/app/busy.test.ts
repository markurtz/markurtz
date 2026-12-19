// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A port already taken when `media` starts: an earlier launch, which it offers to stop, or another
// program, said in a line, never as a stack trace.
import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, test } from "vitest";
import {
  busyWords,
  claimPort,
  holderOf,
  isFree,
  listenersOn,
  type Holder,
  type Machine,
} from "../../../src/app/busy.ts";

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
      await holderOf(1, busy, answer("Open the address the media app printed when it started.")),
    ).toBe("media");
    expect(await holderOf(1, busy, answer("Hello"))).toBe("other");
    expect(await holderOf(1, busy, () => Promise.reject(new Error("refused")))).toBe("other");
    expect(await holderOf(await held(), undefined, () => Promise.reject(new Error("x")))).toBe(
      "other",
    );
  });

  test("lists no listeners where lsof can't tell", async () => {
    expect(await listenersOn(1)).toEqual([]);
  });

  test("says what holds it, with the way on", () => {
    expect(busyWords(5180, "media")).toBe(
      "The media app is already running on port 5180. Its open tab still works, or stop it with Ctrl-C where it started.",
    );
    expect(busyWords(5180, "other")).toBe(
      "Port 5180 is in use. Start on another port: media --port 5181",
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
    expect(other.said).toEqual([busyWords(5180, "other")]);
    const quiet = machine("media", { asking: false });
    expect(await claimPort(5180, quiet.m)).toBe(false);
    expect(quiet.said).toEqual([busyWords(5180, "media")]);
    expect(quiet.killed).toEqual([]);
  });

  test("an earlier launch is stopped when asked to, else left running", async () => {
    const questions: string[] = [];
    const yes = machine("media", {
      ask: (q) => {
        questions.push(q);
        return Promise.resolve(" Yes ");
      },
    });
    expect(await claimPort(5180, yes.m)).toBe(true);
    expect(questions).toEqual([
      "The media app is already running on port 5180. Stop it and start again here? [y/N] ",
    ]);
    expect(yes.killed).toEqual([41, 42]);
    expect(yes.said).toEqual(["Stopped the earlier one."]);
    const no = machine("media", { ask: () => Promise.resolve("") });
    expect(await claimPort(5180, no.m)).toBe(false);
    expect(no.killed).toEqual([]);
    expect(no.said).toEqual(["Left it running. Its open tab still works."]);
  });

  test("one that won't stop is said, after a wait", async () => {
    let waits = 0;
    const stuck = machine("media", {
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
      "Couldn't stop it. Stop it with Ctrl-C where it started, then run media again.",
    ]);
  });
});

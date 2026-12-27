// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A port already taken when `manage` starts: an earlier launch, which it offers to stop, or another
// program, said in a line, never as a stack trace.
import { createServer, type Server } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { claimPort, type Holder, type Machine, thisMachine } from "../../../src/app/busy.ts";
import { MANAGE_HEADER } from "../../../src/app/server.ts";
import { scratch } from "../../helpers/media.ts";
import { fakeProgram } from "../../helpers/program.ts";

const servers: Server[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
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

/** This machine, with no writes going on. */
const here = (): Machine => thisMachine(join(scratch(), "settings.yaml"));

/** Answers the keyless call to a held port. */
const answering = async (answer: () => Promise<Response>): Promise<Holder> => {
  vi.spyOn(globalThis, "fetch").mockImplementation(answer);
  return here().holder(await held());
};

describe("this machine", { tags: ["smoke"] }, () => {
  test("tells a free port from a held one", async () => {
    const port = await held();
    expect(await here().free(port)).toBe(false);
    await new Promise((done) => servers.splice(0)[0]?.close(done));
    expect(await here().free(port)).toBe(true);
    expect(await here().holder(port)).toBe("free");
  });

  test("knows an earlier launch by its keyless answer", async () => {
    const says = (text: string, headers: Record<string, string> = {}) =>
      answering(async () => new Response(text, { status: 403, headers }));
    expect(await says("Open the address the Site manager printed when it started.")).toBe("manage");
    // A launch says who it is by a header, whatever its words are.
    expect(await says("Not for you.", { [MANAGE_HEADER]: "1" })).toBe("manage");
    expect(await says("Hello")).toBe("other");
    expect(await answering(() => Promise.reject(new Error("refused")))).toBe("other");
  });

  test("gives the keyless call two seconds: one that never answers is another program", async () => {
    const limit = vi.spyOn(AbortSignal, "timeout");
    const late = new DOMException("The operation timed out.", "TimeoutError");
    expect(await answering(() => Promise.reject(late))).toBe("other");
    expect(limit).toHaveBeenCalledExactlyOnceWith(2000);
    expect(vi.mocked(fetch).mock.calls[0]?.[1]?.signal).toBe(limit.mock.results[0]?.value);
  });

  test("lists who listens on a port, and none where lsof can't tell", async () => {
    fakeProgram("lsof", "printf '41\\n42\\nnot a number\\n'");
    expect(await here().listeners(5180)).toEqual([41, 42]);
    fakeProgram("lsof", "exit 1");
    expect(await here().listeners(5180)).toEqual([]);
  });

  test("says its lines, waits, stops a process, and knows of no write going on", async () => {
    const said = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const kill = vi.spyOn(process, "kill").mockReturnValue(true);
    const m = here();
    m.say("Hello");
    m.kill(41);
    await m.wait(1);
    expect(said).toHaveBeenCalledExactlyOnceWith("Hello");
    expect(kill).toHaveBeenCalledExactlyOnceWith(41, "SIGTERM");
    expect(m.writing()).toBe(false);
  });
});

const named = async (port: number, free: (p: number) => boolean) => {
  const { m, said } = machine("other", { free: (p) => Promise.resolve(free(p)) });
  expect(await claimPort(port, m)).toBe(false);
  return said;
};

describe("a taken port", { tags: ["smoke"] }, () => {
  test("names a free port to start on: the first of the next few, else the next", async () => {
    expect(await named(5180, (p) => ![5181, 5182].includes(p))).toEqual([
      "Port 5180 is in use. Start on another port: manage --port 5183",
    ]);
    expect(await named(5180, () => false)).toEqual([
      "Port 5180 is in use. Start on another port: manage --port 5181",
    ]);
    expect(await named(65_535, () => true)).toEqual([
      "Port 65535 is in use. Start on another port: manage --port 65535",
    ]);
  });

  test("a free port starts straight away", async () => {
    const { m, said } = machine("free");
    expect(await claimPort(5180, m)).toBe(true);
    expect(said).toEqual([]);
  });

  test("another program, or no one at the terminal to ask: says so and doesn't start", async () => {
    const other = machine("other");
    expect(await claimPort(5180, other.m)).toBe(false);
    expect(other.said).toEqual(["Port 5180 is in use. Start on another port: manage --port 5181"]);
    const quiet = machine("manage", { asking: false });
    expect(await claimPort(5180, quiet.m)).toBe(false);
    expect(quiet.said).toEqual([
      "The Site manager is already running on port 5180. Its open tab still works, or stop it with Ctrl-C where it started.",
    ]);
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

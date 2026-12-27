// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// How the Site manager runs other programs: Stop, time limits, and the words of a failure.
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ProgramError, programOf, run, runBytes, runNow } from "../../../src/shared/program.ts";
import { scratch } from "../../helpers/media.ts";

/** A shell script to run as a program, by its path. */
const script = (name: string, body: string): string => {
  const file = join(scratch(), name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
};

/** Whether a process is still there. */
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

afterEach(() => vi.unstubAllEnvs());

describe("a program run beside the server", { tags: ["smoke"] }, () => {
  test("gives back what it printed, from its input, folder and environment", async () => {
    const dir = scratch();
    const say = script("say", 'cat; pwd; printf "%s" "$WORD" >&2');
    const env = { ...process.env, WORD: "told" };
    expect(await run(say, [], { input: "in\n", cwd: dir, env })).toEqual({
      stdout: `in\n${dir}\n`,
      stderr: "told",
      unread: false,
    });
    const raw = script("raw", "printf '\\377\\000'");
    expect([...(await runBytes(raw, [])).stdout]).toEqual([0xff, 0]);
  });

  test("a Stop ends the program itself, not only the wait for it", async () => {
    const pidFile = join(scratch(), "pid");
    const slow = script("slow", `echo $$ > ${pidFile}\nexec sleep 60`);
    const stop = new AbortController();
    const running = run(slow, [], { signal: stop.signal });
    await vi.waitFor(() =>
      expect(existsSync(pidFile) && readFileSync(pidFile, "utf8")).toBeTruthy(),
    );
    const pid = Number(readFileSync(pidFile, "utf8"));
    expect(alive(pid)).toBe(true);
    stop.abort();
    await expect(running).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(alive(pid)).toBe(false));
  });
});

describe("a program that fails", { tags: ["sanity"] }, () => {
  test("says why the same way, whether the server waits for it or not", async () => {
    const cases: [string, object, object][] = [
      ["no-such-program", {}, { why: "missing", message: "no-such-program isn't installed" }],
      [
        script("fails", "echo 'no such file' >&2; echo more >&2; exit 3"),
        {},
        { why: "failed", code: 3, message: "no such file" },
      ],
      [script("mute", "exit 4"), {}, { why: "failed", code: 4, message: "mute stopped with 4" }],
      [
        script("dies", "kill -9 $$"),
        {},
        { why: "failed", code: undefined, message: "dies was stopped by SIGKILL" },
      ],
      [
        script("sleeps", "exec sleep 5"),
        { timeout: 50 },
        { why: "slow", message: "sleeps took over 50 ms" },
      ],
      [script("talks", "yes"), { most: 1000 }, { why: "long", message: "talks printed too much" }],
    ];
    for (const [program, options, failure] of cases) {
      // oxlint-disable-next-line no-await-in-loop -- one program after another
      const beside: unknown = await run(program, [], options).catch((error: unknown) => error);
      expect(beside).toBeInstanceOf(ProgramError);
      expect(beside).toMatchObject(failure);
      let waited: unknown;
      try {
        runNow(program, [], options);
      } catch (error) {
        waited = error;
      }
      expect(waited).toBeInstanceOf(ProgramError);
      expect(waited).toMatchObject(failure);
    }
  });

  test("one that ends before it has read its input is said by how it ended, and nothing is thrown", async () => {
    const loud: unknown[] = [];
    const hear = (error: unknown): void => void loud.push(error);
    process.on("uncaughtException", hear);
    try {
      // More than the pipe holds, so the rest is written to a closed input.
      const quits = script("quits", "exit 3");
      await expect(run(quits, [], { input: "x".repeat(4_000_000) })).rejects.toThrow(
        "quits stopped with 3",
      );
      await new Promise((later) => setTimeout(later, 200));
    } finally {
      process.off("uncaughtException", hear);
    }
    expect(loud).toEqual([]);
  });

  test("one that can't start for another reason says what the system said", async () => {
    const locked = join(scratch(), "locked");
    writeFileSync(locked, "#!/bin/sh\n", { mode: 0o644 });
    await expect(run(locked, [])).rejects.toMatchObject({
      why: "failed",
      message: expect.stringContaining("EACCES") as string,
    });
  });
});

describe("programOf", { tags: ["smoke"] }, () => {
  test("a variable names another copy of a tool", () => {
    vi.stubEnv("MANAGE_FFMPEG", undefined);
    expect(programOf("ffmpeg")).toBe("ffmpeg");
    vi.stubEnv("MANAGE_FFMPEG", "/opt/ffmpeg");
    expect(programOf("ffmpeg")).toBe("/opt/ffmpeg");
  });
});

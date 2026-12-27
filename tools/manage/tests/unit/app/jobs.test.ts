// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The app's jobs: the tray, each job's news, and stopping one.
import { describe, expect, test, vi } from "vitest";
import { Jobs, type News } from "../../../src/app/jobs.ts";
import { InputError, type Job } from "../../../src/shared/job.ts";

const KEEP_FINISHED = 20;

/** Waits a turn, so a job started can begin. */
const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

/** A job that runs until it is stopped. */
const waits = (job: Job): Promise<never> =>
  new Promise((_done, fail) => {
    job.signal?.addEventListener("abort", () => fail(job.signal?.reason as Error));
  });

describe("jobs", { tags: ["smoke"] }, () => {
  test("tell their progress and end, with what each job starts from", async () => {
    const mode = { dev: false };
    const jobs = new Jobs(() => ({ dev: mode.dev }));
    const heard: News[] = [];
    const stop = jobs.listen((n) => heard.push(n));
    let seen: Job | undefined;
    mode.dev = true;
    const result = await jobs.run("Reading", async (job) => {
      seen = job;
      job.progress?.(1, 2, "a");
      return 7;
    });
    expect(result).toBe(7);
    expect(seen?.dev).toBe(true);
    expect(heard.map((n) => n.type === "job" && [n.job.state, n.job.done, n.job.label])).toEqual([
      ["running", 0, ""],
      ["running", 1, "a"],
      ["done", 1, ""],
    ]);
    stop();
    jobs.tell({ type: "changed", folder: "/x" });
    expect(heard).toHaveLength(3);
    expect(jobs.list()).toMatchObject([{ id: 1, title: "Reading", state: "done" }]);
  });

  test("fail with their reason, and stop when asked or when the caller goes", async () => {
    const jobs = new Jobs();
    await expect(
      jobs.run("Broken", async () => {
        throw new Error("no exiftool");
      }),
    ).rejects.toThrow("no exiftool");
    expect(jobs.list()[0]).toMatchObject({ state: "failed", label: "no exiftool" });

    const running = jobs.run("Long", waits);
    await tick();
    jobs.stop(2);
    await expect(running).rejects.toThrow("stopped");
    expect(jobs.list()[0]).toMatchObject({ id: 2, state: "stopped" });
    expect(() => jobs.stop(2)).toThrow(InputError);

    const caller = new AbortController();
    const asked = jobs.run("Asked", waits, caller.signal);
    caller.abort(new Error("gone"));
    await expect(asked).rejects.toThrow("gone");
    expect(jobs.list()[0]).toMatchObject({ id: 3, state: "stopped" });
  });

  test("are timed from start to end by the clock given", async () => {
    let now = 1000;
    const jobs = new Jobs(undefined, () => now);
    const heard: News[] = [];
    jobs.listen((n) => heard.push(n));
    await jobs.run("Timed", async () => {
      now = 4000;
    });
    expect(heard.map((n) => n.type === "job" && [n.job.started, n.job.ended])).toEqual([
      [1000, undefined],
      [1000, 4000],
    ]);
    await expect(
      jobs.run("Broken", async () => {
        now = 9000;
        throw new Error("no");
      }),
    ).rejects.toThrow("no");
    expect(jobs.list()[0]).toMatchObject({ started: 4000, ended: 9000 });
  });

  test("keep only the newest finished jobs", async () => {
    const jobs = new Jobs();
    for (let i = 0; i < KEEP_FINISHED + 3; i += 1)
      // oxlint-disable-next-line no-await-in-loop -- one after another, as the tray fills
      await jobs.run(`Job ${i}`, async () => i);
    const list = jobs.list();
    expect(list).toHaveLength(KEEP_FINISHED);
    expect(list[0]?.title).toBe(`Job ${KEEP_FINISHED + 2}`);
  });

  test("a caller that has already gone stops the job at once, and is no longer heard after it", async () => {
    const jobs = new Jobs();
    const gone = AbortSignal.abort(new Error("the page closed"));
    await expect(
      jobs.run(
        "Reading",
        async (job) => {
          job.signal?.throwIfAborted();
          return 1;
        },
        gone,
      ),
    ).rejects.toThrow("the page closed");
    expect(jobs.list()).toMatchObject([{ state: "stopped" }]);
    const caller = new AbortController();
    const dropped = vi.spyOn(caller.signal, "removeEventListener");
    expect(await jobs.run("Quick", async () => 1, caller.signal)).toBe(1);
    expect(dropped).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  test("a listener that breaks keeps the news from no one else", () => {
    const jobs = new Jobs();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const heard: News[] = [];
    jobs.listen(() => {
      throw new Error("the page has gone");
    });
    jobs.listen((n) => heard.push(n));
    jobs.tell({ type: "changed", folder: "/x" });
    expect(heard).toEqual([{ type: "changed", folder: "/x" }]);
    expect(warn).toHaveBeenCalledWith("a listener could not take the news: the page has gone");
    warn.mockRestore();
  });
});

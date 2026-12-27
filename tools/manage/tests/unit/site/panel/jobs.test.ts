// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The running jobs at the panel's foot, over a stand-in event stream: a job shows a second in,
// with how far it has got and Stop, and goes once it ends; the whole list is read on each connect.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { JobView } from "../../../../src/app/jobs.ts";
import { addJobs } from "../../../../src/site/panel/jobs.tsx";
import { footOf } from "../../../../src/site/panel/registry.ts";

const READ_AGAIN_MS = 2000;

/** The jobs' part of the foot, as the frame draws it. */
const JobsPart = (): ReactElement | null => {
  const [first] = footOf();
  return first ? createElement(first.Part) : null;
};

/** A job as the tool tells it. */
const job = (id: number, more: Partial<JobView> = {}): JobView => ({
  id,
  title: `Job ${id}`,
  state: "running",
  done: 0,
  total: 0,
  label: "",
  started: 0,
  ...more,
});

/** The stand-in event stream the part opens. */
class Stream {
  static last: Stream | undefined;
  readonly url: string;
  closed = false;
  private readonly heard = new Map<string, ((e: { data?: string }) => void)[]>();
  constructor(url: string) {
    this.url = url;
    Stream.last = this;
  }
  addEventListener(type: string, listener: (e: { data?: string }) => void): void {
    this.heard.set(type, [...(this.heard.get(type) ?? []), listener]);
  }
  close(): void {
    this.closed = true;
  }
  /** Sends an event to the part. */
  send(type: string, data?: unknown): void {
    for (const l of this.heard.get(type) ?? [])
      l(data === undefined ? {} : { data: JSON.stringify(data) });
  }
}

let listed: JobView[] = [];
let calls: string[] = [];
let stopFails = false;

beforeEach(() => {
  addJobs();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(10_000);
  listed = [];
  calls = [];
  stopFails = false;
  vi.stubGlobal("EventSource", Stream);
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (url.endsWith("/stop") && stopFails)
      return Response.json({ error: "job 3 isn't running" }, { status: 400 });
    if (url === "/_manage/api/jobs") return Response.json(listed);
    return Response.json({ stopped: true });
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Stream.last = undefined;
});

/** Lets the part's reads come back. */
const settle = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

describe("the jobs shown", { tags: ["smoke"] }, () => {
  test("those running a second or more, oldest first; how far each has got", async () => {
    listed = [
      job(2, { started: 9_000, done: 1200, total: 3400, label: "a.jpg" }),
      job(1, { started: 8_000 }),
      job(3, { started: 9_500 }),
      job(4, { state: "done" }),
    ];
    render(createElement(JobsPart));
    act(() => Stream.last?.send("open"));
    await settle();
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector(".job-name")?.textContent)).toEqual([
      "Job 1",
      "Job 2",
    ]);
    expect(rows.map((row) => row.querySelector(".job-far")?.textContent)).toEqual([
      "Working",
      "1,200 of 3,400 · a.jpg",
    ]);
  });

  test("sits first in the foot", () => {
    expect(footOf()[0]?.id).toBe("jobs");
  });
});

describe("the foot's jobs", { tags: ["sanity"] }, () => {
  test("read on connect, kept up by events, shown a second in, and stopped", async () => {
    listed = [
      job(1, { title: "Sync antarctica", started: 8_000, done: 3, total: 10, label: "a.jpg" }),
      job(9, { state: "done" }),
    ];
    render(createElement(JobsPart));
    expect(Stream.last?.url).toBe("/_manage/api/events");
    // Nothing runs yet: the part draws nothing.
    expect(screen.queryByRole("region", { name: "Running now" })).toBeNull();
    act(() => Stream.last?.send("open"));
    await settle();
    expect(screen.getByText("Sync antarctica")).toBeTruthy();
    expect(screen.getByText("3 of 10 · a.jpg")).toBeTruthy();
    const bar = screen.getByRole("progressbar", { name: "How far Sync antarctica has got" });
    expect(bar.getAttribute("value")).toBe("3");
    // A new job shows once it has run a second.
    act(() =>
      Stream.last?.send("job", { type: "job", job: job(2, { title: "Stage", started: 10_000 }) }),
    );
    expect(screen.queryByText("Stage")).toBeNull();
    act(() => {
      vi.setSystemTime(11_000);
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText("Stage")).toBeTruthy();
    expect(screen.getByText("Working")).toBeTruthy();
    // No total, no bar.
    expect(screen.getAllByRole("progressbar")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Stop Stage" }));
    await settle();
    expect(calls).toContain("POST /_manage/api/jobs/2/stop");
    // Its end, told, takes it away.
    act(() => Stream.last?.send("job", { type: "job", job: job(2, { state: "stopped" }) }));
    expect(screen.queryByText("Stage")).toBeNull();
    stopFails = true;
    fireEvent.click(screen.getByRole("button", { name: "Stop Sync antarctica" }));
    expect((await screen.findByRole("alert")).textContent).toBe("job 3 isn't running");
    // The refusal goes with its job.
    act(() => Stream.last?.send("job", { type: "job", job: job(1, { state: "done" }) }));
    expect(screen.queryByRole("alert")).toBeNull();
    cleanup();
    expect(Stream.last?.closed).toBe(true);
  });

  test("news that came while the list was read isn't written over by the list", async () => {
    let answer: ((res: Response) => void) | undefined;
    vi.stubGlobal(
      "fetch",
      () =>
        new Promise<Response>((yes) => {
          answer = yes;
        }),
    );
    render(createElement(JobsPart));
    act(() => Stream.last?.send("open"));
    // While the list is on its way: one job ends, another moves on, a third starts.
    act(() => {
      Stream.last?.send("job", { job: job(1, { state: "done", started: 1_000 }) });
      Stream.last?.send("job", { job: job(2, { started: 1_000, done: 5, total: 9 }) });
      Stream.last?.send("job", { job: job(3, { started: 1_000 }) });
    });
    await act(async () =>
      answer?.(
        Response.json([
          job(1, { started: 1_000 }),
          job(2, { started: 1_000, done: 2, total: 9 }),
          job(4, { started: 1_000 }),
        ]),
      ),
    );
    await settle();
    expect(screen.queryByText("Job 1")).toBeNull();
    expect(screen.getByText("5 of 9")).toBeTruthy();
    expect(screen.getByText("Job 3")).toBeTruthy();
    // A job already a second in shows as the list comes, with no wait for the clock.
    expect(screen.getByText("Job 4")).toBeTruthy();
  });

  test("a list refused is asked for again; Stop pressed twice asks once", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    });
    vi.setSystemTime(10_000);
    listed = [job(7, { started: 1_000 })];
    let refuse = true;
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) =>
      url === "/_manage/api/jobs" && refuse
        ? Response.json({ error: "too many" }, { status: 429 })
        : real(url, init),
    );
    render(createElement(JobsPart));
    act(() => Stream.last?.send("open"));
    await settle();
    expect(screen.queryByText("Job 7")).toBeNull();
    refuse = false;
    await act(async () => vi.advanceTimersByTime(READ_AGAIN_MS));
    await settle();
    expect(screen.getByText("Job 7")).toBeTruthy();
    const stop = screen.getByRole("button", { name: "Stop Job 7" });
    fireEvent.click(stop);
    fireEvent.click(stop);
    await settle();
    expect(calls.filter((c) => c === "POST /_manage/api/jobs/7/stop")).toHaveLength(1);
    // Answered, it can be asked again.
    fireEvent.click(stop);
    await settle();
    expect(calls.filter((c) => c === "POST /_manage/api/jobs/7/stop")).toHaveLength(2);
    // A refusal that comes after the part has gone says nothing.
    stopFails = true;
    fireEvent.click(stop);
    cleanup();
    await settle();
  });

  test("a list that answers after the part has gone, or after a newer ask, is let go", async () => {
    const answers: { yes: (res: Response) => void; no: (e: Error) => void }[] = [];
    vi.stubGlobal(
      "fetch",
      () =>
        new Promise<Response>((yes, no) => {
          answers.push({ yes, no });
        }),
    );
    render(createElement(JobsPart));
    // Two connects in a row: the first ask is dropped for the second.
    act(() => Stream.last?.send("open"));
    act(() => Stream.last?.send("open"));
    await act(async () => answers[0]?.yes(Response.json([job(1, { started: 1_000 })])));
    await settle();
    expect(screen.queryByText("Job 1")).toBeNull();
    await act(async () => answers[1]?.yes(Response.json([job(2, { started: 1_000 })])));
    await settle();
    expect(screen.getByText("Job 2")).toBeTruthy();
    // One refused after the part has gone asks nothing more.
    act(() => Stream.last?.send("open"));
    cleanup();
    await act(async () => answers[2]?.no(new Error("gone")));
    await settle();
    expect(answers).toHaveLength(3);
  });

  test("a list that can't be read leaves what was heard; no stream, no jobs", async () => {
    render(createElement(JobsPart));
    vi.stubGlobal("fetch", async () => Response.json({ error: "down" }, { status: 500 }));
    act(() => Stream.last?.send("job", { type: "job", job: job(5, { started: 1_000 }) }));
    act(() => Stream.last?.send("open"));
    await settle();
    expect(screen.getByText("Job 5")).toBeTruthy();
    cleanup();
    vi.stubGlobal("EventSource", undefined);
    Stream.last = undefined;
    render(createElement(JobsPart));
    expect(Stream.last).toBeUndefined();
    expect(document.body.textContent).toBe("");
  });
});

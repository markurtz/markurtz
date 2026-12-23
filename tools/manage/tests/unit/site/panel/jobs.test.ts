// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The running jobs at the panel's foot, over a stand-in event stream: a job shows a second in,
// with how far it has got and Stop, and goes once it ends; the whole list is read on each connect.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { JobView } from "../../../../src/app/jobs.ts";
import {
  addJobs,
  howFar,
  JobsPart,
  SHOW_AFTER,
  showing,
} from "../../../../src/site/panel/jobs.tsx";
import { footOf } from "../../../../src/site/panel/registry.ts";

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
  test("those running a second or more, oldest first; how far each has got", () => {
    const jobs = [
      job(2, { started: 9_000 }),
      job(1, { started: 8_000 }),
      job(3, { started: 9_500 }),
    ];
    expect(showing(jobs, 10_000).map((j) => j.id)).toEqual([1, 2]);
    expect(showing([job(4, { state: "done" })], 99_999)).toEqual([]);
    expect(SHOW_AFTER).toBe(1000);
    expect(howFar(job(1))).toBe("Working");
    expect(howFar(job(1, { done: 1200, total: 3400, label: "a.jpg" }))).toBe(
      "1,200 of 3,400 · a.jpg",
    );
  });

  test("sits first in the foot", () => {
    addJobs();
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
      vi.advanceTimersByTime(SHOW_AFTER);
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

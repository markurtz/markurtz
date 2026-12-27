// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The tool's news over a stand-in event stream: one stream however many parts listen, closed
// with the last; and a page's pictures read again, once things pause, when a library folder
// changes, so a new file shows without a reload.
import { act, cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { hearNews } from "../../../../src/site/panel/news.ts";
import { usePictures } from "../../../../src/site/panel/pictures/model.ts";

const NEWS_SETTLE_MS = 500;

/** The stand-in event streams the panel opens. */
class Stream {
  static made: Stream[] = [];
  readonly url: string;
  closed = false;
  private readonly heard = new Map<string, ((e: { data?: string }) => void)[]>();
  constructor(url: string) {
    this.url = url;
    Stream.made.push(this);
  }
  addEventListener(type: string, listener: (e: { data?: string }) => void): void {
    this.heard.set(type, [...(this.heard.get(type) ?? []), listener]);
  }
  close(): void {
    this.closed = true;
  }
  /** Sends an event to the panel. */
  send(type: string, data?: unknown): void {
    for (const l of this.heard.get(type) ?? [])
      l(data === undefined ? {} : { data: JSON.stringify(data) });
  }
  /** Sends an event with its data as text, as it came. */
  raw(type: string, data: string): void {
    for (const l of this.heard.get(type) ?? []) l({ data });
  }
}

let reads = 0;

beforeEach(() => {
  Stream.made = [];
  reads = 0;
  vi.stubGlobal("EventSource", Stream);
  vi.stubGlobal("fetch", async () => {
    reads += 1;
    return Response.json({ album: "a", pictures: Array.from({ length: reads }, () => ({})) });
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("news", { tags: ["smoke"] }, () => {
  test("one stream for every part, closed once none listens", () => {
    const jobs = vi.fn<(data: unknown) => void>();
    const opens = vi.fn<(data: unknown) => void>();
    const stopJobs = hearNews("job", jobs);
    const stopOpens = hearNews("open", opens);
    expect(Stream.made).toHaveLength(1);
    const [stream] = Stream.made;
    expect(stream?.url).toBe("/_manage/api/events");
    stream?.send("job", { job: { id: 1 } });
    stream?.send("open");
    expect(jobs).toHaveBeenCalledWith({ job: { id: 1 } });
    expect(opens).toHaveBeenCalledWith(undefined);
    stopJobs();
    expect(stream?.closed).toBe(false);
    stopOpens();
    expect(stream?.closed).toBe(true);
    // The next part to listen opens a new one.
    const stop = hearNews("changed", () => undefined);
    expect(Stream.made).toHaveLength(2);
    stop();
  });

  test("a part that listens once the stream is open is told so; news that can't be read is dropped", async () => {
    const first = vi.fn<(data: unknown) => void>();
    const stopFirst = hearNews("open", first);
    const [stream] = Stream.made;
    stream?.send("open");
    expect(first).toHaveBeenCalledTimes(1);
    // The stream says open no more, so a later part hears it at once.
    const late = vi.fn<(data: unknown) => void>();
    const stopLate = hearNews("open", late);
    const gone = vi.fn<(data: unknown) => void>();
    hearNews("open", gone)();
    await Promise.resolve();
    expect(late).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(gone).not.toHaveBeenCalled();
    expect(first).toHaveBeenCalledTimes(1);
    // While it reconnects, a new part waits for the open to come.
    stream?.send("error");
    const waits = vi.fn<(data: unknown) => void>();
    const stopWaits = hearNews("open", waits);
    await Promise.resolve();
    expect(waits).not.toHaveBeenCalled();
    stream?.send("open");
    expect(waits).toHaveBeenCalledTimes(1);
    // A piece of news cut short stops no one hearing the next.
    const jobs = vi.fn<(data: unknown) => void>();
    const stopJobs = hearNews("job", jobs);
    stream?.raw("job", '{"job":');
    stream?.send("job", { job: { id: 2 } });
    expect(jobs).toHaveBeenCalledExactlyOnceWith({ job: { id: 2 } });
    for (const stop of [stopFirst, stopLate, stopWaits, stopJobs]) stop();
    // A stream closed is no longer open for the next part.
    const next = vi.fn<(data: unknown) => void>();
    const stopNext = hearNews("open", next);
    await Promise.resolve();
    expect(next).not.toHaveBeenCalled();
    stopNext();
  });

  test("a page with no event stream hears nothing", () => {
    vi.stubGlobal("EventSource", undefined);
    const stop = hearNews("job", () => undefined);
    expect(Stream.made).toHaveLength(0);
    stop();
  });
});

/** Shows how many pictures the page has read. */
const Shown = () => {
  const { media } = usePictures("a", "");
  return createElement("p", null, `${media?.pictures.length ?? 0} pictures`);
};

describe("a page's pictures as the library changes", { tags: ["regression"] }, () => {
  test("a file new in a folder shows without a reload, read once things pause", async () => {
    render(createElement(Shown));
    expect(await screen.findByText("1 pictures")).toBeDefined();
    vi.useFakeTimers();
    const [stream] = Stream.made;
    // Lightroom exports three files, a folder at a time.
    stream?.send("changed", { type: "changed", folder: "/lib/ant" });
    act(() => vi.advanceTimersByTime(NEWS_SETTLE_MS - 1));
    stream?.send("changed", { type: "changed", folder: "/lib/ant/day 2" });
    act(() => vi.advanceTimersByTime(NEWS_SETTLE_MS - 1));
    expect(reads).toBe(1);
    stream?.send("library", { type: "library" });
    act(() => vi.advanceTimersByTime(NEWS_SETTLE_MS));
    vi.useRealTimers();
    expect(await screen.findByText("2 pictures")).toBeDefined();
    expect(reads).toBe(2);
    // Gone from the page, it hears no more.
    cleanup();
    expect(stream?.closed).toBe(true);
  });
});

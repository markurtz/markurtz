// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One read of an album at a time, however many ask.
import { describe, expect, test } from "vitest";
import { sharedReads } from "../../../../src/app/albums/reads.ts";

/** A read that ends when told, and what it was asked. */
const reading = () => {
  const started: { signal: AbortSignal; end: (v: string) => void; fail: (e: Error) => void }[] = [];
  const start = (signal: AbortSignal): Promise<string> =>
    new Promise((resolve, reject) => {
      started.push({ signal, end: resolve, fail: reject });
      signal.addEventListener("abort", () => reject(new Error("stopped")), { once: true });
    });
  return { started, start };
};

describe("one read of an album", { tags: ["smoke"] }, () => {
  test("asked three times over the same inputs, reads once and answers all three", async () => {
    const read = sharedReads<string>();
    const { started, start } = reading();
    const asks = [read("a", [1, "x"], start), read("a", [1, "x"], start)];
    asks.push(read("a", [1, "x"], start));
    // Another album reads apart.
    const other = read("b", [1, "x"], start);
    expect(started).toHaveLength(2);
    started[0]?.end("pictures");
    started[1]?.end("others");
    expect(await Promise.all(asks)).toEqual(["pictures", "pictures", "pictures"]);
    expect(await other).toBe("others");
    // Once done, the next ask reads again.
    const later = read("a", [1, "x"], start);
    expect(started).toHaveLength(3);
    started[2]?.end("again");
    expect(await later).toBe("again");
  });

  test("something changed since it started: reads again, and everyone gets the new answer", async () => {
    const read = sharedReads<string>();
    const { started, start } = reading();
    const first = read("a", [1], start);
    const second = read("a", [2], start);
    expect(started).toHaveLength(2);
    expect(started[0]?.signal.aborted).toBe(true);
    // A third change stops the second too; all three wait on the last.
    const third = read("a", [3], start);
    expect(started[1]?.signal.aborted).toBe(true);
    started[2]?.end("newest");
    expect(await Promise.all([first, second, third])).toEqual(["newest", "newest", "newest"]);
  });

  test("a read that fails, or is stopped in the tray, says so to everyone waiting", async () => {
    const read = sharedReads<string>();
    const { started, start } = reading();
    const asks = [read("a", [], start), read("a", [], start)];
    started[0]?.fail(new Error("no drive"));
    await Promise.all(asks.map((ask) => expect(ask).rejects.toThrow("no drive")));
    // Stopped after another took its place: the old read's end answers no one.
    const old = read("a", [1], start);
    const next = read("a", [2], start);
    started[1]?.end("late");
    started[2]?.fail(new Error("stopped in the tray"));
    await expect(old).rejects.toThrow("stopped in the tray");
    await expect(next).rejects.toThrow("stopped in the tray");
  });

  test("stops only once every request waiting on it has gone", async () => {
    const read = sharedReads<string>();
    const { started, start } = reading();
    const one = new AbortController();
    const two = new AbortController();
    const asks = [read("a", [1], start, one.signal), read("a", [1], start, two.signal)];
    one.abort(new Error("closed"));
    expect(started[0]?.signal.aborted).toBe(false);
    two.abort(new Error("closed"));
    expect(started[0]?.signal.aborted).toBe(true);
    await Promise.all(asks.map((ask) => expect(ask).rejects.toThrow("stopped")));
    // Waiters carried over to the read that took the place of theirs count there.
    const three = new AbortController();
    const four = new AbortController();
    const carried = read("a", [1], start, three.signal);
    const fresh = read("a", [2], start, four.signal);
    three.abort();
    expect(started[2]?.signal.aborted).toBe(false);
    four.abort();
    expect(started[2]?.signal.aborted).toBe(true);
    await expect(carried).rejects.toThrow("stopped");
    await expect(fresh).rejects.toThrow("stopped");
  });

  test("a request that has already gone joins nothing, and one that ends late stops no newer read", async () => {
    const read = sharedReads<string>();
    const { started, start } = reading();
    const gone = AbortSignal.abort(new Error("closed"));
    await expect(read("a", [1], start, gone)).rejects.toThrow("closed");
    expect(started).toHaveLength(0);
    // Beside one that waits, it isn't counted: the read stops when the one that waits goes.
    const one = new AbortController();
    const waits = read("a", [1], start, one.signal);
    await expect(read("a", [1], start, gone)).rejects.toThrow("closed");
    one.abort(new Error("closed"));
    expect(started[0]?.signal.aborted).toBe(true);
    await expect(waits).rejects.toThrow("stopped");
    // A read that gave its answer, then its request ends: the album's next read goes on.
    const old = new AbortController();
    const first = read("a", [1], start, old.signal);
    started[1]?.end("first");
    expect(await first).toBe("first");
    const next = read("a", [1], start, new AbortController().signal);
    old.abort(new Error("closed late"));
    expect(started[2]?.signal.aborted).toBe(false);
    started[2]?.end("next");
    expect(await next).toBe("next");
  });
});

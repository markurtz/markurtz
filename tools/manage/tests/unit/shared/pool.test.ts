// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Jobs a few at a time.
import { describe, expect, test } from "vitest";
import { pool } from "../../../src/shared/pool.ts";

describe("pool", { tags: ["sanity"] }, () => {
  test("runs every job, never more than its size at once", async () => {
    let running = 0;
    let most = 0;
    const done: number[] = [];
    await pool([1, 2, 3, 4, 5, 6], 2, async (n) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5));
      done.push(n);
      running -= 1;
    });
    expect(done.toSorted()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(most).toBe(2);
    await pool([], 4, async () => {});
    // A size that is no count still runs every job, one at a time.
    const ran: number[] = [];
    await pool([1, 2], Number.NaN, async (n) => {
      ran.push(n);
    });
    await pool([3], 0, async (n) => {
      ran.push(n);
    });
    expect(ran).toEqual([1, 2, 3]);
  });

  test("stops taking jobs after one fails, and throws its error", async () => {
    const done: number[] = [];
    await expect(
      pool([1, 2, 3, 4], 1, async (n) => {
        if (n === 2) throw new Error("boom");
        done.push(n);
      }),
    ).rejects.toThrow("boom");
    expect(done).toEqual([1]);
  });

  test("with two at once: the job beside a failing one ends, no more start, the first error is thrown", async () => {
    const started: number[] = [];
    const done: number[] = [];
    const held = Promise.withResolvers<void>();
    const ran = pool([1, 2, 3, 4], 2, async (n) => {
      started.push(n);
      if (n === 1) throw new Error("first");
      await held.promise;
      done.push(n);
      if (n === 2) throw new Error("second");
    });
    // The failure is known before the job beside it ends.
    await new Promise((soon) => setTimeout(soon, 5));
    held.resolve();
    await expect(ran).rejects.toThrow("first");
    expect(started).toEqual([1, 2]);
    expect(done).toEqual([2]);
  });
});

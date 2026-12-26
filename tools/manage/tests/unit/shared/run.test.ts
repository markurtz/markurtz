// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What every job shares.
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { byOf, checkStop, InputError, partOf, stepper } from "../../../src/shared/job.ts";
import { existing, withExifTool } from "../../../src/shared/run.ts";
import { andList, count } from "../../../src/shared/words.ts";
import { scratch } from "../../helpers/media.ts";

describe("run", { tags: ["sanity"] }, () => {
  test("paths must be given and must exist", () => {
    const d = scratch();
    expect(existing([d])).toEqual([d]);
    expect(() => existing([], "sheet")).toThrow(new InputError("name the sheet"));
    expect(() => existing([join(d, "nope")])).toThrow(/no such file or folder/);
  });

  test("one exiftool for the work, stopped after, even when the work fails", async () => {
    expect(await withExifTool(async (t) => (await t.run(["-ver"])).out.trim().length > 0)).toBe(
      true,
    );
    await expect(withExifTool(() => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
  });
});

describe("job", { tags: ["smoke"] }, () => {
  test("a part fills its share of the whole, and one with no total is done", () => {
    const progress = vi.fn<(done: number, total: number, label: string) => void>();
    const part = partOf({ progress }, 10, 20, 40);
    part.progress?.(1, 4, "a");
    part.progress?.(9, 4, "b");
    part.progress?.(0, 0, "c");
    expect(progress.mock.calls).toEqual([
      [15, 40, "a"],
      [30, 40, "b"],
      [30, 40, "c"],
    ]);
    partOf({}, 0, 1, 1).progress?.(1, 1, "quiet");
  });

  test("a job is recorded as the app unless it says", () => {
    expect(byOf({}, "sync")).toBe("Site manager: sync");
    expect(byOf({ by: "test" }, "sync")).toBe("test");
  });

  test("steps report progress and stop when asked", () => {
    const progress = vi.fn<(done: number, total: number, label: string) => void>();
    const stop = new AbortController();
    const step = stepper({ progress, signal: stop.signal }, 2);
    step("a.jpg");
    expect(progress).toHaveBeenCalledWith(1, 2, "a.jpg");
    stop.abort(new Error("stopped"));
    expect(() => step("b.jpg")).toThrow("stopped");
    expect(() => checkStop({})).not.toThrow();
    stepper({}, 1)("quiet");
  });
});

describe("words", { tags: ["smoke"] }, () => {
  test("lists and counts", () => {
    expect(andList([])).toBe("");
    expect(andList(["A"])).toBe("A");
    expect(andList(["A", "B", "C"])).toBe("A, B and C");
    expect(count(1, "file")).toBe("1 file");
    expect(count(2, "copy", "copies")).toBe("2 copies");
  });
});

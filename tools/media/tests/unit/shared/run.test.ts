// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What every command's run shares.
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { UsageError } from "../../../src/shared/args.ts";
import { paths, text, texts, withExifTool } from "../../../src/shared/run.ts";
import { scratch } from "../../helpers/media.ts";

describe("run", { tags: ["sanity"] }, () => {
  test("flag values", () => {
    expect(text({ a: "x", b: true }, "a")).toBe("x");
    expect(text({ b: true }, "b")).toBeUndefined();
    expect(texts({ a: ["x"] }, "a")).toEqual(["x"]);
    expect(texts({ a: "x" }, "a")).toEqual([]);
  });

  test("paths must be given and must exist", () => {
    const d = scratch();
    expect(paths([d], "h")).toEqual([d]);
    expect(() => paths([], "h", "sheet")).toThrow(new UsageError("name the sheet", "h"));
    expect(() => paths([join(d, "nope")], "h")).toThrow(/no such file or folder/);
  });

  test("one exiftool for the work, stopped after, even when the work fails", async () => {
    expect(await withExifTool(async (t) => (await t.run(["-ver"])).out.trim().length > 0)).toBe(
      true,
    );
    await expect(withExifTool(() => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The keeper of previews every write and cloud job runs through.
import { describe, expect, test } from "vitest";
import { Previews } from "../../../src/app/previews.ts";
import { InputError } from "../../../src/shared/job.ts";

const PREVIEW_MS = 60 * 60_000;

const KEEP_PREVIEWS = 50;

describe("previews", { tags: ["smoke"] }, () => {
  test("run once; back only when refused before doing anything", async () => {
    const kept = new Previews<string>("p");
    const id = kept.keep("a");
    expect(id).toBe("p1");
    expect(kept.peek(id)).toBe("a");
    await expect(kept.run(id, () => Promise.reject(new InputError("not yet")))).rejects.toThrow(
      "not yet",
    );
    await expect(kept.run(id, () => Promise.reject(new Error("half done")))).rejects.toThrow(
      "half done",
    );
    expect(() => kept.peek(id)).toThrow("that preview is gone: preview it again");
    const again = kept.keep("b");
    expect(await kept.run(again, async (v) => `${v}!`)).toBe("b!");
    await expect(kept.run(again, async (v) => v)).rejects.toBeInstanceOf(InputError);
    // Refused once it had begun to change things, it is gone: run again, it would do part twice.
    const begun = kept.keep("c");
    await expect(
      kept.run(begun, async (_, begin) => {
        begin();
        throw new InputError("changed part way");
      }),
    ).rejects.toThrow("changed part way");
    expect(() => kept.peek(begun)).toThrow("that preview is gone");
  });

  test("the oldest go past the limit, and any kept too long", () => {
    let now = 0;
    const kept = new Previews<number>("q", () => now);
    const ids = Array.from({ length: KEEP_PREVIEWS + 1 }, (_, i) => kept.keep(i));
    expect(() => kept.peek(ids[0] as string)).toThrow(InputError);
    expect(kept.peek(ids[1] as string)).toBe(1);
    now = PREVIEW_MS;
    expect(kept.peek(ids[1] as string)).toBe(1);
    now = PREVIEW_MS + 1;
    expect(() => kept.peek(ids[1] as string)).toThrow(InputError);
  });
});

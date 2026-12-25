// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A client gallery's page as gallery.yaml lays it out: the short form every page uses, or the long
// one from before, read as the same page; converting is kept only when it reads back the same.
import { describe, expect, test } from "vitest";
import { galleryKind } from "../../../src/site/clients/kind.ts";
import {
  convertedOf,
  isLong,
  layoutOf,
  sameLayout,
  shortOf,
} from "../../../src/sync/gallery-page.ts";

describe("a gallery's page", { tags: ["smoke"] }, () => {
  test("is a kind of its own, by time unless it says written, with no facts", () => {
    expect(galleryKind()).toMatchObject({ name: "gallery", shape: { flow: "time", intro: true } });
    expect(galleryKind("written").shape.flow).toBe("written");
    expect(galleryKind().facts({} as never)).toEqual({});
  });

  test("the long form is told from the short by its keys", () => {
    expect(isLong({ body: [] })).toBe(false);
    expect(isLong({ top: "behind" })).toBe(false);
    expect(isLong({ top: { layout: "behind" } })).toBe(true);
    expect(isLong({ intro: "Hi." })).toBe(true);
    expect(isLong({ sections: [] })).toBe(true);
  });

  test("reads in either form, and says what is wrong where", () => {
    expect(layoutOf({})).toEqual({ layout: { flow: "time", sections: [], blocks: [] } });
    expect(layoutOf({ flow: "written", body: [{ text: "Hi." }] }).layout).toMatchObject({
      flow: "written",
      intro: "Hi.",
    });
    expect(layoutOf({ body: "no" }).problems?.[0]).toMatch(/^body/);
    expect(layoutOf({ intro: 3 }).problems).toEqual([expect.stringMatching(/^intro: /)]);
    expect(layoutOf({ top: { layout: "nope" } }).problems?.[0]).toMatch(/^top\.layout: /);
  });

  test("the rest hidden is read, written back, and kept through a conversion", () => {
    const short = { body: [{ section: "Cake", scene: ["Cake"] }], rest: "hidden" };
    const read = layoutOf(short).layout;
    expect(read).toMatchObject({ rest: "hidden" });
    if (!read) throw new Error("the short form didn't read");
    expect(shortOf(read)).toMatchObject({ rest: "hidden" });
    expect(Object.keys(shortOf(read)).at(-1)).toBe("rest");
    expect(layoutOf(shortOf(read)).layout).toEqual(read);
    expect(layoutOf({ rest: "shown" }).problems?.[0]).toMatch(/^rest: /);
    const long = layoutOf({ intro: "Hi.", sections: [], rest: "hidden" }).layout;
    expect(long).toMatchObject({ rest: "hidden" });
    if (!long) throw new Error("the long form didn't read");
    expect(convertedOf(long).short).toMatchObject({ rest: "hidden" });
    expect(shortOf(layoutOf({}).layout as never)).not.toHaveProperty("rest");
  });

  test("converts only to a short form that reads back as the very same page", () => {
    const long = layoutOf({
      top: { layout: "behind", covers: ["p1"] },
      intro: "Welcome!",
      sections: [{ id: "cake", rule: { scene: ["Cake"] } }],
    }).layout;
    if (!long) throw new Error("the long form didn't read");
    const done = convertedOf(long);
    expect(done.short).toEqual(shortOf(long));
    expect(layoutOf(done.short ?? {}).layout).toEqual(long);
    expect(sameLayout(long, { ...long, intro: "Other." })).toBe(false);
    expect(
      convertedOf({
        ...long,
        intro: undefined,
        blocks: [{ id: "n", type: "text", text: "y" }],
      } as never).problem,
    ).toMatch(/^the short form doesn't read back: /);
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// What needs attention, a row a kind with its fix; and unsaved edits as rows, before and after.
import { describe, expect, test } from "vitest";
import type { Change, Picture } from "../../../../src/page/api.ts";
import { setChange, tagChange } from "../../../../src/page/changes/model.ts";
import { asEdited, KINDS, rowsOf } from "../../../../src/page/panel/attention.ts";
import { editRowsOf, without } from "../../../../src/page/panel/edits.ts";
import { ANT, TRIP_MEDIA } from "../../../helpers/page.ts";

/** The trip's pictures, given what each test needs. */
const pictures = structuredClone(TRIP_MEDIA.pictures) as Picture[];
const [a, b, c] = pictures as [Picture, Picture, Picture];
Object.assign(a.facts, { who: ["Ana", "Pets|Rex"], release: "unlimited", lat: 1, lon: 2 });
Object.assign(a.stack as object, { disagree: ["taken"] });
Object.assign(b.facts, { who: ["Ben"], alt: "Ice" });
Object.assign(c.stack as object, {
  standings: [{ to: ANT, status: "blocked", why: ["no time zone", "no place"] }],
});

/** The rows as names and counts. */
const named = (list: readonly Picture[]) =>
  rowsOf(list, ANT).map((r) => [r.kind.name, r.ids.length, r.detail]);

const missingAlt = (p: Picture): boolean => named([p]).some(([n]) => n === "Missing alt text");

/** The kinds a client gallery's pictures need attention for. */
const gallery = (list: readonly Picture[]) =>
  rowsOf(list, "studio/clients/lee-party").map((r) => r.kind.id);

describe("needs attention", { tags: ["sanity"] }, () => {
  test("a row a kind, in order, with each kind's fix; kinds none have are left out", () => {
    expect(rowsOf([], ANT)).toEqual([]);
    const rows = rowsOf(pictures, ANT);
    expect(rows.map((r) => r.kind.id)).toEqual(
      KINDS.map((k) => k.id).filter((id) => rows.some((r) => r.kind.id === id)),
    );
    expect(rows.find((r) => r.kind.id === "alt")?.kind.fix).toEqual({
      to: "alt",
      name: "Write",
    });
    expect(rows.find((r) => r.kind.id === "blocked")?.kind.fix).toBeUndefined();
  });

  test("one picture's row says what it lacks or differs on", () => {
    expect(named([a])).toContainEqual(["Files that disagree", 1, "Taken"]);
    expect(named([b])).toContainEqual(["Missing release", 1, "Ben"]);
    expect(named([c])).toContainEqual(["Blocked", 1, "no time zone, no place"]);
    // A released picture, and a pet, need no release.
    expect(named([a]).some(([n]) => n === "Missing release")).toBe(false);
    const alone = { ...a, stack: { ...a.stack, alone: "a RAW with no export" } } as Picture;
    expect(named([alone])).toContainEqual(["Missing its pair", 1, "A RAW with no export"]);
    // Blocked with no reason given, it says none.
    const bare = { ...c, stack: { ...c.stack, standings: [{ to: ANT, status: "blocked" }] } };
    expect(named([bare as Picture])).toContainEqual(["Blocked", 1, undefined]);
  });

  test("a film needs alt text too; a file, or a picture leaving, doesn't", () => {
    const { alt: _alt, ...facts } = b.facts;
    const file = { ...b, facts } as Picture;
    const kinded = (kind: string, more: Partial<Picture> = {}): Picture =>
      ({
        ...file,
        ...more,
        stack: { ...file.stack, files: [{ ...file.stack?.files[0], kind }] },
      }) as Picture;
    expect(missingAlt(kinded("video"))).toBe(true);
    expect(missingAlt(kinded("pdf"))).toBe(false);
    expect(missingAlt(kinded("image", { mark: "leaving" }))).toBe(false);
    // A client gallery's photos are the client's alone: no alt text, and no release.
    expect(gallery([kinded("image"), b])).not.toContain("alt");
    expect(gallery([b])).not.toContain("release");
    expect(rowsOf([b], ANT).map((r) => r.kind.id)).toContain("release");
  });

  test("counts pictures as their unsaved edits leave them", () => {
    const edit = setChange([b], "alt", "") as Change;
    const filled = setChange([c], "alt", "A seal") as Change;
    const edited = asEdited([b, c], [edit, filled]);
    expect(edited[0]?.facts.alt).toBe("");
    expect(edited[1]?.facts.alt).toBe("A seal");
    // An untouched picture is the same one.
    expect(asEdited([a], [edit])[0]).toBe(a);
  });
});

describe("unsaved edits as rows", { tags: ["sanity"] }, () => {
  test("a fact's before and after, Mixed where the pictures differ, Cleared for none", () => {
    const alt = setChange([a, b], "alt", "A seal") as Change;
    const [row] = editRowsOf([alt], [a, b], {});
    expect(row).toMatchObject({ name: "Alt text", was: "Mixed", now: "A seal", waiting: false });
    expect(row?.pictures).toEqual([a, b]);
    expect(editRowsOf([alt], [b], {})[0]?.was).toBe("Ice");
    const cleared = setChange([b], "alt", "") as Change;
    expect(editRowsOf([cleared], [b], {})[0]).toMatchObject({ was: "Ice", now: "Cleared" });
    expect(editRowsOf([alt], [c], {})).toEqual([]);
  });

  test("a place and a time each read as one value; a point alone reads as the point", () => {
    const place: Change = {
      ...(setChange([a], "town", "Ushuaia") as Change),
      set: { town: "Ushuaia", country: "Argentina", lat: "-54.8", lon: "-68.3" },
    };
    expect(editRowsOf([place], [a], {})[0]).toMatchObject({
      name: "Place",
      was: "1, 2",
      now: "Ushuaia, Argentina",
    });
    const point: Change = {
      ...(setChange([b], "town", "x") as Change),
      set: { lat: "-54.8", lon: "-68.3" },
    };
    expect(editRowsOf([point], [b], {})[0]).toMatchObject({ was: "Not set", now: "-54.8, -68.3" });
    const time = setChange([a], "zone", "-03:00") as Change;
    expect(editRowsOf([time], [a], {})[0]?.name).toBe("Time");
    // A suggestion waits for its verdict.
    const suggested = { ...time, source: "suggestion" as const };
    expect(editRowsOf([suggested], [a], {})[0]?.waiting).toBe(true);
    expect(editRowsOf([suggested], [a], { [time.id]: "accepted" })[0]?.waiting).toBe(false);
  });

  test("a tag reads as Add or Remove, by its group", () => {
    const add = tagChange([a], "what|Animals|Penguin", "add") as Change;
    expect(editRowsOf([add], [a], {})[0]).toMatchObject({
      name: "What",
      was: "",
      now: "Add Animals › Penguin",
    });
    const off = tagChange([a], "who|Ana", "remove") as Change;
    expect(editRowsOf([off], [a], {})[0]?.now).toBe("Remove Ana");
    const keyword = tagChange([a], "sea", "add") as Change;
    expect(editRowsOf([keyword], [a], {})[0]?.name).toBe("Keywords");
  });

  test("without some pictures: the rest stay, none left is none", () => {
    const alt = setChange([a, b], "alt", "A seal") as Change;
    expect(without(alt, [a])?.targets).toHaveLength(1);
    expect(without(alt, [a, b])).toBeUndefined();
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Which pictures the collected changes name, and why a picture needs a look.
import { describe, expect, test } from "vitest";
import type { Change, Picture } from "../../../../src/app/albums/types.ts";
import { touchedOf, warningOf } from "../../../../src/page/select/marks.ts";
import { ANT, change, stack, TRIP_MEDIA } from "../../../helpers/page.ts";

const [a, b, c, cloud, , e] = TRIP_MEDIA.pictures as Picture[];

/** A change of a source, naming pictures by these refs. */
const named = (id: string, source: Change["source"], refs: Change["targets"][number]["ref"][]) => ({
  ...change(id),
  source,
  targets: refs.map((ref) => ({ ref, was: {} })),
});

describe("touched", { tags: ["sanity"] }, () => {
  test("finds pictures by a file, the cloud copy or the fingerprint, edits and suggestions apart", () => {
    const printed: Picture = {
      ...(c as Picture),
      stack: { ...(c?.stack as Picture["stack"] & object), fingerprint: "fp-c" },
    };
    const touched = touchedOf(
      [
        change("1"),
        named("2", "suggestion", [{ files: [], cloud: { album: ANT, entry: "9" } }]),
        named("3", "suggestion", [{ files: [], fingerprint: "fp-c" }, { files: ["/nowhere.jpg"] }]),
        named("4", "suggestion", [{ files: ["/pics/trip/a.jpg"] }]),
      ],
      [a, b, printed, cloud] as Picture[],
    );
    expect(Object.fromEntries(touched)).toEqual({
      [a?.id as string]: { changed: true, suggestion: true },
      [cloud?.id as string]: { changed: false, suggestion: true },
      [printed.id]: { changed: false, suggestion: true },
    });
  });

  test("a cloud picture's own fingerprint counts", () => {
    const own: Picture = {
      ...(cloud as Picture),
      cloud: { ...(cloud?.cloud as NonNullable<Picture["cloud"]>), fingerprint: "fp-9" },
    };
    expect(
      touchedOf([named("1", "edit", [{ files: [], fingerprint: "fp-9" }])], [own]).get(own.id),
    ).toEqual({
      changed: true,
      suggestion: false,
    });
  });
});

describe("warnings", { tags: ["sanity"] }, () => {
  test("blocked with why, blocked alone, no pair, files that disagree, or none", () => {
    const held = stack("c.jpg", undefined, {
      standings: [{ to: ANT, status: "blocked", why: ["no alt text"] }],
    });
    expect(warningOf({ id: held.id, where: "local", facts: held.facts, stack: held }, ANT)).toBe(
      "Blocked: no alt text",
    );
    const bare = stack("x.jpg", undefined, { standings: [{ to: ANT, status: "blocked" }] });
    expect(warningOf({ id: bare.id, where: "local", facts: bare.facts, stack: bare }, ANT)).toBe(
      "Blocked",
    );
    expect(warningOf(e as Picture, ANT)).toBe("An export with no original");
    const split = {
      ...(a?.stack as NonNullable<Picture["stack"]>),
      disagree: ["title", "alt"] as const,
    };
    expect(
      warningOf({ ...(a as Picture), stack: { ...split, disagree: ["title", "alt"] } }, ANT),
    ).toBe("The sidecar and the export disagree on title, alt");
    expect(warningOf(a as Picture, ANT)).toBeUndefined();
    expect(warningOf(cloud as Picture, ANT)).toBeUndefined();
  });
});

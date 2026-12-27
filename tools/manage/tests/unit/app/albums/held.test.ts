// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The picture edits held for Publish, kept beside the local settings so a closed tab loses none.
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { heldCounts, heldEditsOf, readHeld, writeHeld } from "../../../../src/app/albums/held.ts";
import { scratch } from "../../../helpers/media.ts";
import { heldDir } from "../../../helpers/settings.ts";

const ALBUM = "studio/albums/antarctica";
const EDIT = { title: "Words of a.jpg", edit: { files: ["/f/a.jpg"], set: { alt: "Ice" } } };

describe("held edits", { tags: ["smoke"] }, () => {
  test("kept whole by album, read back, and gone once emptied", () => {
    const local = join(scratch(), "settings.yaml");
    expect(readHeld(local, ALBUM)).toEqual({ held: [], carried: [], version: "" });
    const wrote = writeHeld(local, ALBUM, { held: [EDIT], carried: [EDIT.edit] }, "");
    expect(wrote).toEqual({ kept: true, version: expect.any(String) });
    const version = wrote.kept ? wrote.version : "";
    expect(readHeld(local, ALBUM)).toEqual({ held: [EDIT], carried: [EDIT.edit], version });
    expect(readHeld(local, "studio/albums/other").held).toEqual([]);
    const file = join(heldDir(local), `${encodeURIComponent(ALBUM)}.json`);
    expect(existsSync(file)).toBe(true);
    expect(writeHeld(local, ALBUM, { held: [], carried: [] }, version)).toEqual({
      kept: true,
      version: "",
    });
    expect(existsSync(file)).toBe(false);
  });

  test("a write made over an older version is refused, and says what is kept now", () => {
    const local = join(scratch(), "settings.yaml");
    const first = writeHeld(local, ALBUM, { held: [EDIT], carried: [] }, "");
    // Another tab, still on nothing held, writes its own: refused, nothing changed.
    const other = { title: "Words of b.jpg", edit: { files: ["/f/b.jpg"], set: { alt: "Seal" } } };
    const late = writeHeld(local, ALBUM, { held: [other], carried: [] }, "");
    expect(late).toEqual({ kept: false, now: readHeld(local, ALBUM) });
    expect(readHeld(local, ALBUM).held).toEqual([EDIT]);
    // A file an older Site manager wrote has no version: it is "old", and a write over it stands.
    writeFileSync(
      join(heldDir(local), `${encodeURIComponent(ALBUM)}.json`),
      '{"held":[],"carried":[]}',
    );
    expect(readHeld(local, ALBUM).version).toBe("old");
    expect(writeHeld(local, ALBUM, { held: [other], carried: [] }, "old").kept).toBe(true);
    expect(first.kept).toBe(true);
  });

  test("a file that can't be read holds nothing", () => {
    const local = join(scratch(), "settings.yaml");
    writeHeld(local, ALBUM, { held: [EDIT], carried: [] }, "");
    writeFileSync(join(heldDir(local), `${encodeURIComponent(ALBUM)}.json`), "{cut sho");
    expect(readHeld(local, ALBUM)).toEqual({ held: [], carried: [], version: "" });
    writeFileSync(join(heldDir(local), `${encodeURIComponent(ALBUM)}.json`), '{"held":3}');
    expect(readHeld(local, ALBUM)).toEqual({ held: [], carried: [], version: "old" });
  });

  test("counts each album's edits, leaving out what holds none or can't be read", () => {
    const local = join(scratch(), "settings.yaml");
    expect(heldCounts(local)).toEqual({});
    writeHeld(local, ALBUM, { held: [EDIT, EDIT], carried: [] }, "");
    writeHeld(local, "studio/albums/carried", { held: [], carried: [EDIT.edit] }, "");
    writeFileSync(join(heldDir(local), "%E0.json"), "{}");
    writeFileSync(join(heldDir(local), "notes.txt"), "");
    expect(heldCounts(local)).toEqual({ [ALBUM]: 2 });
  });

  test("held entries that are no edits are passed over, so the album still opens", () => {
    const good = { files: ["/f/a.jpg"], set: { alt: "Ice" }, add: ["what|seal"] };
    expect(
      heldEditsOf([
        null,
        "words",
        7,
        {},
        { edit: null },
        { edit: { files: "a.jpg" } },
        { edit: { files: ["/f/b.jpg"], set: { alt: 3 } } },
        { edit: { files: [], set: { alt: "Ice" } } },
        { title: "Words", edit: { ...good, cloud: { alt: "Ice" }, extra: true } },
      ]),
    ).toEqual([good]);
  });
});

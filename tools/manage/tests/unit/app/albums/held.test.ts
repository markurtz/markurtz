// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The picture edits held for Publish, kept beside the local settings so a closed tab loses none.
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { heldDir, readHeld, writeHeld } from "../../../../src/app/albums/held.ts";
import { scratch } from "../../../helpers/media.ts";

const ALBUM = "studio/albums/antarctica";
const EDIT = { title: "Words of a.jpg", edit: { files: ["/f/a.jpg"], set: { alt: "Ice" } } };

describe("held edits", { tags: ["smoke"] }, () => {
  test("kept whole by album, read back, and gone once emptied", () => {
    const local = join(scratch(), "settings.yaml");
    expect(readHeld(local, ALBUM)).toEqual({ held: [], carried: [] });
    writeHeld(local, ALBUM, { held: [EDIT], carried: [EDIT.edit] });
    expect(readHeld(local, ALBUM)).toEqual({ held: [EDIT], carried: [EDIT.edit] });
    expect(readHeld(local, "studio/albums/other").held).toEqual([]);
    const file = join(heldDir(local), `${encodeURIComponent(ALBUM)}.json`);
    expect(existsSync(file)).toBe(true);
    writeHeld(local, ALBUM, { held: [], carried: [] });
    expect(existsSync(file)).toBe(false);
  });

  test("a file that can't be read holds nothing", () => {
    const local = join(scratch(), "settings.yaml");
    writeHeld(local, ALBUM, { held: [EDIT], carried: [] });
    writeFileSync(join(heldDir(local), `${encodeURIComponent(ALBUM)}.json`), "{cut sho");
    expect(readHeld(local, ALBUM)).toEqual({ held: [], carried: [] });
    writeFileSync(join(heldDir(local), `${encodeURIComponent(ALBUM)}.json`), '{"held":3}');
    expect(readHeld(local, ALBUM)).toEqual({ held: [], carried: [] });
  });
});

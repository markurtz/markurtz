// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Gathering a run's files and telling their kinds.
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { fixable, gather, ignored, kindOf, stemOf } from "../../../src/meta/files.ts";
import { scratch } from "../../helpers/media.ts";

describe("files", { tags: ["sanity"] }, () => {
  test("kinds by extension, in any case", () => {
    expect(kindOf("a/IMG_1.CR3")).toBe("raw");
    expect(kindOf("a.JPG")).toBe("image");
    expect(kindOf("a.heic")).toBe("image");
    expect(kindOf("a.MOV")).toBe("video");
    expect(kindOf("a.pdf")).toBe("pdf");
    expect(kindOf("a.xmp")).toBe("sidecar");
    expect(kindOf("a.3mf")).toBe("other");
    expect(kindOf("VID_1.INSV")).toBe("source");
    expect(fixable("source")).toBe(false);
    expect(ignored("LRV_1.LRV")).toBe(true);
    expect(ignored("VID_1.insv")).toBe(false);
    expect(kindOf("README")).toBe("other");
    expect(stemOf("/x/IMG_1.CR3")).toBe("IMG_1");
    expect(fixable("raw")).toBe(true);
    expect(fixable("sidecar")).toBe(false);
    expect(fixable("other")).toBe(false);
  });

  test("walks folders, skips hidden ones and 360 previews, and lists each file once, sorted", () => {
    const d = scratch();
    mkdirSync(join(d, "a/b"), { recursive: true });
    mkdirSync(join(d, ".hidden"));
    for (const f of [
      "a/2.jpg",
      "a/b/1.jpg",
      ".hidden/x.jpg",
      "a/.DS_Store",
      "a/2.jpg_original",
      "top.pdf",
      "a/LRV_1.lrv",
    ])
      writeFileSync(join(d, f), "");
    expect(gather([d, join(d, "top.pdf")])).toEqual(
      ["a/2.jpg", "a/b/1.jpg", "top.pdf"].map((f) => join(d, f)),
    );
  });

  test("a link back up ends there, a link to nothing is passed by, a link elsewhere is read", () => {
    const d = scratch();
    mkdirSync(join(d, "a/b"), { recursive: true });
    mkdirSync(join(d, "other"));
    writeFileSync(join(d, "a/1.jpg"), "");
    writeFileSync(join(d, "other/2.jpg"), "");
    symlinkSync(join(d, "a"), join(d, "a/b/up"));
    symlinkSync(join(d, "nowhere"), join(d, "a/gone"));
    symlinkSync(join(d, "other"), join(d, "a/side"));
    expect(gather([join(d, "a")])).toEqual(["a/1.jpg", "a/side/2.jpg"].map((f) => join(d, f)));
    // A path named itself that isn't there is still said.
    expect(() => gather([join(d, "nowhere")])).toThrow("ENOENT");
  });
});

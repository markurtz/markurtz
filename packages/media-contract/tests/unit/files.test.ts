// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Media addresses: one folder per photo under its
// section, and a version in every file name.
import { describe, expect, test } from "vitest";
import {
  MEDIA_KEY,
  downloadFile,
  downloadName,
  filmFile,
  flatKey,
  hdrFile,
  imageFile,
  posterFile,
  versionOf,
} from "../../src/files";

describe("media addresses", { tags: ["sanity"] }, () => {
  test("a photo, a film and its poster sit in the key's folder, named by version", () => {
    expect(imageFile("studio/antarctica/01", "3fa9c2e1", 1600)).toBe(
      "studio/antarctica/01/1600-3fa9c2e1.webp",
    );
    expect(hdrFile("studio/antarctica/01", "3fa9c2e1", 1600)).toBe(
      "studio/antarctica/01/1600-3fa9c2e1-hdr.jpg",
    );
    expect(filmFile("studio/antarctica/film", "3fa9c2e1", 2160)).toBe(
      "studio/antarctica/film/video-2160p-3fa9c2e1.mp4",
    );
    expect(posterFile("studio/antarctica/film", "3fa9c2e1")).toBe(
      "studio/antarctica/film/poster-3fa9c2e1.jpg",
    );
    expect(flatKey("studio/antarctica/01")).toBe("studio-antarctica-01");
  });

  test("a download keeps its own name, made safe, under its version", () => {
    expect(downloadFile("lab/projects/bench/03", "3fa9c2e1", "Bench Plans (v2).PDF")).toBe(
      "lab/projects/bench/03/3fa9c2e1/bench-plans-v2.pdf",
    );
    expect(downloadName("--.Cut list.csv")).toBe("cut-list.csv");
    expect(downloadName("???")).toBe("file");
    // No dot or hyphen is left at either end, so no name ends where its ending should start.
    expect(downloadName("notes.")).toBe("notes");
    expect(downloadName("draft-..")).toBe("draft");
    expect(downloadName("...")).toBe("file");
  });

  test("a key sits under a section folder", () => {
    expect(MEDIA_KEY.test("studio/antarctica/01")).toBe(true);
    expect(MEDIA_KEY.test("home/01")).toBe(true);
    expect(MEDIA_KEY.test("antarctica-1")).toBe(false);
    expect(MEDIA_KEY.test("studio/Antarctica/01")).toBe(false);
  });

  test("a real file on the media host needs its version", () => {
    expect(versionOf({ key: "studio/x/01", version: "3fa9c2e1" })).toBe("3fa9c2e1");
    expect(() => versionOf({ key: "studio/x/01" })).toThrow(/studio\/x\/01.*no version/);
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// A photo's or film's About: its caption, tags by group, place with its pin, how it was taken and
// the section of its page; nothing for a file its record doesn't show or says nothing about.
import { describe, expect, test } from "vitest";
import { aboutOf } from "../../../src/lib/about";
import { buildRecord, buildRecordFile } from "../../helpers/builders";
import { SAMPLE_LAYOUT, withSampleRecord } from "../../helpers/page-sample";
import { content } from "../../../src/lib/content";
import type { MediaRecord } from "@markurtz/media-contract/records";

const PATH = "studio/albums/about-sample";

describe("aboutOf", { tags: ["sanity"] }, () => {
  test("tags by group, the town with its country and pin, and its section", () => {
    withSampleRecord(PATH);
    expect(aboutOf(PATH, 3, SAMPLE_LAYOUT)).toEqual({
      caption: undefined,
      tags: [
        { group: "what", names: ["Penguin"] },
        { group: "scene", names: ["Kayaking"] },
      ],
      place: { name: "Port Lockroy", country: "Antarctica", pin: [-64.8, -63.5] },
      taken: [],
      section: "Kayaking",
    });
    // Outside any section, or with no layout, it names none.
    expect(aboutOf(PATH, 1, SAMPLE_LAYOUT)?.section).toBeUndefined();
    expect(aboutOf(PATH, 1)?.tags).toEqual([
      { group: "who", names: ["Ali"] },
      { group: "what", names: ["Boats"] },
    ]);
  });

  test("its caption, how it was taken, and a place known only by its country", () => {
    const records = content.records as Map<string, MediaRecord>;
    records.set(
      PATH,
      buildRecord({
        files: [
          buildRecordFile({
            n: 1,
            caption: "At dawn",
            camera: "Canon EOS R8",
            exposure: { aperture: 8, iso: 100 },
            place: { country: "Jordan" },
          }),
          buildRecordFile({ n: 2 }),
        ],
      }),
    );
    try {
      expect(aboutOf(PATH, 1)).toMatchObject({
        caption: "At dawn",
        place: { name: "Jordan", country: undefined },
        taken: ["Canon EOS R8", "f/8", "ISO 100"],
      });
      // A file with nothing to tell, one the record doesn't show, a page with no record.
      expect(aboutOf(PATH, 2)).toBeUndefined();
      expect(aboutOf(PATH, 9)).toBeUndefined();
      expect(aboutOf("studio/albums/none-such", 1)).toBeUndefined();
    } finally {
      records.delete(PATH);
    }
  });
});

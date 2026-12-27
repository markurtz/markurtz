// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A page laid out by its page document: a sample media record of four photos and a film over two
// days in two towns, with tags, and a layout with a section, words, a note and a place, for the
// tests of the page's timeline, its blocks and its toolbar.
import type { MediaRecord, RecordFile } from "@markurtz/media-contract/records";
import { pageSchema, type PageLayout } from "@markurtz/content/schema";
import { onTestFinished } from "vitest";
import { content } from "../../src/lib/content";
import { buildFilm, buildImage, buildRecord, buildRecordFile, withMedia } from "./builders";

/** The sample's page path. */
export const SAMPLE_PATH = "studio/albums/sample-trip";

const USHUAIA = { town: "Ushuaia", country: "Argentina", pin: [-54.8, -68.3] as [number, number] };
const PORT = {
  town: "Port Lockroy",
  country: "Antarctica",
  pin: [-64.8, -63.5] as [number, number],
};

/** The sample's files: photos 1 to 4 and the film 5. */
export const SAMPLE_FILES: RecordFile[] = [
  buildRecordFile({
    n: 1,
    taken: "2024-12-26T09:00:00-03:00",
    place: USHUAIA,
    tags: { who: ["Ali"], what: ["Boats"] },
    alt: "The harbor at dawn",
  }),
  buildRecordFile({
    n: 2,
    taken: "2024-12-26T15:00:00-03:00",
    place: USHUAIA,
    tags: { what: ["Animals|Birds|Penguin"] },
    height: 3600,
    alt: "A penguin, upright",
  }),
  buildRecordFile({
    n: 3,
    taken: "2024-12-28T10:00:00-03:00",
    place: PORT,
    tags: { what: ["Animals|Birds|Penguin"], scene: ["Kayaking"] },
    priority: 2,
    alt: "Kayaks among the ice",
  }),
  buildRecordFile({
    n: 4,
    taken: "2024-12-28T12:00:00-03:00",
    place: PORT,
    tags: { scene: ["Kayaking"] },
    alt: "The hut at Port Lockroy",
  }),
  buildRecordFile({
    n: 5,
    kind: "video",
    taken: "2024-12-28T16:00:00-03:00",
    place: PORT,
    tags: { scene: ["Kayaking"] },
    widths: undefined,
    copies: [1080],
    duration: "0:42",
    alt: "A film of the kayaks",
  }),
];

/** The sample's media record. */
export const SAMPLE_RECORD: MediaRecord = buildRecord({ files: SAMPLE_FILES });

/** The sample's page document: a title, a date and its layout. */
const {
  title: _title,
  date: _date,
  ...layout
} = pageSchema({}).parse({
  title: "Sample trip",
  date: "2024-12-24",
  intro: "The trip *south*.",
  sections: [
    {
      id: "kayaking",
      title: "Kayaking",
      text: "Two days on the water.",
      rule: { scene: ["Kayaking"] },
    },
  ],
  blocks: [
    {
      id: "arrival",
      type: "text",
      text: "We landed in **Ushuaia**.",
      at: { time: "2024-12-26T08:00" },
    },
    { id: "cold", type: "note", text: "It was cold.", width: 1, at: { after: 2 } },
    {
      id: "start",
      type: "text",
      text: "Into the boats, with [the map](#map) at hand.",
      at: { start: "kayaking" },
    },
    { id: "route", type: "place", places: "page", look: "route-line", at: { end: "kayaking" } },
  ],
});

/** The sample's layout: kayaking pulled out as a section, words on day 1, a note and a route. */
export const SAMPLE_LAYOUT: PageLayout = layout;

/**
 * Puts the sample's photos and film on the media host until the test finishes.
 *
 * @param path Whose they are: the sample album's, or another page's.
 */
export const withSampleMedia = (path = SAMPLE_PATH): void =>
  withMedia({
    images: SAMPLE_FILES.filter((f) => f.kind === "image").map((f) =>
      buildImage({
        key: `${path}/0${f.n}`,
        width: f.width as number,
        height: f.height as number,
        alt: f.alt as string,
      }),
    ),
    films: [buildFilm({ key: `${path}/05` })],
  });

/** Gives a page the sample's record, photos and film until the test finishes. */
export const withSampleRecord = (path: string): void => {
  withSampleMedia(path);
  const records = content.records as Map<string, MediaRecord>;
  const had = records.get(path);
  records.set(path, SAMPLE_RECORD);
  onTestFinished(() => {
    if (had) records.set(path, had);
    else records.delete(path);
  });
};

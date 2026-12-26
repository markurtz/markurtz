// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where each fact that is plain words is kept in a file: the one table reading, writing and the
 * web copies all go by, so a new one is a row here. The facts a row can't hold have code of their
 * own in `facts.ts` and `write.ts`: the time and its zone, the position, the tags, the model
 * release and the rating.
 *
 * @module
 */

/** One fact's tags. */
interface TextField {
  readonly fact: string;
  /** Its XMP tag: read first, and always written, in the file and its sidecar. */
  readonly xmp: string;
  /** The older tags, read next in order; written only where the file has them. */
  readonly older: readonly string[];
  /** A film's own tag, written in every film. */
  readonly film?: string;
  /** A PDF's own tag, written in every PDF. */
  readonly pdf?: string;
  /** Names a place: a PDF never keeps one. */
  readonly place?: true;
  /** Kept in the files alone, never in a copy the site shows. */
  readonly own?: true;
}

/** Every fact that is plain words, with its tags. */
export const TEXT_FIELDS = [
  {
    fact: "location",
    xmp: "XMP-iptcCore:Location",
    older: ["IPTC:Sub-location"],
    place: true,
  },
  { fact: "town", xmp: "XMP-photoshop:City", older: ["IPTC:City"], place: true },
  { fact: "state", xmp: "XMP-photoshop:State", older: ["IPTC:Province-State"], place: true },
  {
    fact: "country",
    xmp: "XMP-photoshop:Country",
    older: ["IPTC:Country-PrimaryLocationName"],
    place: true,
  },
  {
    fact: "countryCode",
    xmp: "XMP-iptcCore:CountryCode",
    older: ["IPTC:Country-PrimaryLocationCode"],
    place: true,
  },
  {
    fact: "title",
    xmp: "XMP-dc:Title",
    older: ["IPTC:ObjectName"],
    film: "ItemList:Title",
    pdf: "PDF:Title",
  },
  { fact: "headline", xmp: "XMP-photoshop:Headline", older: ["IPTC:Headline"] },
  {
    fact: "caption",
    xmp: "XMP-dc:Description",
    older: ["IPTC:Caption-Abstract", "IFD0:ImageDescription"],
    film: "ItemList:Description",
    pdf: "PDF:Subject",
  },
  { fact: "alt", xmp: "XMP-iptcCore:AltTextAccessibility", older: [] },
  { fact: "creator", xmp: "XMP-dc:Creator", older: ["IPTC:By-line", "IFD0:Artist"] },
  { fact: "credit", xmp: "XMP-photoshop:Credit", older: ["IPTC:Credit"] },
  {
    fact: "copyright",
    xmp: "XMP-dc:Rights",
    older: ["IPTC:CopyrightNotice", "IFD0:Copyright"],
  },
  { fact: "label", xmp: "XMP-xmp:Label", older: [], own: true },
] as const satisfies readonly TextField[];

/** A fact that is plain words. */
export type TextFact = (typeof TEXT_FIELDS)[number]["fact"];

/** One row of the table, with every tag it may have. */
export type FieldRow = TextField & { readonly fact: TextFact };

/** The table's rows. */
export const FIELD_ROWS: readonly FieldRow[] = TEXT_FIELDS;

/** Every tag a fact is read from, in the order read. */
export const tagsRead = (row: FieldRow): string[] =>
  [row.xmp, ...row.older, row.film, row.pdf].filter((tag) => tag !== undefined);

/** The facts that name a place. */
export const PLACE_NAMES = ["location", "town", "state", "country", "countryCode"] as const;

/** The facts a place is, as one. */
export const PLACE_FACTS = ["lat", "lon", ...PLACE_NAMES] as const;

/** The facts a time is, as one. */
export const TIME_FACTS = ["taken", "zone"] as const;

/** The rows a copy the site shows keeps. */
export const COPIED_ROWS = FIELD_ROWS.filter((row) => row.own !== true);

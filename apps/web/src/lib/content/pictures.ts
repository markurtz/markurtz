// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the items' media records give their pages: each picture, film and download, the picture a
 * card or a cover shows, and where an album's photos were taken.
 *
 * @module
 */

import {
  coverFile,
  fileKey,
  itemPath,
  shownFiles,
  type ItemKind,
  type RecordFile,
} from "@markurtz/media-contract/records";
import { downloadFile } from "@markurtz/media-contract/files";
import { MEDIA_BASE } from "../env.ts";
import type {
  Download,
  Film,
  Image,
  Media,
  MediaRecord,
  Post,
  PostIn,
  ProjectRecord,
  Work,
  WorkPlace,
  WorkRecord,
} from "./schema.ts";

/** How a picture or film looks to the pages, from its file in an item's record. */
const imageOf = (path: string, f: RecordFile): Image => ({
  key: fileKey(path, f.n),
  // A picture that is not a draft has its size, widths, preview, alt text and license.
  width: f.width as number,
  height: f.height as number,
  widths: f.widths as number[],
  preview: f.preview,
  version: f.version,
  taken: f.taken,
  tags: f.tags,
  place: f.place,
  alt: f.alt,
  headline: f.headline,
  creator: f.creator,
  credit: f.credit,
  copyright: f.copyright,
  license: f.license,
  software: f.software,
  caption: f.caption,
  camera: f.camera,
  lens: f.lens,
  exposure: f.exposure,
  priority: f.priority,
  hdr: f.hdr,
});

/** A film as the pages see it: a film that is not a draft has its size, copies and length. */
const filmOf = (path: string, f: RecordFile): Film => {
  const { widths: _widths, hdr: _hdr, ...rest } = imageOf(path, f);
  return { ...rest, copies: f.copies as number[], duration: f.duration };
};

/** An item's PDFs and other downloads, in page order, each with its address on the media host. */
export const downloadsOf = (
  records: ReadonlyMap<string, MediaRecord>,
  kind: ItemKind,
  slug: string,
): Download[] => {
  const path = itemPath(kind, slug);
  const record = records.get(path);
  return (record ? shownFiles(record) : []).flatMap((f) =>
    f.kind === "pdf" || f.kind === "file"
      ? [
          {
            href: new URL(downloadFile(fileKey(path, f.n), f.version, f.name), MEDIA_BASE).href,
            name: f.name,
            title: f.title,
            kind: f.kind,
            bytes: f.bytes as number,
            pages: f.pages,
          },
        ]
      : [],
  );
};

/** A placeholder picture: its key, and the size of the coming-soon drawing. */
const placeholder = (key: string): Image => ({
  key,
  placeholder: true,
  width: 800,
  height: 534,
  widths: [800],
});

/**
 * A picture named in facts as its key: a site picture (one of Home's) as named, or a file of the item's own by
 * number. A file still a draft (no alt text yet) is no picture yet, so the card shows its own.
 */
export const pictureKey = (
  records: ReadonlyMap<string, MediaRecord>,
  path: string,
  img: number | string | undefined,
): string | undefined => {
  if (typeof img !== "number") return img;
  const file = records.get(path)?.files.find((f) => f.n === img);
  return file && !file.draft && file.kind === "image" ? fileKey(path, img) : undefined;
};

/** Why a picture named by number can't be one: its media record has no picture by it. */
export const lackedPicture = (
  records: ReadonlyMap<string, MediaRecord>,
  path: string,
  img: number | string | undefined,
): string[] =>
  typeof img === "number" &&
  !records.get(path)?.files.some((f) => f.n === img && f.kind === "image")
    ? [`img ${img}: its media.yaml has no picture ${img}`]
    : [];

/** A post with its picture by its key: a hosted post's own file by number becomes its key. */
export const postPicture =
  (records: ReadonlyMap<string, MediaRecord>) =>
  (p: PostIn): Post =>
    Object.assign({}, p, { img: pictureKey(records, itemPath("post", p.slug ?? ""), p.img) });

/** A project's picture: its record's cover, its video's thumbnail, or its placeholder drawing. */
const projectImage = (
  w: Pick<ProjectRecord, "slug" | "yt" | "covers">,
  records: ReadonlyMap<string, MediaRecord>,
): string => {
  const path = itemPath("project", w.slug);
  const record = records.get(path);
  const cover = record && coverFile(record, w.covers);
  if (cover) return fileKey(path, cover.n);
  return w.yt ? `yt-${w.yt}` : fileKey(path, 1);
};

/**
 * Every picture and film the pages show: each live item's shown files (Home's are the site's own,
 * such as the portrait), the coming-soon drawing an album with nothing yet shows, and the
 * placeholder drawing of each project with no picture yet.
 */
export const mediaOf = (
  records: ReadonlyMap<string, MediaRecord>,
  projects: readonly ProjectRecord[],
): Media => {
  const files = [...records].flatMap(([path, r]) => shownFiles(r).map((f) => ({ path, f })));
  // A project with no picture of its own: no record, or one of only downloads or films.
  const placeholders = projects
    .filter((w) => {
      const record = records.get(itemPath("project", w.slug));
      return !w.yt && !(record && coverFile(record, w.covers));
    })
    .map((w) => placeholder(projectImage(w, records)));
  return {
    images: [
      { ...placeholder(COMING_SOON), height: 533 },
      ...files.filter(({ f }) => f.kind === "image").map(({ path, f }) => imageOf(path, f)),
      ...placeholders,
    ],
    films: files.filter(({ f }) => f.kind === "video").map(({ path, f }) => filmOf(path, f)),
  };
};

/**
 * A file a record shows by its number, as a download's address; none when the record lacks it or
 * keeps it a draft, which may not be on the media host.
 */
const fileHref = (
  records: ReadonlyMap<string, MediaRecord>,
  path: string,
  n: number,
): string | undefined => {
  const record = records.get(path);
  const f = record && shownFiles(record).find((file) => file.n === n);
  return f && new URL(downloadFile(fileKey(path, f.n), f.version, f.name), MEDIA_BASE).href;
};

/** A project whose plans are a file of its own, by number: that file's address on the media host. */
export const withPlans = (
  w: ProjectRecord,
  records: ReadonlyMap<string, MediaRecord>,
): ProjectRecord => {
  const plans = w.design?.plans;
  if (typeof plans !== "number") return w;
  const href = fileHref(records, itemPath("project", w.slug), plans);
  return href ? { ...w, design: { ...w.design, plans: href } } : w;
};

/**
 * A project's plans that name a file its media record doesn't show: one it lacks, or a draft, as a
 * guide's step photo must be one its page shows.
 */
export const plansIssues = (
  projects: readonly ProjectRecord[],
  records: ReadonlyMap<string, MediaRecord>,
): string[] =>
  projects.flatMap((w) => {
    const plans = w.design?.plans;
    if (typeof plans !== "number") return [];
    const path = itemPath("project", w.slug);
    if (fileHref(records, path, plans)) return [];
    const drafted = records.get(path)?.files.some((f) => f.n === plans && f.draft);
    return [
      `${w.slug}: design.plans: ${drafted ? `file ${plans} of its media.yaml is a draft` : `its media.yaml has no file ${plans}`}`,
    ];
  });

/** A project with its picture. */
export const withCover = (
  w: ProjectRecord,
  records: ReadonlyMap<string, MediaRecord>,
): ProjectRecord & { img: string } => ({ ...w, img: projectImage(w, records) });

/** The key of the one placeholder an album with no uploaded photos or film shows. */
export const COMING_SOON = "site/coming-soon";

/**
 * An album as its pages show it: its photos, places and film from its media record. One shown as a
 * YouTube video with no photo of its own shows the video's thumbnail; one with nothing shows a
 * single coming-soon placeholder. Only an album with a film can have no photos: its pages lead
 * with the film.
 */
export const withMedia = (w: WorkRecord, record: MediaRecord | undefined): Work => {
  const path = itemPath("album", w.slug);
  const shown = record ? shownFiles(record) : [];
  const pictures = shown.filter((f) => f.kind === "image");
  const cover = record && coverFile(record, w.covers);
  // The cover leads; the rest follow in the record's order.
  const lead = cover ? [cover, ...pictures.filter((f) => f !== cover)] : pictures;
  const photos = lead.map((f) => fileKey(path, f.n));
  const video = shown.find((f) => f.kind === "video");
  const film = video && { key: fileKey(path, video.n), dur: video.duration ?? "0:00" };
  return {
    ...w,
    ...(film ? { film } : {}),
    ...(pictures.some((f) => f.place?.name ?? f.place?.town)
      ? { places: placesIn(path, pictures) }
      : {}),
    photos: photos.length || film ? photos : w.yt ? [`yt-${w.yt}`] : [COMING_SOON],
  };
};

/**
 * Where an album's photos were taken: one entry per named place or town, in the order the photos
 * first reach it.
 */
const placesIn = (path: string, pictures: readonly RecordFile[]): WorkPlace[] => {
  const byTown = new Map<string, WorkPlace & { photos: string[] }>();
  for (const f of pictures) {
    const town = f.place?.name ?? f.place?.town;
    if (!town) continue;
    const name = `${town}\u0000${f.place?.country ?? ""}`;
    const place = byTown.get(name) ?? {
      name: town,
      country: f.place?.country,
      pin: f.place?.pin,
      photos: [],
    };
    byTown.set(name, place);
    place.photos.push(fileKey(path, f.n));
  }
  return [...byTown.values()];
};

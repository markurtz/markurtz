// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Editing what only the cloud has: changes worked out against the record or gallery.json, then
// written there and stamped into the web copies.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { keys, type Gallery } from "@markurtz/media-contract/gallery";
import { filmFile, hdrFile, imageFile, posterFile } from "@markurtz/media-contract/files";
import { SHARED_TAGS, sharedArgs } from "../../../../src/sync/make/image.ts";
import type { RecordFile } from "@markurtz/media-contract/records";
import type { Change } from "../../../../src/app/albums/types.ts";
import {
  applyChanges,
  cloudValues,
  copiesOf,
  factText,
  fileWith,
  photoWith,
  placeFromEnv,
  planCloud,
  restampArgs,
  stampedVersion,
  writeCloud,
  type CloudPlace,
} from "../../../../src/app/cloud-edit/edit.ts";
import { recordFacts } from "../../../../src/app/albums/media.ts";
import { readRecord } from "../../../../src/catalog/records.ts";
import { versionOf } from "../../../../src/sync/send.ts";
import { readJson, writeJson } from "../../../../src/shared/client.ts";
import { ExifTool } from "../../../../src/shared/exiftool.ts";
import { InputError } from "../../../../src/shared/job.ts";
import { localStorage } from "../../../../src/storage.ts";
import { scratch, tagsOf, video } from "../../../helpers/media.ts";
import { imageEntry, putRecord, siteCopy } from "../../../helpers/site.ts";

const ANT = "studio/albums/antarctica";
const LEE = "studio/clients/lee";
const tool = new ExifTool();

let site = "";
let media = "";
let client = "";
let place: CloudPlace;

beforeEach(() => {
  site = siteCopy();
  media = scratch();
  client = scratch();
  vi.stubEnv("MANAGE_SITE", site);
  place = { media: () => localStorage(media), client: () => localStorage(client), tool };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await tool.close();
});

/** A change to cloud pictures of an album, by entry. */
const edit = (
  entries: readonly string[],
  more: Partial<Pick<Change, "set" | "add" | "remove">>,
  album = ANT,
): Change => ({
  id: "c",
  title: "Edit",
  set: more.set ?? {},
  add: more.add ?? [],
  remove: more.remove ?? [],
  targets: entries.map((entry) => ({ ref: { files: [], cloud: { album, entry } }, was: {} })),
  source: "edit",
});

/** The trip album's record: two pictures and a film, the first picture's copy on the host. */
const trip = async (extra: Record<string, unknown> = {}): Promise<Record<number, string>> => {
  putRecord(site, ANT, {
    kind: "album",
    next: 4,
    files: [
      imageEntry(1, {
        title: "Seal",
        taken: "2024-12-28T09:25:01-03:00",
        place: { town: "Ushuaia", country: "Argentina", code: "AR", pin: [-54.8, -68.3] },
        tags: { what: ["Animals|Seal"] },
        widths: [480],
      }),
      imageEntry(2, { name: "IMG_0002.jpg", widths: [480, 960] }),
      {
        n: 3,
        kind: "video",
        name: "MVI_0003.mp4",
        fingerprint: "b".repeat(64),
        version: "0123abcd",
        draft: true,
      },
    ],
    ...extra,
  });
  const v = Object.fromEntries(readRecord(ANT)?.files.map((f) => [f.n, f.version]) ?? []);
  const copy = join(media, imageFile(`${ANT}/01`, v[1] as string, 480));
  mkdirSync(dirname(copy), { recursive: true });
  await sharp({ create: { width: 8, height: 8, channels: 3, background: "#fff" } })
    .webp()
    .toFile(copy);
  return v;
};

/** The Lee gallery, with two photos. */
const lee = async (): Promise<Gallery> => {
  const gallery: Gallery = {
    id: "lee",
    title: "Lee",
    date: "2026-06-01",
    cover: "a",
    parts: [],
    deliveries: [],
    photos: [
      {
        id: "a",
        taken: "2026-06-01T10:00:00",
        w: 4,
        h: 3,
        part: "p",
        delivery: "d",
        file: "A.jpg",
        who: ["Lee"],
        where: "Austin",
      },
      {
        id: "b",
        taken: "2026-06-01T11:00:00",
        w: 4,
        h: 3,
        part: "p",
        delivery: "d",
        file: "B.jpg",
      },
    ],
  };
  await writeJson(localStorage(client), keys.gallery("lee"), gallery);
  return gallery;
};

describe("working out a cloud edit", { tags: ["smoke"] }, () => {
  test("sets, adds and takes off facts and tags, refusing what needs the file", () => {
    expect(applyChanges({} as never, [])).toEqual({});
    const out = applyChanges({ who: ["Ana"], what: undefined } as never, [
      edit([], { set: { title: "  Ice  ", alt: " ", scene: "Beach", what: undefined } }),
      edit([], { add: ["who|Ben", "who|Ana", "what|Ice"], remove: ["who|Ana"] }),
      edit([], { set: { who: ["Cy", "Cy"] } }),
    ]);
    expect(out).toMatchObject({
      title: "Ice",
      alt: undefined,
      scene: ["Beach"],
      who: ["Cy"],
      what: ["Ice"],
    });
    expect(() => applyChanges({} as never, [edit([], { set: { lat: "1" } })])).toThrow(
      "the exact place needs the picture's own file: attach its folder",
    );
    expect(() => applyChanges({} as never, [edit([], { set: { rating: "5" } })])).toThrow(
      "rating needs the picture's own file",
    );
    expect(() => applyChanges({} as never, [edit([], { add: ["who|"] })])).toThrow(
      "who| isn't a tag such as who|Family|Ana",
    );
    expect(() => applyChanges({} as never, [edit([], { add: ["title|x"] })])).toThrow(InputError);
    expect(() =>
      applyChanges({} as never, [edit([], { set: { alt: "x" } })], (f) => f === "who"),
    ).toThrow("alt needs the picture's own file");
    expect(factText(undefined)).toBe("");
    expect(factText(["a", "b"])).toBe("a; b");
    // Lightroom's organizing levels stay out of the record, as Sync leaves them out.
    expect(
      applyChanges({ who: [] } as never, [
        edit([], { add: ["who|[People]|Family|Ana", "who|[Unsorted]"] }),
        edit([], { set: { scene: ["[Places]|Beach"] } }),
      ]),
    ).toMatchObject({ who: ["Family|Ana"], scene: ["Beach"] });
  });

  test("makes a record file and a gallery photo from facts", () => {
    const f = imageEntry(1, {
      place: { town: "Ushuaia", country: "Argentina", pin: [-54.8, -68.3] },
    }) as unknown as RecordFile;
    const same = fileWith(f, {
      town: "Ushuaia",
      country: "Argentina",
      countryCode: "ar",
      taken: "2024-12-28 09:25:01",
      zone: "-03:00",
      release: "unlimited",
      who: ["Ana"],
    } as never);
    expect(same.place).toEqual({
      town: "Ushuaia",
      country: "Argentina",
      code: "AR",
      pin: [-54.8, -68.3],
    });
    expect(same.taken).toBe("2024-12-28T09:25:01-03:00");
    expect(same.tags).toEqual({ who: ["Ana"] });
    expect(same.release).toBe("unlimited");
    expect(() => fileWith(f, { country: "Argentina", countryCode: "ARG" } as never)).toThrow(
      "a country code is two letters, such as AR, not ARG",
    );
    const moved = fileWith(f, { town: "Puerto Williams", state: "Magallanes" } as never);
    expect(moved.place).toEqual({ town: "Puerto Williams", state: "Magallanes" });
    expect(moved).not.toHaveProperty("alt");
    expect(fileWith({ ...f, place: undefined } as RecordFile, {} as never)).not.toHaveProperty(
      "place",
    );
    expect(() => fileWith(f, { release: "maybe" } as never)).toThrow(
      "IMG_0001.jpg: a release is unlimited, limited, not needed, none, not maybe",
    );
    expect(() => fileWith(f, { taken: "yesterday" } as never)).toThrow(
      "IMG_0001.jpg: a time is YYYY-MM-DD HH:MM:SS, and a zone +HH:MM, not yesterday",
    );
    const photo = {
      id: "a",
      taken: "2026-06-01T10:00:00",
      w: 1,
      h: 1,
      part: "p",
      delivery: "d",
      file: "A.jpg",
      who: ["Lee"],
      where: "Austin",
    };
    expect(photoWith(photo, { what: ["Cake"], taken: "2026-06-01 12:00:00" } as never)).toEqual({
      id: "a",
      taken: "2026-06-01T12:00:00",
      w: 1,
      h: 1,
      part: "p",
      delivery: "d",
      file: "A.jpg",
      what: ["Cake"],
    });
    expect(photoWith(photo, { town: "Waco", who: ["Lee"] } as never)).toMatchObject({
      where: "Waco",
      taken: "2026-06-01T10:00:00",
    });
  });

  test("works out a record's changes, refusing a record left wrong or a person unreleased", async () => {
    await expect(planCloud(ANT, [edit(["1"], { set: { title: "x" } })], place)).rejects.toThrow(
      `${ANT} isn't on the site yet`,
    );
    await trip();
    const plan = await planCloud(
      ANT,
      [
        edit(["1", "2"], { set: { caption: "On the ice" }, add: ["what|Animals|Penguin"] }),
        // A target with a file here is the files' to change.
        {
          ...edit([], {}),
          targets: [
            { ref: { files: ["/pics/a.jpg"], cloud: { album: ANT, entry: "2" } }, was: {} },
          ],
          set: { title: "no" },
        },
        edit(["1"], { set: { title: "Seal" } }, "studio/albums/other"),
      ],
      place,
    );
    expect(plan.title).toBe("On the site: what and caption for 2 pictures");
    expect(plan.pictures.map((p) => [p.entry, p.changes])).toEqual([
      [
        "1",
        [
          { field: "what", from: "Animals|Seal", to: "Animals|Seal; Animals|Penguin" },
          { field: "caption", from: "", to: "On the ice" },
        ],
      ],
      [
        "2",
        [
          { field: "what", from: "", to: "Animals|Penguin" },
          { field: "caption", from: "", to: "On the ice" },
        ],
      ],
    ]);
    // An empty fact is kept as "", so an undo or write back clears it.
    expect(plan.pictures[0]?.was).toEqual({ what: ["Animals|Seal"], caption: "" });
    expect(plan.pictures[1]?.was).toEqual({ what: [], caption: "" });
    expect(JSON.parse(JSON.stringify(plan.pictures[1]?.was))).toEqual({ what: [], caption: "" });
    expect(plan.newTags).toContain("what|Animals|Penguin");
    const many = await planCloud(
      ANT,
      [edit(["1"], { set: { title: "A", headline: "B", caption: "C", alt: "D" } })],
      place,
    );
    expect(many.title).toBe("On the site: 4 facts for IMG_0001.jpg");
    await expect(planCloud(ANT, [edit(["1"], { set: { title: "Seal" } })], place)).rejects.toThrow(
      "no change to the site",
    );
    await expect(planCloud(ANT, [edit(["2"], { set: { alt: "" } })], place)).rejects.toThrow(
      "IMG_0002.jpg: every picture that is not a draft needs its alt",
    );
    await expect(
      planCloud(
        ANT,
        [edit(["2"], { set: { country: "" } }), edit(["1"], { set: { license: "x" } })],
        place,
      ),
    ).rejects.toThrow("license needs the picture's own file");
    await expect(planCloud(ANT, [edit(["1"], { add: ["who|Ana"] })], place)).rejects.toThrow(
      "IMG_0001.jpg names Ana with no model release: set its release, or keep it a draft",
    );
    // A draft may name anyone; so may a picture whose release covers it.
    expect(
      (await planCloud(ANT, [edit(["3"], { add: ["who|Ana"] })], place)).pictures,
    ).toHaveLength(1);
    expect(
      (
        await planCloud(
          ANT,
          [edit(["1"], { add: ["who|Ana"], set: { release: "unlimited" } })],
          place,
        )
      ).pictures,
    ).toHaveLength(1);
    await expect(planCloud("studio/albums/bad", [], place)).rejects.toThrow(InputError);
  });

  test("works out a client gallery's changes, which keep only tags, town and time", async () => {
    await expect(planCloud(LEE, [edit(["a"], { add: ["what|Cake"] }, LEE)], place)).rejects.toThrow(
      `${LEE} has no gallery in local`,
    );
    await lee();
    const plan = await planCloud(
      LEE,
      [edit(["a", "b"], { add: ["what|Cake"], set: { town: "Waco" } }, LEE)],
      place,
    );
    expect(plan.kind).toBe("gallery");
    expect((plan.next as Gallery).photos.map((p) => [p.what, p.where])).toEqual([
      [["Cake"], "Waco"],
      [["Cake"], "Waco"],
    ]);
    await expect(planCloud(LEE, [edit(["a"], { set: { alt: "x" } }, LEE)], place)).rejects.toThrow(
      "alt needs the picture's own file",
    );
    await expect(
      planCloud(LEE, [edit(["a"], { set: { town: "Austin" } }, LEE)], place),
    ).rejects.toThrow("no change to the site");
  });

  test("a client gallery's photos with new times or Scenes go back in order, in their parts", async () => {
    await lee();
    const plan = await planCloud(
      LEE,
      [
        edit(["a"], { set: { taken: "2026-06-01 12:00:00" }, add: ["scene|Dance"] }, LEE),
        edit(["b"], { add: ["scene|Dinner"] }, LEE),
      ],
      place,
    );
    const next = plan.next as Gallery;
    expect(next.photos.map((p) => [p.id, p.taken])).toEqual([
      ["b", "2026-06-01T11:00:00"],
      ["a", "2026-06-01T12:00:00"],
    ]);
    expect(next.parts.map((p) => p.title)).toEqual(["Dinner", "Dance"]);
    expect(next.photos.map((p) => p.part)).toEqual(next.parts.map((p) => p.id));
    // Other facts leave the day as it is.
    const town = await planCloud(LEE, [edit(["b"], { set: { town: "Waco" } }, LEE)], place);
    expect((town.next as Gallery).parts).toEqual([]);
  });
});

describe("writing a cloud edit", { tags: ["smoke"], timeout: 30_000 }, () => {
  test("writes the record and stamps the web copies, saying which it couldn't", async () => {
    const v = await trip();
    const plan = await planCloud(
      ANT,
      [
        edit(["1", "2"], {
          set: { title: "Fur seal", town: "Puerto Williams" },
          add: ["what|Animals|Penguin"],
        }),
      ],
      place,
    );
    const done = await writeCloud(plan, place, { by: "test" });
    expect(done).toMatchObject({ album: ANT, written: 2, stamped: 1, unstamped: ["2"] });
    expect(done.failed).toEqual([
      expect.stringMatching(/^studio\/albums\/antarctica\/02\/.*: it isn't on the host$/),
      expect.stringMatching(/^studio\/albums\/antarctica\/02\/.*: it isn't on the host$/),
    ]);
    const record = readRecord(ANT);
    expect(record?.runs[0]?.command).toBe("test");
    // A stamped file's copies go up under the version a sync would give it; one not stamped keeps
    // its own, so its copies stay where the site finds them.
    const one = record?.files[0] as RecordFile;
    expect(one.version).not.toBe(v[1]);
    // Never a version a sync gives, so a sync from the folder makes the copies afresh.
    expect(one.version).toBe(stampedVersion({ ...one, version: v[1] as string }));
    expect(one.version).not.toBe(versionOf(one, one));
    expect(record?.files[1]?.version).toBe(v[2]);
    expect(record?.files[0]).toMatchObject({
      title: "Fur seal",
      place: { town: "Puerto Williams", country: "Argentina", code: "AR" },
    });
    expect(record?.files[0]?.place).not.toHaveProperty("pin");
    const old = join(media, imageFile(`${ANT}/01`, v[1] as string, 480));
    expect(tagsOf(old, "-XMP-dc:Title")).not.toHaveProperty("XMP-dc:Title");
    const copy = join(media, imageFile(`${ANT}/01`, one.version, 480));
    const stamped = tagsOf(
      copy,
      "-XMP-dc:Title",
      "-XMP-photoshop:City",
      "-XMP-lr:HierarchicalSubject",
      "-ExifIFD:DateTimeOriginal",
      "-XMP-xmpRights:WebStatement",
    );
    expect(stamped).toMatchObject({
      // The license goes in as its address, as a sync writes it.
      "XMP-xmpRights:WebStatement": "https://creativecommons.org/licenses/by-nc/4.0/",
      "XMP-dc:Title": "Fur seal",
      "XMP-photoshop:City": "Puerto Williams",
      "XMP-lr:HierarchicalSubject": ["What|Animals|Seal", "What|Animals|Penguin"],
      "ExifIFD:DateTimeOriginal": "2024:12:28 09:25:01",
    });
    // A record changed since is refused.
    await expect(writeCloud(plan, place)).rejects.toThrow(
      `${ANT}'s record changed since the preview: preview it again`,
    );
  });

  test("says a copy exiftool can't write, and stops when asked", async () => {
    const v = await trip();
    const copy = join(media, imageFile(`${ANT}/01`, v[1] as string, 480));
    writeFileSync(copy, "not a picture");
    const plan = await planCloud(ANT, [edit(["1"], { set: { title: "x" } })], place);
    const done = await writeCloud(plan, place);
    expect(done.failed[0]).toMatch(/^studio\/albums\/antarctica\/01\/.*: /);
    expect(done.unstamped).toEqual(["1"]);
    expect(readFileSync(copy, "utf8")).toBe("not a picture");
    expect(readRecord(ANT)?.files[0]).toMatchObject({ title: "x", version: v[1] });
    // Stop leaves the record written and the copies said as not stamped, never half told.
    const again = await planCloud(ANT, [edit(["1"], { set: { title: "y" } })], place);
    const stop = new AbortController();
    stop.abort();
    const stopped = await writeCloud(again, place, { signal: stop.signal });
    expect(stopped).toMatchObject({ written: 1, stamped: 0, unstamped: ["1"] });
    expect(stopped.failed[0]).toMatch(/: stopped before it was stamped$/);
    expect(readRecord(ANT)?.files[0]?.title).toBe("y");
  });

  test("moves a film's poster with its stamped copies, and leaves a file whose copies say no less", async () => {
    const v = await trip({
      files: [
        imageEntry(1, { widths: [480], title: "Seal", release: "none" }),
        {
          n: 3,
          kind: "video",
          name: "MVI_0003.mp4",
          fingerprint: "b".repeat(64),
          version: "0123abcd",
          copies: [1080],
          draft: true,
        },
      ],
    });
    const film = join(media, filmFile(`${ANT}/03`, v[3] as string, 1080));
    mkdirSync(dirname(film), { recursive: true });
    video(dirname(film), basename(film));
    // A release isn't in the copies, so it stamps nothing.
    const version = v[1];
    const quiet = await planCloud(ANT, [edit(["1"], { set: { release: "unlimited" } })], place);
    expect(await writeCloud(quiet, place)).toMatchObject({ written: 1, stamped: 0, failed: [] });
    expect(readRecord(ANT)?.files[0]).toMatchObject({ release: "unlimited", version });
    // A film with no poster on the host keeps its version.
    const plan = await planCloud(ANT, [edit(["3"], { set: { title: "Ice" } })], place);
    const missing = await writeCloud(plan, place);
    expect(missing.unstamped).toEqual(["3"]);
    expect(missing.failed).toEqual([
      `${posterFile(`${ANT}/03`, v[3] as string)}: it isn't on the host`,
    ]);
    writeFileSync(join(media, posterFile(`${ANT}/03`, v[3] as string)), "poster");
    const berg = await planCloud(ANT, [edit(["3"], { set: { title: "Berg" } })], place);
    const done = await writeCloud(berg, place);
    expect(done).toMatchObject({ written: 1, stamped: 1, unstamped: [] });
    const now = readRecord(ANT)?.files[1] as RecordFile;
    expect(readFileSync(join(media, posterFile(`${ANT}/03`, now.version)), "utf8")).toBe("poster");
    expect(
      tagsOf(join(media, filmFile(`${ANT}/03`, now.version, 1080)), "-XMP-dc:Title"),
    ).toMatchObject({ "XMP-dc:Title": "Berg" });
    // Stopped once the film's copy is up but before its poster moved: the record keeps the
    // version whose poster is there.
    const stop = new AbortController();
    const host = localStorage(media);
    const halting: CloudPlace = {
      ...place,
      media: () => ({
        ...host,
        bytes: (key: string) => host.bytes(key),
        put: async (...args: Parameters<typeof host.put>) => {
          await host.put(...args);
          stop.abort();
        },
      }),
    };
    const floe = await planCloud(ANT, [edit(["3"], { set: { title: "Floe" } })], place);
    const cut = await writeCloud(floe, halting, { signal: stop.signal });
    expect(cut).toMatchObject({ stamped: 1, unstamped: ["3"] });
    expect(cut.failed).toEqual([
      `${posterFile(`${ANT}/03`, now.version)}: stopped before it was moved`,
    ]);
    expect(readRecord(ANT)?.files[1]).toMatchObject({ title: "Floe", version: now.version });
  });

  test("refuses to write over a record changed while its copies were stamped", async () => {
    await trip();
    const host = localStorage(media);
    const busy: CloudPlace = {
      ...place,
      media: () => ({
        ...host,
        bytes: (key: string) => host.bytes(key),
        put: async (...args: Parameters<typeof host.put>) => {
          await host.put(...args);
          // Someone commits the record meanwhile.
          putRecord(site, ANT, {
            kind: "album",
            next: 2,
            files: [imageEntry(1, { widths: [480] })],
          });
        },
      }),
    };
    const plan = await planCloud(
      ANT,
      [edit(["1"], { set: { title: "Ice", what: ["Animals|Krill"] } })],
      place,
    );
    expect(plan.newTags).toEqual(["what|Animals|Krill"]);
    const lists = readFileSync(join(site, "src/content/site.yaml"), "utf8");
    const begin = vi.fn<() => void>();
    await expect(writeCloud(plan, busy, { begin })).rejects.toThrow(
      `${ANT}'s record changed while its copies were stamped: preview it again`,
    );
    expect(readRecord(ANT)?.files[0]?.title).toBeUndefined();
    // Its copies had begun to change, so it isn't one to run again; its new tag never joined
    // the site's lists, since the record that names it wasn't written.
    expect(begin).toHaveBeenCalledTimes(1);
    expect(readFileSync(join(site, "src/content/site.yaml"), "utf8")).toBe(lists);
    // Refused before anything changed, it has not begun.
    await expect(writeCloud(plan, place, { begin })).rejects.toThrow(
      `${ANT}'s record changed since the preview: preview it again`,
    );
    expect(begin).toHaveBeenCalledTimes(1);
  });

  test("leaves a record file as it was when its facts go round unchanged", async () => {
    await trip();
    for (const f of readRecord(ANT)?.files ?? [])
      expect(JSON.stringify(fileWith(f, cloudValues(recordFacts(f))))).toBe(JSON.stringify(f));
  });

  test("writes a client gallery's gallery.json only", async () => {
    await lee();
    const plan = await planCloud(LEE, [edit(["b"], { add: ["who|Lee"] }, LEE)], place);
    expect(await writeCloud(plan, place)).toEqual({
      album: LEE,
      written: 1,
      stamped: 0,
      failed: [],
      unstamped: [],
    });
    const now = await readJson<Gallery>(localStorage(client), keys.gallery("lee"));
    expect(now?.photos[1]?.who).toEqual(["Lee"]);
    await expect(writeCloud(plan, place)).rejects.toThrow(
      `${LEE} changed since the preview: preview it again`,
    );
    // Another write that lands between the check and this write: this one writes nothing.
    await lee();
    const again = await planCloud(LEE, [edit(["b"], { add: ["who|Ana"] }, LEE)], place);
    const racing = {
      ...place,
      client: () => ({ ...localStorage(client), putIf: async () => false }),
    };
    await expect(writeCloud(again, racing)).rejects.toThrow(
      `${LEE} changed since the preview: preview it again`,
    );
    expect(
      (await readJson<Gallery>(localStorage(client), keys.gallery("lee")))?.photos[1]?.who,
    ).toBeUndefined();
  });

  test("stamps a film's copies and knows a download has none", () => {
    const film = {
      n: 3,
      kind: "video",
      name: "M.mp4",
      version: "0123abcd",
      copies: [1080],
      taken: "2024-12-28T09:25:01-03:00",
    } as unknown as RecordFile;
    expect(copiesOf(ANT, film)).toEqual([
      { key: filmFile(`${ANT}/03`, "0123abcd", 1080), type: "video/mp4" },
    ]);
    expect(restampArgs(film)).toContain("-XMP-exif:DateTimeOriginal=2024:12:28 09:25:01-03:00");
    expect(restampArgs({ ...film, taken: undefined } as unknown as RecordFile)).not.toContain(
      "-XMP-exif:DateTimeOriginal=2024:12:28 09:25:01-03:00",
    );
    expect(
      restampArgs({ ...film, kind: "image", taken: undefined } as unknown as RecordFile),
    ).toContain("-ExifIFD:DateTimeOriginal=");
    // A named place, and the usage terms, taken away since leave the copy: each tag the writer
    // may set is cleared before the facts are written again.
    const cleared = restampArgs(film).filter((a) => a.endsWith("="));
    expect(cleared).toEqual(expect.arrayContaining(SHARED_TAGS.map((t) => `-${t}=`)));
    expect(cleared).toContain("-XMP-iptcCore:Location=");
    const full = sharedArgs(
      {
        location: "The pier",
        town: "T",
        state: "S",
        country: "C",
        countryCode: "CC",
        title: "t",
        headline: "h",
        caption: "c",
        alt: "a",
        creator: "m",
        credit: "cr",
        copyright: "r",
        who: [],
        what: [],
        scene: [],
        keywords: [],
      },
      {
        license: "l",
        usage: "u",
        software: "s",
        tags: { who: ["Mark"], what: ["x"], scene: ["y"] },
      },
    );
    // The list is the writer's own: no tag is written that it doesn't name.
    expect([...new Set(full.map((a) => a.slice(1, a.indexOf("="))))].toSorted()).toEqual(
      [...SHARED_TAGS].toSorted(),
    );
    expect(copiesOf(ANT, { ...film, kind: "file" } as unknown as RecordFile)).toEqual([]);
    expect(copiesOf(ANT, { ...film, copies: undefined } as unknown as RecordFile)).toEqual([]);
    expect(copiesOf(ANT, { ...film, kind: "image" } as unknown as RecordFile)).toEqual([]);
    // An HDR picture's HDR copies are restamped too, after its WebP.
    const hdr = { ...film, kind: "image", widths: [480], hdr: true } as unknown as RecordFile;
    expect(copiesOf(ANT, hdr)).toEqual([
      { key: imageFile(`${ANT}/03`, "0123abcd", 480), type: "image/webp" },
      { key: hdrFile(`${ANT}/03`, "0123abcd", 480), type: "image/jpeg" },
    ]);
  });

  test("finds the cloud as .env names it", () => {
    vi.stubEnv("MANAGE_DRIVER", "");
    vi.stubEnv("MANAGE_CLIENT_DIR", client);
    vi.stubEnv("CI", "");
    const own = placeFromEnv(tool, false);
    expect(own.client().name).toContain("local");
    // A public picture's copies are written nowhere but the staging folder, for Publish.
    expect(() => own.media()).toThrow("none is set");
    vi.stubEnv("MANAGE_STAGED", client);
    expect(own.media().name).toContain(`staged in local (${client})`);
  });
});

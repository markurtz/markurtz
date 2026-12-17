// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Client galleries through sync, into a local private bucket (MEDIA_CLIENT_DIR), with fixture
// photos made here.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { keys, type Gallery, type Photo } from "@markurtz/media-contract/gallery";
import { main } from "../../../src/cli.ts";
import { Output } from "../../../src/shared/output.ts";
import { localStorage } from "../../../src/storage.ts";
import {
  defaultYaml,
  galleryDiff,
  galleryOf,
  idOf,
  partsOf,
  photoId,
  readYaml,
  sendGallery,
  sendZip,
  zipBytes,
  wallTime,
  type Shot,
  type ShotTags,
} from "../../../src/sync/gallery.ts";
import { clientFromEnv } from "../../../src/shared/client.ts";
import type { Upload } from "../../../src/sync/record.ts";
import { other, photo, scratch, video } from "../../helpers/media.ts";
import { siteCopy } from "../../helpers/site.ts";
import { sink } from "../shared/output.test.ts";

let bucket = "";

const run = async (args: string[], answer?: boolean) => {
  const out = sink();
  const err = sink();
  const code = await main(args, out, err, async () => answer);
  return { code, out: out.text, err: err.text };
};

const G = "studio/clients/lee-party";
const galleryJson = (id = "lee-party"): Gallery =>
  JSON.parse(readFileSync(join(bucket, keys.gallery(id)), "utf8")) as Gallery;
const has = (key: string): boolean => existsSync(join(bucket, key));

const at = (when: string) => ({ "ExifIFD:DateTimeOriginal": when });

/** A folder of three party photos. */
const party = async (): Promise<string> => {
  const d = join(scratch(), "Lee party");
  mkdirSync(d);
  await photo(d, "p1.jpg", at("2026:06:14 18:00:00"), { color: "#111111" });
  await photo(d, "p2.jpg", at("2026:06:14 19:00:00"), { color: "#222222", width: 32, height: 48 });
  await photo(d, "p3.jpg", at("2026:06:14 20:00:00"), { color: "#333333" });
  return d;
};

beforeEach(() => {
  bucket = scratch();
  vi.stubEnv("MEDIA_SITE", siteCopy());
  vi.stubEnv("MEDIA_DRIVER", "");
  vi.stubEnv("MEDIA_CLIENT_DIR", bucket);
  vi.stubEnv("CI", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const shot = (file: string, taken: string, before?: Photo, tags?: ShotTags): Shot => ({
  file,
  taken,
  fp: file,
  w: 60,
  h: 40,
  tags,
  before,
});

/** A photo for partsOf, with its Scene keywords if any. */
const scened = (file: string, scene?: string[]) => ({
  file,
  tags: scene ? { scene } : undefined,
});

/** A folder file, as the diff sees it. */
const upload = (name: string, fingerprint: string) => ({ name, fingerprint }) as Upload;
/** A gallery photo, with or without its fingerprint. */
const pic = (file: string, fp?: string): Photo => ({
  id: file,
  taken: "",
  w: 1,
  h: 1,
  part: "x",
  delivery: "1",
  file,
  ...(fp ? { fp } : {}),
});

describe("the gallery's parts", { tags: ["smoke"] }, () => {
  test("ids, ranges and times", () => {
    expect(idOf("  Alex & Sam!  ")).toBe("alex-sam");
    expect(photoId("DSC 01.JPG", new Set(["dsc-01"]))).toBe("dsc-01-2");
    expect(photoId("!!!.jpg", new Set())).toBe("photo");
    // A suffix never takes an id past the Worker's 64 characters.
    const long = "a".repeat(70);
    const second = photoId(`${long}.jpg`, new Set(["a".repeat(64)]));
    expect(second).toBe(`${"a".repeat(62)}-2`);
    expect(photoId(`${"a".repeat(62)}-x.jpg`, new Set([`${"a".repeat(62)}-x`]))).toBe(
      `${"a".repeat(62)}-2`,
    );
    expect(wallTime("2026-06-14 18:00:00.25")).toBe("2026-06-14T18:00:00");
  });

  test("a folder with no gallery.yaml is named after itself, dated by its first photo", () => {
    expect(
      defaultYaml("/x/2026-06 Lee party", [
        shot("b", "2026-06-15T10:00:00"),
        shot("a", "2026-06-14T09:00:00"),
      ]),
    ).toEqual({ title: "Lee party", date: "2026-06-14" });
    expect(defaultYaml("/x/2026-06", [shot("a", "2026-06-14T09:00:00")]).title).toBe("2026-06");
  });

  test("gallery.yaml is checked", () => {
    const d = scratch();
    expect(readYaml(d)).toBeUndefined();
    writeFileSync(join(d, "gallery.yaml"), "cover: a.jpg\n");
    expect(readYaml(d)).toEqual({ cover: "a.jpg" });
    // Parts and tags come from the photos' keywords now.
    writeFileSync(join(d, "gallery.yaml"), "title: Lee\ndate: 2026-06-14\nparts: []\n");
    expect(() => readYaml(d)).toThrow(/parts/);
    writeFileSync(join(d, "gallery.yaml"), "- not a gallery\n");
    expect(() => readYaml(d)).toThrow(/the file/);
  });

  test("parts are top-level Scenes in capture order; a photo with none stays put", () => {
    expect(
      partsOf(
        [
          scened("a"),
          scened("b", ["Ceremony|Vows"]),
          scened("c"),
          scened("d", ["Reception|First dance", "Ceremony"]),
          scened("e", ["Reception", "Ceremony"]),
          scened("f", ["Toasts", "Ceremony"]),
          scened("g", ["Ceremony|Recessional"]),
        ],
        "Lee",
      ),
    ).toEqual({
      titles: ["Lee", "Ceremony", "Reception", "Ceremony"],
      partOf: new Map([
        ["a", 0],
        ["b", 1],
        ["c", 1],
        // The most specific Scene wins; on a tie the part stays, else the first by name.
        ["d", 2],
        ["e", 2],
        ["f", 3],
        // The day comes back to a Scene: a part of its own.
        ["g", 3],
      ]),
    });
    expect(partsOf([scened("a", ["B", "A"])], "Lee").titles).toEqual(["A"]);
  });

  test("parts, tags, deliveries and the cover", () => {
    const yaml = { title: "Lee", place: "Garden", date: "2026-06-14", cover: "b" };
    const before: Photo = {
      id: "old-a",
      taken: "",
      w: 1,
      h: 1,
      part: "day",
      delivery: "1",
      file: "a",
    };
    const g = galleryOf(
      "lee",
      yaml,
      [
        shot("c", "2026-06-14T20:00:00", undefined, {
          scene: ["Night|Fire"],
          who: ["Lee family|Lee"],
          where: "Porch",
        }),
        shot("a", "2026-06-14T18:00:00", before, { scene: ["Day"], where: "Lawn" }),
        shot("b", "2026-06-14T19:00:00", undefined, { what: ["Cake"], who: [] }),
      ],
      {
        id: "lee",
        title: "",
        date: "",
        cover: "old-a",
        parts: [],
        deliveries: [{ id: "1", date: "2026-06-01" }],
        photos: [before],
      },
      "2026-06-20",
    );
    expect(
      g.photos.map((p) => [p.id, p.part, p.delivery, p.where, p.who, p.what, p.scene]),
    ).toEqual([
      ["old-a", "day", "1", "Lawn", undefined, undefined, ["Day"]],
      ["b", "day", "2", undefined, undefined, ["Cake"], undefined],
      ["c", "night", "2", "Porch", ["Lee family|Lee"], undefined, ["Night|Fire"]],
    ]);
    expect(g).toMatchObject({
      place: "Garden",
      cover: "b",
      deliveries: [{ id: "1" }, { id: "2", date: "2026-06-20" }],
    });
    expect(g.parts).toEqual([
      { id: "day", title: "Day" },
      { id: "night", title: "Night" },
    ]);
    const shots = [shot("a", "2026-06-14T18:00:00"), shot("c", "2026-06-14T20:00:00")];
    expect(() => galleryOf("lee", { ...yaml, cover: "q" }, shots, undefined, "")).toThrow(
      /cover q/,
    );
    const plain = galleryOf("lee", { title: "t", date: "2026-06-14" }, shots, undefined, "d");
    expect(plain).toMatchObject({ cover: "a", parts: [{ id: "t", title: "t" }] });
    const back = galleryOf(
      "lee",
      { title: "t", date: "2026-06-14" },
      [
        shot("a", "2026-06-14T18:00:00", undefined, { scene: ["Dancing"] }),
        shot("b", "2026-06-14T19:00:00", undefined, { scene: ["Cake"] }),
        shot("c", "2026-06-14T20:00:00", undefined, { scene: ["Dancing"] }),
      ],
      undefined,
      "d",
    );
    expect(back.parts.map((p) => p.id)).toEqual(["dancing", "cake", "dancing-2"]);
    expect(back.photos.map((p) => p.part)).toEqual(["dancing", "cake", "dancing-2"]);
  });

  test("each file's outcome", () => {
    const prev = {
      id: "g",
      photos: [
        pic("same", "1"),
        pic("old", "2"),
        pic("edit", "3"),
        pic("legacy"),
        pic("broken", "5"),
        pic("gone", "6"),
      ],
    } as unknown as Gallery;
    const hosted = new Set(
      ["same", "old", "edit", "legacy", "gone"].flatMap((id) => [
        keys.original("g", id),
        keys.size("g", "thumb", id),
        keys.size("g", "web", id),
        keys.size("g", "crop", id),
      ]),
    );
    const steps = galleryDiff(
      [
        upload("same", "1"),
        upload("new-name", "2"),
        upload("edit", "9"),
        upload("legacy", "4"),
        upload("broken", "5"),
        upload("fresh", "7"),
        upload("twin", "1"),
      ],
      prev,
      hosted,
    );
    expect(steps.map((s) => [s.upload?.name ?? s.before?.file, s.outcome])).toEqual([
      ["same", "same"],
      ["new-name", "renamed"],
      ["edit", "re-edited"],
      ["legacy", "re-edited"],
      ["broken", "repaired"],
      ["fresh", "new"],
      ["twin", "new"],
      ["gone", "missing"],
    ]);
    expect(galleryDiff([upload("a", "1")], undefined, new Set())).toEqual([
      { outcome: "new", upload: expect.anything() },
    ]);
  });

  test("two files with the same pixels keep their own photos, and an old name goes to no new photo", () => {
    const prev = {
      id: "g",
      photos: [pic("a", "1"), pic("b", "1"), pic("c", "3")],
    } as unknown as Gallery;
    const hosted = new Set(
      ["a", "b", "c"].flatMap((id) => [
        keys.original("g", id),
        keys.size("g", "thumb", id),
        keys.size("g", "web", id),
        keys.size("g", "crop", id),
      ]),
    );
    const steps = galleryDiff(
      [upload("a", "1"), upload("b", "1"), upload("d", "3"), upload("c", "4")],
      prev,
      hosted,
    );
    expect(steps.map((s) => [s.upload?.name, s.outcome, s.before?.id])).toEqual([
      ["a", "same", "a"],
      ["b", "same", "b"],
      ["d", "renamed", "c"],
      ["c", "new", undefined],
    ]);
  });

  test("a zip too big for one upload doesn't go up", async () => {
    const d = await party();
    const storage = localStorage(scratch());
    expect(await sendZip(storage, "g", [join(d, "p1.jpg")], 1)).toBe(false);
    expect(await sendZip(storage, "g", [join(d, "p1.jpg")])).toBe(true);
    // The estimate is never under the real zip, so a zip it lets through fits.
    const files = ["p1.jpg", "p2.jpg", "p3.jpg"].map((f) => join(d, f));
    const dir = scratch();
    expect(await sendZip(localStorage(dir), "all", files)).toBe(true);
    const real = statSync(join(dir, keys.zip("all"))).size;
    expect(zipBytes(files)).toBeGreaterThanOrEqual(real);
    expect(zipBytes(files)).toBeLessThan(real + 2048);
  });

  test("a gallery's name must fit the Worker's", async () => {
    const ctx = {
      flags: {},
      words: [],
      output: new Output({ json: false, quiet: true }, sink(), sink()),
    };
    await expect(
      sendGallery(
        ctx,
        undefined as never,
        clientFromEnv(false),
        ["x/a.jpg"],
        "studio/clients/Bad_Name",
      ),
    ).rejects.toThrow(/lowercase letters/);
  });
});

describe("media sync --to gallery", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("sends a folder, then only what changed, delivery by delivery", async () => {
    const d = await party();
    const dry = await run(["sync", d, "--to", "gallery", "lee-party", "--dry-run"]);
    expect(dry).toMatchObject({ code: 0 });
    expect(dry.out).toMatch(/new +p1\.jpg/);
    expect(dry.out).toContain("Dry run: nothing was sent.");
    expect(has(keys.gallery("lee-party"))).toBe(false);
    expect((await run(["sync", d, "--to", G], false)).out).toContain("Nothing sent.");

    const sent = await run(["sync", d, "--to", G, "--yes", "--json"]);
    expect(sent.code).toBe(0);
    expect(JSON.parse(sent.out)).toMatchObject({
      items: [{ path: G, rule: "every picture", counts: { new: 3 }, sent: true }],
    });
    let g = galleryJson();
    expect(g).toMatchObject({
      id: "lee-party",
      title: "Lee party",
      date: "2026-06-14",
      cover: "p1",
    });
    expect(g.photos.map((p) => [p.id, p.w, p.h, p.delivery])).toEqual([
      ["p1", 48, 32, "1"],
      ["p2", 32, 48, "1"],
      ["p3", 48, 32, "1"],
    ]);
    expect(g.photos[0]?.fp).toMatch(/^[0-9a-f]{64}$/);
    for (const k of ["thumb", "web", "crop"] as const)
      expect(has(keys.size("lee-party", k, "p2"))).toBe(true);
    expect(has(keys.original("lee-party", "p2"))).toBe(true);
    expect(has(keys.zip("lee-party"))).toBe(true);

    const again = await run(["sync", d, "--to", G]);
    expect(again.out).toContain("3 same. Nothing to send.");

    // A new photo, a re-edit and a rename.
    await photo(d, "p4.jpg", at("2026:06:14 21:00:00"), { color: "#444444" });
    await photo(d, "p1.jpg", at("2026:06:14 18:00:00"), { color: "#999999" });
    rmSync(join(d, "p3.jpg"));
    await photo(d, "p3-final.jpg", at("2026:06:14 20:00:00"), { color: "#333333" });
    const more = await run(["sync", d, "--to", G, "--yes"]);
    expect(more.out).toMatch(/re-edited +p1\.jpg/);
    expect(more.out).toMatch(/renamed +p3-final\.jpg \(was p3\.jpg\)/);
    expect(more.out).toContain("1 new, 1 re-edited, 1 same, 1 renamed. Sent 2 photos.");
    g = galleryJson();
    expect(g.deliveries.map((x) => x.id)).toEqual(["1", "2"]);
    expect(g.photos.map((p) => [p.id, p.file, p.delivery])).toEqual([
      ["p1", "p1.jpg", "1"],
      ["p2", "p2.jpg", "1"],
      ["p3", "p3-final.jpg", "1"],
      ["p4", "p4.jpg", "2"],
    ]);
    const runs = JSON.parse(
      readFileSync(join(bucket, "galleries/lee-party/runs.json"), "utf8"),
    ) as { files: object }[];
    expect(runs).toHaveLength(2);
    expect(runs[0]?.files).toMatchObject({ "p4.jpg": "new", "p1.jpg": "re-edited" });
  });

  test("a photo gone from the folder stays, a missing file is repaired, and an old gallery gets its fingerprints", async () => {
    const d = await party();
    await run(["sync", d, "--to", G, "--yes"]);
    rmSync(join(d, "p3.jpg"));
    rmSync(join(bucket, keys.size("lee-party", "web", "p2")));
    const kept = await run(["sync", d, "--to", G, "--yes"]);
    expect(kept.out).toMatch(/missing +p3\.jpg/);
    expect(kept.out).toContain(
      "1 photo not in the folder stay in the gallery; to take them out: media sync remove",
    );
    expect(kept.out).toMatch(/repaired +p2\.jpg/);
    expect(has(keys.size("lee-party", "web", "p2"))).toBe(true);
    expect(galleryJson().photos).toHaveLength(3);

    // A photo sent before fingerprints were kept; and with a photo missing, a changed gallery has no zip.
    const g = galleryJson();
    writeFileSync(
      join(bucket, keys.gallery("lee-party")),
      JSON.stringify({
        ...g,
        photos: g.photos.map((p) => (p.id === "p1" ? Object.assign({}, p, { fp: undefined }) : p)),
      }),
    );
    await photo(d, "p0.jpg", at("2026:06:14 17:00:00"), { color: "#555555" });
    const legacy = await run(["sync", d, "--to", G, "--yes"]);
    // Its pixels can't be compared, so it goes again.
    expect(legacy.out).toMatch(/re-edited +p1\.jpg/);
    expect(legacy.out).toContain('"Download all" goes photo by photo');
    expect(has(keys.zip("lee-party"))).toBe(false);
    expect(galleryJson().photos.find((p) => p.id === "p1")?.fp).toMatch(/^[0-9a-f]{64}$/);

    // A missing photo with no fingerprint changes nothing, and gets no empty one written.
    const h = galleryJson();
    writeFileSync(
      join(bucket, keys.gallery("lee-party")),
      JSON.stringify({
        ...h,
        photos: h.photos.map((p) => (p.id === "p0" ? Object.assign({}, p, { fp: undefined }) : p)),
      }),
    );
    rmSync(join(d, "p0.jpg"));
    expect((await run(["sync", d, "--to", G, "--yes"])).out).toContain("Nothing to send.");
    expect(galleryJson().photos.find((p) => p.id === "p0")).not.toHaveProperty("fp");
  });

  test("Lightroom keywords make the parts and tags, and a rule picks photos", async () => {
    const d = await party();
    const tagged = (time: string, keywords: string[], extra = {}) => ({
      ...at(time),
      "XMP-lr:HierarchicalSubject": keywords,
      "XMP-photoshop:City": "Austin",
      ...extra,
    });
    await photo(
      d,
      "p1.jpg",
      tagged("2026:06:14 18:00:00", ["Scene|Dinner|Toasts", "Who|Lee family|Lee"]),
      {
        color: "#111111",
      },
    );
    await photo(d, "p3.jpg", tagged("2026:06:14 20:00:00", ["Scene|Dancing", "What|Cake"]), {
      color: "#333333",
    });
    writeFileSync(join(d, "gallery.yaml"), "title: Lee turns 30\n");
    await photo(d, "p9.jpg", { ...at("2026:06:14 22:00:00"), "XMP-xmp:Rating": 5 });
    const r = await run(["sync", d, "--to", G, "--rating", "5+", "--yes"]);
    expect(r.out).toContain("rule: 5+ stars");
    expect(r.out).toMatch(/kept +.*p1\.jpg: it doesn't pass/);
    const all = await run(["sync", d, "--to", G, "--all", "--yes"]);
    expect(all.code).toBe(0);
    const g = galleryJson();
    expect(g).toMatchObject({
      title: "Lee turns 30",
      date: "2026-06-14",
      parts: [{ id: "dinner" }, { id: "dancing" }],
    });
    expect(g.photos.map((p) => [p.file, p.part, p.who, p.what, p.scene, p.where])).toEqual([
      ["p1.jpg", "dinner", ["Lee family|Lee"], undefined, ["Dinner|Toasts"], "Austin"],
      ["p2.jpg", "dinner", undefined, undefined, undefined, undefined],
      ["p3.jpg", "dancing", undefined, ["Cake"], ["Dancing"], "Austin"],
      ["p9.jpg", "dancing", undefined, undefined, undefined, undefined],
    ]);
  });

  test("keeps what a gallery doesn't take, and sends nothing when nothing is left", async () => {
    const d = join(scratch(), "Lee");
    mkdirSync(d);
    other(d, "plans.3mf");
    await photo(d, "notime.jpg");
    renameSync(await photo(d, "phone.jpg", at("2026:06:14 18:00:00")), join(d, "phone.heic"));
    const r = await run(["sync", d, "--to", G, "--yes"]);
    expect(r.out).toContain(
      "plans.3mf: a client gallery takes pictures and films only, so it stays",
    );
    expect(r.out).toContain("notime.jpg: it has no capture time; set one with media meta fix");
    expect(r.out).toContain("phone.heic: export it as a JPEG to send it");
    expect(r.out).toContain("no photos to send.");
  });

  test("a film goes up as 1080p (and 4K) copies, its sizes made from its poster", async () => {
    const d = await party();
    video(
      d,
      "toast.mp4",
      { "Keys:CreationDate": "2026:06:14 18:30:00-05:00" },
      { color: "#884422", width: 64, height: 36 },
    );
    const r = await run(["sync", d, "--to", G, "--yes"]);
    expect(r.out).toContain("4 new. Sent 4 photos.");
    const film = galleryJson().photos.find((p) => p.file === "toast.mp4") as Photo;
    expect(film).toMatchObject({
      id: "toast",
      w: 64,
      h: 36,
      film: { copies: [1080], duration: "0:01" },
    });
    expect(has(keys.film("lee-party", "toast", 1080))).toBe(true);
    for (const k of ["thumb", "web", "crop"] as const)
      expect(has(keys.size("lee-party", k, "toast"))).toBe(true);
    expect(has(keys.original("lee-party", "toast"))).toBe(true);
    // A film kept as it was stays a film; one taken out loses its copies too.
    expect((await run(["sync", d, "--to", G])).out).toContain("4 same. Nothing to send.");
    rmSync(join(bucket, keys.film("lee-party", "toast", 1080)));
    expect((await run(["sync", d, "--to", G, "--yes"])).out).toMatch(/repaired +toast\.mp4/);
    expect(galleryJson().photos.find((p) => p.id === "toast")?.film).toEqual({
      copies: [1080],
      duration: "0:01",
    });
    rmSync(join(d, "toast.mp4"));
    expect((await run(["sync", d, "--to", G, "--yes"])).out).toMatch(/missing +toast\.mp4/);
    expect(galleryJson().photos.find((p) => p.id === "toast")?.film).toBeDefined();
    expect((await run(["sync", "remove", G, "toast.mp4", "--yes"])).code).toBe(0);
    expect(has(keys.film("lee-party", "toast", 1080))).toBe(false);
  });

  test("a gallery.yaml edit alone updates the gallery, and a gallery with no zip isn't asked about again", async () => {
    const d = await party();
    await run(["sync", d, "--to", G, "--yes"]);
    writeFileSync(join(d, "gallery.yaml"), "title: Lee turns 30\ndate: 2026-06-14\n");
    const dry = await run(["sync", d, "--to", G, "--dry-run"]);
    expect(dry.out).toContain("details  gallery.yaml changed the gallery's details");
    expect(dry.out).toContain("Dry run: nothing was sent.");
    const edited = await run(["sync", d, "--to", G, "--yes"]);
    expect(edited.out).toContain("3 same. Sent 0 photos.");
    expect(galleryJson().title).toBe("Lee turns 30");
    expect((await run(["sync", d, "--to", G])).out).toContain("3 same. Nothing to send.");

    // With a photo gone from the folder there can be no zip, so nothing is left to do.
    rmSync(join(d, "p3.jpg"));
    rmSync(join(bucket, keys.zip("lee-party")));
    expect((await run(["sync", d, "--to", G])).out).toContain("Nothing to send.");
    // Back in the folder, the zip is made again.
    await photo(d, "p3.jpg", at("2026:06:14 20:00:00"), { color: "#333333" });
    const zipped = await run(["sync", d, "--to", G, "--yes"]);
    expect(zipped.out).not.toContain("Nothing to send.");
    expect(has(keys.zip("lee-party"))).toBe(true);
  });

  test("an empty folder, or photos in subfolders, are refused before anything is read", async () => {
    const empty = join(scratch(), "Empty");
    mkdirSync(empty);
    expect(await run(["sync", empty, "--to", G, "--yes"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("no files in"),
    });
    const d = await party();
    mkdirSync(join(d, "More"));
    await photo(join(d, "More"), "p1.jpg", at("2026:06:14 23:00:00"));
    expect(await run(["sync", d, "--to", G, "--yes"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("sent from one folder, with no subfolders"),
    });
    // A folder whose photos are all in one subfolder is named by that subfolder instead.
    rmSync(join(d, "More"), { recursive: true });
    expect(await run(["sync", dirname(d), "--to", G, "--yes"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("so name that folder"),
    });
    expect(has(keys.gallery("lee-party"))).toBe(false);
  });

  test("--dev uses the dev bucket where there is one, and its hints keep --dev", async () => {
    const d = await party();
    const first = await run(["sync", d, "--to", G, "--dev", "--yes"]);
    expect(first.code).toBe(0);
    expect(first.out).toContain(`media catalog link ${G} --dev`);
    rmSync(join(d, "p3.jpg"));
    expect((await run(["sync", d, "--to", G, "--dev"])).out).toContain(
      `media sync remove ${G} <file names> --dev`,
    );
    expect(clientFromEnv(true).dev).toBe(true);
  });

  test("a new photo never takes a removed photo's id", async () => {
    const d = await party();
    await run(["sync", d, "--to", G, "--yes"]);
    expect((await run(["sync", "remove", G, "p1.jpg", "--yes"])).code).toBe(0);
    await photo(d, "p1.jpg", at("2026:06:14 18:00:00"), { color: "#777777" });
    expect((await run(["sync", d, "--to", G, "--yes"])).out).toMatch(/new +p1\.jpg/);
    expect(galleryJson().photos.find((p) => p.file === "p1.jpg")?.id).toBe("p1-2");
  });

  test("a renamed photo that needed repair makes the zip again, with its new name", async () => {
    const d = await party();
    await run(["sync", d, "--to", G, "--yes"]);
    renameSync(join(d, "p2.jpg"), join(d, "p2-final.jpg"));
    rmSync(join(bucket, keys.size("lee-party", "web", "p2")));
    expect((await run(["sync", d, "--to", G, "--yes"])).out).toMatch(/repaired +p2-final\.jpg/);
    const names = execFileSync("unzip", ["-Z1", join(bucket, keys.zip("lee-party"))], {
      encoding: "utf8",
    });
    expect(names).toContain("p2-final.jpg");
    expect(names).not.toContain("p2.jpg\n");
  });

  test("a re-edited film loses the copies its new version doesn't have", async () => {
    const d = await party();
    video(d, "toast.mp4", { "Keys:CreationDate": "2026:06:14 18:30:00-05:00" });
    await run(["sync", d, "--to", G, "--yes"]);
    // As if the film had gone up in 4K before.
    const g = galleryJson();
    writeFileSync(
      join(bucket, keys.gallery("lee-party")),
      JSON.stringify({
        ...g,
        photos: g.photos.map((p) =>
          p.id === "toast"
            ? Object.assign({}, p, { film: { copies: [1080, 2160], duration: "0:01" } })
            : p,
        ),
      }),
    );
    writeFileSync(join(bucket, keys.film("lee-party", "toast", 2160)), "4k");
    rmSync(join(d, "toast.mp4"));
    video(
      d,
      "toast.mp4",
      { "Keys:CreationDate": "2026:06:14 18:30:00-05:00" },
      { color: "#224488" },
    );
    expect((await run(["sync", d, "--to", G, "--yes"])).out).toMatch(/re-edited +toast\.mp4/);
    expect(has(keys.film("lee-party", "toast", 2160))).toBe(false);
    expect(has(keys.film("lee-party", "toast", 1080))).toBe(true);
  });

  test("a film named like a still, and a file too big for one upload, stay with a reason", async () => {
    const d = await party();
    await photo(d, "clip.jpg", at("2026:06:14 18:10:00"));
    video(d, "clip.mp4", { "Keys:CreationDate": "2026:06:14 18:10:00-05:00" });
    // A sparse file: over the limit on disk, with no 5 GB written.
    truncateSync(join(d, "p3.jpg"), 5 * 1024 ** 3);
    const r = await run(["sync", d, "--to", G, "--yes"]);
    expect(r.out).toMatch(/clip\.mp4: it goes with a still of the same name/);
    expect(r.out).toMatch(/p3\.jpg: it is over 4 GB, too big for one upload/);
    expect(galleryJson().photos.map((p) => p.file)).toEqual(["p1.jpg", "clip.jpg", "p2.jpg"]);
  });
});

describe("media sync remove for a gallery", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("takes named photos out and deletes their files at once", async () => {
    const d = await party();
    await run(["sync", d, "--to", G, "--yes"]);
    expect(await run(["sync", "remove", G])).toMatchObject({
      code: 2,
      err: expect.stringContaining("nothing goes unnamed"),
    });
    expect(await run(["sync", "remove", G, "nope.jpg"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("has no photo nope.jpg"),
    });
    expect(await run(["sync", "remove", G, "p1.jpg", "p2.jpg", "p3.jpg"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("media catalog remove"),
    });
    expect((await run(["sync", "remove", G, "p1.jpg", "--dry-run"])).out).toContain(
      "Dry run: nothing was removed.",
    );
    expect((await run(["sync", "remove", G, "p1.jpg"], false)).out).toContain("Nothing removed.");
    const r = await run(["sync", "remove", G, "P1.JPG", "p1.jpg", "--yes"]);
    expect(r.out).toContain("Removed 1 photo from studio/clients/lee-party");
    const g = galleryJson();
    expect(g.photos.map((p) => p.id)).toEqual(["p2", "p3"]);
    expect(g.cover).toBe("p2");
    expect(has(keys.original("lee-party", "p1"))).toBe(false);
    expect(has(keys.zip("lee-party"))).toBe(false);
    expect((await run(["sync", "remove", G, "p3.jpg", "--yes"])).code).toBe(0);
    expect(galleryJson().cover).toBe("p2");
    expect(await run(["sync", "remove", "studio/clients/nobody", "a.jpg", "--yes"])).toMatchObject({
      code: 1,
      err: expect.stringContaining("has no gallery"),
    });
  });

  test("a file that won't delete is left as a stray, with the command that deletes it", async () => {
    const d = await party();
    await run(["sync", d, "--to", G, "--yes"]);
    // A folder where the original was: the local bucket can't delete it as a file.
    const original = join(bucket, keys.original("lee-party", "p1"));
    rmSync(original);
    mkdirSync(join(original, "stuck"), { recursive: true });
    const r = await run(["sync", "remove", G, "p1.jpg", "--yes"]);
    expect(r).toMatchObject({
      code: 1,
      err: expect.stringContaining(`media catalog hosts ${G} --delete-stray`),
    });
    expect(galleryJson().photos.map((p) => p.id)).toEqual(["p2", "p3"]);
    expect(has(keys.zip("lee-party"))).toBe(false);
  });
});

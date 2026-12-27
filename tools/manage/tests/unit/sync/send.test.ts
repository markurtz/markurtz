// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Syncing, on a scratch copy of the site's content, uploading to its local media folder: the plan
// first, then sending it.
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { parse } from "yaml";
import { editFacts } from "../../../src/catalog/items.ts";
import { acceptTag } from "../../../src/catalog/labels.ts";
import { newItem } from "../../../src/catalog/new.ts";
import { journalFileEntry, readRecord } from "../../../src/catalog/records.ts";
import { hdrFile, imageFile } from "@markurtz/media-contract/files";
import { hasGainMap } from "../../../src/sync/make/image.ts";
import { followDev } from "../../../src/shared/dev.ts";
import { removeFiles } from "../../../src/sync/remove.ts";
import { type ItemPlan, planSync, sendSync } from "../../../src/sync/send.ts";
import type { Route, Routes } from "../../../src/sync/settings.ts";
import {
  fakePdftoppm,
  hdrPhoto,
  other,
  pdf,
  photo,
  raw,
  scratch,
  tag,
  tagsOf,
  video,
  type Tags,
} from "../../helpers/media.ts";
import {
  content,
  editFile,
  editRecord,
  listTags,
  putRecord,
  runLog,
  siteCopy,
  syncNotes,
} from "../../helpers/site.ts";
import { previewed, refused, syncNow, tick, tickAll, untick } from "../../helpers/sync.ts";

/** How many of the next record writes fail, after `after` that land. */
const failing = vi.hoisted(() => ({ after: 0, writes: 0 }));
vi.mock("../../../src/catalog/records.ts", async (original) => {
  const real = await original<typeof import("../../../src/catalog/records.ts")>();
  const writeRecordAsync: typeof real.writeRecordAsync = (...args) => {
    if (failing.writes > 0 && failing.after-- <= 0) {
      failing.writes -= 1;
      return Promise.reject(new Error("the disk is full"));
    }
    return real.writeRecordAsync(...args);
  };
  return { ...real, writeRecordAsync };
});

let site = "";

type Rec = Record<string, unknown> & {
  files: (Record<string, unknown> & { n: number; name: string })[];
  runs: Record<string, unknown>[];
};
const record = (path: string): Rec =>
  parse(readFileSync(join(site, "src/content", path, "media.yaml"), "utf8")) as Rec;
/** The covers Antarctica's page names. */
const covers = (): unknown =>
  (parse(content(site, "studio/albums/antarctica/page.yaml")) as { covers?: unknown }).covers;

/** A run whose every file takes over half a minute to go up, under a faked clock. */
const slow = (done: number): void => {
  if (done) vi.setSystemTime(Date.now() + 31_000);
};

/** Every file on the local host under an item. */
const hosted = (path: string): string[] => {
  const dir = join(site, "public/media", path);
  return existsSync(dir)
    ? (readdirSync(dir, { recursive: true, encoding: "utf8" }) as string[])
        .filter((f) => f.endsWith(".webp"))
        .toSorted()
    : [];
};

const ANT = "studio/albums/antarctica";

/** A picture's facts as a good export has them. */
const good = (when: string, extra: Tags = {}): Tags => ({
  "ExifIFD:DateTimeOriginal": when,
  "ExifIFD:OffsetTimeOriginal": "-03:00",
  "XMP-photoshop:City": "Ushuaia",
  "XMP-photoshop:Country": "Argentina",
  "XMP-iptcCore:CountryCode": "AR",
  "XMP-iptcCore:AltTextAccessibility": "A penguin",
  "XMP-xmp:Rating": 4,
  ...extra,
});

/** A film's facts as a fix leaves them. */
const FILM: Tags = {
  "Keys:CreationDate": "2024:12:28 10:30:00-03:00",
  "XMP-photoshop:City": "Ushuaia",
  "XMP-photoshop:Country": "Argentina",
  "XMP-iptcCore:CountryCode": "AR",
  "XMP-iptcCore:AltTextAccessibility": "Penguins on the shore",
};

/** A folder named Antarctica, with three pictures ticked for Antarctica and one that isn't. */
const folder = async (): Promise<string> => {
  const d = join(scratch(), "2024-12 Antarctica");
  mkdirSync(d);
  await photo(
    d,
    "b.jpg",
    good("2024:12:28 10:00:00", { "XMP-lr:HierarchicalSubject": "what|seal" }),
    { color: "#111111" },
  );
  await photo(d, "a.jpg", good("2024:12:28 09:00:00"), { color: "#222222" });
  await photo(d, "c.jpg", good("2024:12:28 11:00:00"), { color: "#333333" });
  await photo(d, "d.jpg", good("2024:12:28 12:00:00", { "XMP-xmp:Rating": 1 }), {
    color: "#444444",
  });
  tick(
    ANT,
    ["a.jpg", "b.jpg", "c.jpg"].map((f) => join(d, f)),
  );
  return d;
};

/** The one item a plan has. */
const only = (plan: { items: readonly unknown[] }): ItemPlan => plan.items[0] as ItemPlan;

/** Each step's outcome, number and name. */
const steps = (p: ItemPlan) => p.steps.map((s) => [s.outcome, s.n, s.name]);

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MANAGE_SITE", site);
  vi.stubEnv("MANAGE_LOCAL", join(site, "local", "settings.yaml"));
  vi.stubEnv("MANAGE_DRIVER", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Routes that send a folder, and every folder beneath it, where the list says. */
const under =
  (root: string, ...to: Route[]): Routes =>
  (dir) =>
    dir === root || dir.startsWith(`${root}/`) ? to : [];

describe("sync", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("a folder no item has becomes a new album, then goes up in time order", async () => {
    const d = await folder();
    const plan = await planSync([d], {}, { dryRun: true });
    expect(plan.host).toMatch(/^local/);
    const p = only(plan);
    expect(p).toMatchObject({
      path: ANT,
      makes: { path: ANT, made: false },
      leftOut: 1,
      newTags: ["what|seal"],
      counts: { new: 3 },
    });
    expect(steps(p)).toEqual([
      ["new", 1, "a.jpg"],
      ["new", 2, "b.jpg"],
      ["new", 3, "c.jpg"],
    ]);
    expect(existsSync(join(site, "src/content", ANT, "media.yaml"))).toBe(false);

    const seen: string[] = [];
    const sent = await sendSync(plan, { progress: (_d, _t, label) => seen.push(label) });
    expect(sent).toEqual([{ path: ANT, counts: { new: 3 }, sent: 3, written: true }]);
    expect(seen.toSorted()).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
    const r = record(ANT);
    expect(r.next).toBe(4);
    expect(r.files.map((f) => [f.n, f.name])).toEqual([
      [1, "a.jpg"],
      [2, "b.jpg"],
      [3, "c.jpg"],
    ]);
    expect(r.files[1]).toMatchObject({
      taken: "2024-12-28T10:00:00-03:00",
      place: { town: "Ushuaia", country: "Argentina", code: "AR" },
      alt: "A penguin",
      widths: [48],
    });
    // The site's lists lack seal, so it stays off the record until it is added: the site still
    // builds, and nothing outside the album changed.
    expect(r.files[1]).not.toHaveProperty("tags");
    expect(r.runs[0]).toEqual({
      at: expect.any(String),
      command: "Site manager: sync",
      counts: { new: 3 },
      notes: expect.any(Array),
    });
    expect(r.runs[1]).toMatchObject({ notes: ["made"] });
    // Each file's outcome is in the run log on this machine, not in the record.
    expect(runLog(ANT).at(-1)).toMatchObject({
      command: "Site manager: sync",
      files: { "01": "new", "02": "new", "03": "new" },
    });
    expect(hosted(ANT)).toHaveLength(3);
    expect(content(site, "site.yaml")).not.toContain("seal");

    // A second run finds the album by its pictures, and nothing to do: a tag waiting is no change.
    const again = await syncNow([d]);
    expect(only(again.plan)).toMatchObject({ path: ANT, counts: { same: 3 } });
    expect(again.plan.items[0]).not.toHaveProperty("makes");
    expect(again.results).toEqual([{ path: ANT, counts: { same: 3 }, sent: 0, written: false }]);
    // Once seal is on its list, the next run puts it on the picture, and in its copies.
    expect(acceptTag("what|seal")).toBe(true);
    expect(acceptTag("what|seal")).toBe(false);
    expect(content(site, "site.yaml")).toMatch(/- seal/);
    expect(only((await syncNow([d])).plan).counts).toEqual({ same: 2, repaired: 1 });
    expect(record(ANT).files[1]).toMatchObject({ tags: { what: ["seal"] } });
  });

  test("each outcome, and a published picture no longer ticked", async () => {
    listTags(site, { what: ["seal", "ice"], who: ["Smith family|Ana", "Pets|Rex"] });
    const d = await folder();
    await newItem({ kind: "album", name: ANT, from: d });
    await syncNow([d]);
    const before = record(ANT);

    // a: new facts; b: renamed; c: new pixels; d: now ticked; a lost copy of 01; e: gone.
    await photo(
      d,
      "a.jpg",
      good("2024:12:28 09:00:00", { "XMP-iptcCore:AltTextAccessibility": "Two penguins" }),
      { color: "#222222" },
    );
    rmSync(join(d, "b.jpg"));
    await photo(
      d,
      "b-renamed.jpg",
      good("2024:12:28 10:00:00", { "XMP-lr:HierarchicalSubject": "what|seal" }),
      { color: "#111111" },
    );
    await photo(d, "c.jpg", good("2024:12:28 11:00:00"), { color: "#999999" });
    await photo(d, "d.jpg", good("2024:12:28 12:00:00"), { color: "#444444" });
    tick(ANT, [join(d, "d.jpg")]);
    const first = before.files[0] as unknown as { version: string };
    rmSync(join(site, "public/media", ANT, "01", `48-${first.version}.webp`));

    const sent = await syncNow([d]);
    expect(sent.results[0]).toMatchObject({
      counts: { repaired: 1, "re-edited": 1, renamed: 1, new: 1 },
    });
    expect(record(ANT).files.find((f) => f.n === 1)).toMatchObject({
      alt: "Two penguins",
    });
    expect(only(sent.plan).steps.find((s) => s.outcome === "renamed")).toEqual({
      outcome: "renamed",
      n: 2,
      name: "b-renamed.jpg",
      was: "b.jpg",
    });

    // 01's facts changed; 03's file is gone; 04 is no longer ticked, so it stays.
    await photo(
      d,
      "a.jpg",
      good("2024:12:28 09:00:00", { "XMP-iptcCore:AltTextAccessibility": "Three penguins" }),
      { color: "#222222" },
    );
    rmSync(join(d, "c.jpg"));
    untick(ANT, [join(d, "d.jpg")]);
    const later = await syncNow([d]);
    const p = only(later.plan);
    // New alt text is in the copies too, so they go up again.
    expect(steps(p)).toContainEqual(["repaired", 1, "a.jpg"]);
    expect(steps(p)).toContainEqual(["missing", 3, "c.jpg"]);
    expect(p.notPassing).toEqual([4]);
    const r = record(ANT);
    expect(r.files.map((f) => [f.n, f.name, f.alt])).toEqual([
      [1, "a.jpg", "Three penguins"],
      [2, "b-renamed.jpg", "A penguin"],
      [3, "c.jpg", "A penguin"],
      [4, "d.jpg", "A penguin"],
    ]);
    expect(r.runs[0]).toMatchObject({ counts: { repaired: 1, same: 1, missing: 1 } });
  });

  test("never sends a named person with no model release, even with gaps allowed", async () => {
    listTags(site, { what: ["seal", "ice"], who: ["Smith family|Ana", "Pets|Rex"] });
    const d = join(scratch(), "People");
    mkdirSync(d);
    const who = { "XMP-lr:HierarchicalSubject": ["Who|Smith family|Ana", "Who|Pets|Rex"] };
    await photo(d, "a.jpg", good("2024:12:28 09:00:00", who));
    putRecord(site, "studio/albums/people", { kind: "album" });
    const to = "studio/albums/people";
    tickAll(to, d);
    const stopped = await syncNow([d], { to, allowGaps: true });
    expect(only(stopped.plan)).toMatchObject({
      blocked: "release",
      unreleased: { "a.jpg": ["Smith family|Ana"] },
    });
    expect(stopped.results).toEqual([{ path: to, counts: { new: 1 }, sent: 0, written: false }]);
    expect(record(to).files ?? []).toEqual([]);

    await photo(
      d,
      "a.jpg",
      good("2024:12:28 09:00:00", { ...who, "XMP-plus:ModelReleaseStatus#": "MR-UMR" }),
    );
    expect((await syncNow([d], { to })).results[0]).toMatchObject({ sent: 1 });
    expect(record(to).files[0]).toMatchObject({
      release: "unlimited",
      creator: "Mark Kurtz",
      tags: { who: ["Smith family|Ana", "Pets|Rex"] },
    });
  });

  test("stops on gaps, unless told to go anyway", async () => {
    const d = join(scratch(), "Gaps");
    mkdirSync(d);
    await photo(d, "a.jpg", { "XMP-xmp:Rating": 5 }, { color: "#123456" });
    await photo(
      d,
      "b.jpg",
      good("2024:12:28 09:00:00", { "XMP-iptcCore:AltTextAccessibility": "" }),
      { color: "#654321" },
    );
    const to = "studio/albums/gaps";
    putRecord(site, to, { kind: "album" });
    tickAll(to, d);
    const stopped = await syncNow([d], { to });
    expect(only(stopped.plan)).toMatchObject({
      blocked: "gaps",
      gaps: { "a.jpg": ["time", "alt text"], "b.jpg": ["alt text"] },
    });
    expect(stopped.results[0]).toMatchObject({ sent: 0, written: false });

    expect((await syncNow([d], { to, allowGaps: true })).results[0]).toMatchObject({ sent: 2 });
    const r = record(to);
    expect(r.files.map((f) => f["draft"])).toEqual([true, true]);
    expect(r.runs[0]).toMatchObject({ notes: ["sent with gaps: b.jpg, a.jpg"] });

    const zone = join(scratch(), "Zone");
    mkdirSync(zone);
    await photo(zone, "z.jpg", good("2024:12:28 09:00:00", { "ExifIFD:OffsetTimeOriginal": "" }), {
      color: "#777777",
    });
    tickAll(to, zone);
    expect(only(await planSync([zone], { to }))).toMatchObject({
      gaps: { "z.jpg": ["time zone"] },
    });
  });

  test("holds back what can't go and sends the rest, when asked", async () => {
    const d = join(scratch(), "Held");
    mkdirSync(d);
    await photo(d, "ok.jpg", good("2024:12:28 08:00:00"), { color: "#112233" });
    await photo(
      d,
      "b.jpg",
      good("2024:12:28 09:00:00", { "XMP-iptcCore:AltTextAccessibility": "" }),
      { color: "#654321" },
    );
    await photo(
      d,
      "c.jpg",
      good("2024:12:28 10:00:00", { "XMP-lr:HierarchicalSubject": "who|Sam" }),
      { color: "#abcdef" },
    );
    const to = "studio/albums/held";
    putRecord(site, to, { kind: "album" });
    tickAll(to, d);
    const ran = await syncNow([d], { to, holdBlocked: true });
    const plan = only(ran.plan);
    expect(plan.held).toEqual([
      { name: "b.jpg", file: join(d, "b.jpg"), outcome: "new", why: ["no alt text"] },
      { name: "c.jpg", file: join(d, "c.jpg"), outcome: "new", why: ["no release for Sam"] },
    ]);
    expect(plan).not.toHaveProperty("blocked");
    expect(plan).toMatchObject({ gaps: {}, unreleased: {}, counts: { new: 1 } });
    expect(ran.results[0]).toMatchObject({ sent: 1 });
    expect(record(to).files.map((f) => f.name)).toEqual(["ok.jpg"]);
    // Gaps allowed, only the person with no release is held back.
    const gapsToo = only(await planSync([d], { to, holdBlocked: true, allowGaps: true }));
    expect(gapsToo.held.map((h) => h.name)).toEqual(["c.jpg"]);
  });

  test("edits waiting for the files go up with the pictures, the files left as they are", async () => {
    const d = join(scratch(), "Waiting");
    mkdirSync(d);
    await photo(
      d,
      "b.jpg",
      good("2024:12:28 09:00:00", { "XMP-iptcCore:AltTextAccessibility": "" }),
      { color: "#654321" },
    );
    const to = "studio/albums/waiting";
    putRecord(site, to, { kind: "album" });
    tickAll(to, d);
    const b = join(d, "b.jpg");
    const before = readFileSync(b);
    // Its words waiting for Publish: it goes now, with them.
    const plan = only(
      await planSync([d], {
        to,
        holdBlocked: true,
        held: [{ files: [b], set: { alt: "A seal on the ice" } }],
      }),
    );
    expect(plan.held).toEqual([]);
    expect(plan.counts).toEqual({ new: 1 });
    // Without them, as before: held back for what it lacks.
    expect(only(await planSync([d], { to, holdBlocked: true })).held.map((h) => h.name)).toEqual([
      "b.jpg",
    ]);
    expect(readFileSync(b).equals(before)).toBe(true);
    // Sent with them, then the edit dropped: its words come off the site, the picture a draft.
    const held = [{ files: [b], set: { alt: "A seal on the ice" } }];
    await syncNow([d], { to, holdBlocked: true, held });
    expect(readRecord(to)?.files[0]).toMatchObject({ alt: "A seal on the ice" });
    expect(readRecord(to)?.files[0]?.draft).toBeUndefined();
    // Asked without the edit alone, the record's words stand, and the picture is the same.
    expect(only(await planSync([d], { to, holdBlocked: true })).counts).toEqual({ same: 1 });
    const undone = await syncNow([d], { to, holdBlocked: true, dropped: held });
    expect(only(undone.plan).held).toEqual([]);
    const after = readRecord(to)?.files[0];
    expect(after?.alt).toBeUndefined();
    expect(after?.draft).toBe(true);
    expect(readFileSync(b).equals(before)).toBe(true);
  });

  test("a dropped edit's words, rights, release and tags come off its file's entry alone", async () => {
    listTags(site, { what: ["seal"] });
    const to = "studio/albums/dropped";
    putRecord(site, to, { kind: "album" });
    const d = join(scratch(), "Dropped");
    mkdirSync(d);
    const bare = (hour: number) =>
      good(`2024:12:28 ${hour}:00:00`, { "XMP-iptcCore:AltTextAccessibility": "" });
    const [a, b, c] = await Promise.all([
      photo(d, "a.jpg", bare(10), { color: "#111111" }),
      photo(d, "b.jpg", bare(11), { color: "#222222" }),
      photo(d, "c.jpg", bare(12), { color: "#333333" }),
    ]);
    tickAll(to, d);
    const rights = { creator: "Ana", credit: "Ana Studio", copyright: "© Ana" };
    await syncNow([d], {
      to,
      held: [
        { files: [a], set: { alt: "Seal", caption: "On ice" }, add: ["what|seal"] },
        { files: [b], set: { alt: "Ship", release: "unlimited" } },
        { files: [c], set: { alt: "Dock", ...rights } },
      ],
    });
    const sent = record(to).files;
    expect(sent[0]).toMatchObject({ alt: "Seal", tags: { what: ["seal"] } });
    expect(sent[1]).toMatchObject({ alt: "Ship", release: "unlimited" });
    expect(sent[2]).toMatchObject({ alt: "Dock", ...rights });
    // An edit of a fact the record keeps none of takes nothing out.
    const place = { files: [a], set: { town: "Ushuaia" } };
    expect(only(await planSync([d], { to, dropped: [place] })).counts).toEqual({ same: 3 });

    // Renamed since it went up: its entry is the one of its pixels. Exported again under its name
    // in another case: its entry is the one of its name. A new file has none.
    const renamed = join(d, "b-renamed.jpg");
    renameSync(b, renamed);
    rmSync(c);
    const again = await photo(d, "C.JPG", bare(12), { color: "#444444" });
    const fresh = await photo(d, "new.jpg", good("2024:12:28 13:00:00"), { color: "#555555" });
    tickAll(to, d);
    await syncNow([d], {
      to,
      holdBlocked: true,
      dropped: [
        { files: [a], set: { alt: "Seal", town: "Ushuaia" }, add: ["what|seal"] },
        { files: [renamed], set: { release: "unlimited" } },
        { files: [again], set: { creator: "Ana", copyright: "© Ana" }, clear: ["credit"] },
        { files: [fresh], set: { alt: "New" } },
      ],
    });
    const now = record(to).files;
    expect(now.map((f) => [f.name, f.alt, f.draft])).toEqual([
      ["a.jpg", undefined, true],
      ["b-renamed.jpg", "Ship", undefined],
      ["C.JPG", "Dock", undefined],
      ["new.jpg", "A penguin", undefined],
    ]);
    expect(now[0]?.caption).toBe("On ice");
    expect(now[0]).not.toHaveProperty("tags");
    expect(now[1]).not.toHaveProperty("release");
    expect(JSON.stringify(now[2])).not.toContain("Ana");
  });

  test("a dropped tag group set whole takes the entry's tags alone", async () => {
    listTags(site, { what: ["seal"] });
    const to = "studio/albums/dropped-tags";
    putRecord(site, to, { kind: "album" });
    const d = join(scratch(), "Dropped tags");
    mkdirSync(d);
    const a = await photo(d, "a.jpg", good("2024:12:28 10:00:00"));
    tickAll(to, d);
    const held = [{ files: [a], set: { what: "seal" } }];
    await syncNow([d], { to, held });
    expect(record(to).files[0]).toMatchObject({ tags: { what: ["seal"] } });
    await syncNow([d], { to, dropped: held });
    expect(record(to).files[0]).toMatchObject({ alt: "A penguin" });
    expect(record(to).files[0]).not.toHaveProperty("tags");
  });

  test("an HDR picture gets its WebP and an HDR JPEG with its gain map at each width", async () => {
    const to = "studio/albums/hdr";
    putRecord(site, to, { kind: "album" });
    const d = join(scratch(), "HDR");
    mkdirSync(d);
    await hdrPhoto(d, "hdr.jpg", good("2024:12:28 10:00:00"), 1000);
    tickAll(to, d);
    await syncNow([d], { to });
    const [sent] = readRecord(to)?.files ?? [];
    expect(sent).toMatchObject({ hdr: true, widths: [480, 960] });
    const at = (name: string): string => join(site, "public/media", name);
    const version = sent?.version as string;
    for (const w of [480, 960]) {
      expect(existsSync(at(imageFile(`${to}/01`, version, w)))).toBe(true);
      // oxlint-disable-next-line no-await-in-loop -- two small reads
      expect(await hasGainMap(at(hdrFile(`${to}/01`, version, w)))).toBe(true);
    }
  });

  test(
    "a town's center comes from its name, else from the nearest town to the picture",
    { timeout: 60_000 },
    async () => {
      const d = join(scratch(), "Towns");
      mkdirSync(d);
      const at = (name: string, color: string, tags: Tags) =>
        photo(d, name, good("2024:12:28 09:00:00", tags), { color });
      await at("named.jpg", "#100000", {
        "XMP-photoshop:City": "Ushuaia",
        "XMP-iptcCore:CountryCode": "",
      });
      await at("near.jpg", "#200000", {
        "XMP-photoshop:City": "Nowhere Camp",
        "GPS:GPSLatitude": 54.8,
        "GPS:GPSLatitudeRef": "S",
        "GPS:GPSLongitude": 68.3,
        "GPS:GPSLongitudeRef": "W",
      });
      await at("unknown.jpg", "#300000", { "XMP-photoshop:City": "Nowhere Camp" });
      await at("blank.jpg", "#400000", { "ExifIFD:ISO": 0 });
      putRecord(site, "studio/albums/towns", { kind: "album" });
      tickAll("studio/albums/towns", d);
      await syncNow([d], { to: "studio/albums/towns" });
      const pins = Object.fromEntries(
        record("studio/albums/towns").files.map((f) => [
          f.name,
          (f.place as { pin?: number[] }).pin,
        ]),
      );
      expect(pins["named.jpg"]?.[0]).toBeCloseTo(-54.8, 0);
      expect(pins["near.jpg"]?.[0]).toBeCloseTo(-54.8, 0);
      expect(pins["unknown.jpg"]).toBeUndefined();
    },
  );

  test("a file exiftool finds no pixels in stays", async () => {
    const d = join(scratch(), "Broken");
    mkdirSync(d);
    await photo(d, "good.jpg", good("2024:12:28 09:00:00"));
    writeFileSync(join(d, "broken.jpg"), "not really a JPEG");
    putRecord(site, "studio/albums/broken", { kind: "album" });
    tickAll("studio/albums/broken", d);
    const p = only(await planSync([d], { to: "studio/albums/broken" }));
    expect(p.kept.join("\n")).toMatch(
      /broken\.jpg: (exiftool found no pixels to fingerprint|not a picture)/,
    );
    expect(p.counts).toEqual({ new: 1 });
  });

  test(
    "RAW files and kinds the item doesn't take stay, and only ticked files go",
    { timeout: 60_000 },
    async () => {
      const d = await folder();
      raw(d, "IMG_9.CR3");
      video(d, "film.mp4", FILM, { color: "navy" });
      other(d, "notes.txt");
      writeFileSync(join(d, "Thumbs.db"), "x");
      writeFileSync(join(d, "empty.csv"), "");
      putRecord(site, ANT, { kind: "album" });
      // Three pictures ticked; d.jpg and the film are not.
      const own = only(await planSync([d], { to: ANT }));
      expect(own).toMatchObject({ leftOut: 2, counts: { new: 3 } });
      const kept = own.kept.join("\n");
      expect(kept).toContain("IMG_9.CR3: a RAW file never goes up; export it from Lightroom");
      expect(kept).toContain("notes.txt: an album takes no 3D, CAD or data files, so it stays");
      expect(kept).toContain("empty.csv: it is empty, so it stays");
      expect(kept).not.toContain("Thumbs.db");
      // A film goes only when ticked, as a picture does.
      tick(ANT, [join(d, "film.mp4"), join(d, "d.jpg")]);
      expect(only(await planSync([d], { to: ANT })).counts).toEqual({ new: 5 });
      expect((await syncNow([d], { to: ANT, tagsMode: "keep" })).results[0]).toMatchObject({
        sent: 5,
      });
    },
  );

  test("a record's files keep their words, and tags join by the mode", async () => {
    listTags(site, { what: ["seal", "ice"], who: ["Smith family|Ana", "Pets|Rex"] });
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    await syncNow([d], { to: ANT });
    editFile(site, ANT, 2, { caption: "Resting", tags: { what: ["seal", "ice"] } });
    // The copies say the new caption and tag, so 02's go up again; then all is the same.
    expect(only((await syncNow([d], { tagsMode: "keep" })).plan).counts).toEqual({
      same: 2,
      repaired: 1,
    });
    expect(only((await syncNow([d], { tagsMode: "keep" })).plan).counts).toEqual({ same: 3 });
    expect(record(ANT).files[1]).toMatchObject({
      caption: "Resting",
      tags: { what: ["seal", "ice"] },
    });
    await syncNow([d], { tagsMode: "replace" });
    expect(record(ANT).files[1]).toMatchObject({ caption: "Resting", tags: { what: ["seal"] } });
  });

  test("a folder named like an album without its pictures goes to that album", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    const p = only(await planSync([d]));
    expect(p.path).toBe(ANT);
    expect(p).not.toHaveProperty("makes");
  });

  test("a folder's routes choose its items, and each item its own ticked files", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    putRecord(site, "lab/projects/bench", { kind: "project" });
    tickAll("lab/projects/bench", d);
    const routes = under(d, { item: ANT }, { item: "lab/projects/bench/" });
    const plan = await planSync([d], { routes });
    expect(plan.items.map((p) => [p.path, (p as ItemPlan).counts])).toEqual([
      // d.jpg is ticked for the project only.
      [ANT, { new: 3 }],
      ["lab/projects/bench", { new: 4 }],
    ]);
    // Named, an item takes its own ticked files, whatever the folder's routes.
    expect(only(await planSync([d], { to: "lab/projects/bench", routes })).counts).toEqual({
      new: 4,
    });
    // A folder attached to nothing goes to the item that has its files.
    expect(only(await planSync([d])).counts).toEqual({ new: 3 });
  });

  test("refuses what it can't send", async () => {
    const d = await folder();
    await refused(planSync([d], {}, { dev: true }), "has no dev host");
    await refused(
      planSync([d], { tagsMode: "merge" as never }),
      "tags join as add, keep or replace",
    );
    await refused(planSync([d], { to: "album" }), '"album" is not an item\'s page path');
    await refused(
      planSync([d], { to: "studio/albums/nowhere" }),
      "studio/albums/nowhere has no record: make the item first",
    );
    // An item the site has a file for, with nothing sent yet, starts from an empty record.
    tickAll("studio/albums/iceland-2025", d);
    untick("studio/albums/iceland-2025", [join(d, "d.jpg")]);
    const first = only(await planSync([d], { to: "studio/albums/iceland-2025" }));
    expect(first).toMatchObject({ path: "studio/albums/iceland-2025", counts: { new: 3 } });
    expect(first).not.toHaveProperty("makes");
    await refused(planSync([join(d, "nope")]), "no such file or folder");
    const empty = join(scratch(), "Empty");
    mkdirSync(empty);
    await refused(planSync([empty]), "no files in");
    putRecord(site, "professional/research/a-paper", { kind: "paper" });
    expect(
      only(await planSync([d], { to: "professional/research/a-paper" })).kept.join("\n"),
    ).toContain("a.jpg: a paper takes no pictures, so it stays");
  });

  test("a run can be stopped between files", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    const plan = await planSync([d], { to: ANT });
    const stop = new AbortController();
    stop.abort(new Error("stopped"));
    await expect(sendSync(plan, { signal: stop.signal })).rejects.toThrow("stopped");
  });

  test("a run keeps each file in its journal and writes the record at its end", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    const plan = await planSync([d], { to: ANT });
    const seen: { onDisk: number; read: number }[] = [];
    await sendSync(plan, {
      progress: (done) => {
        if (done)
          seen.push({
            onDisk: (record(ANT).files ?? []).length,
            read: readRecord(ANT)?.files.length ?? 0,
          });
      },
    });
    // While it sends, the record file is as it was, and a read folds the journal in.
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => s.onDisk === 0)).toBe(true);
    expect(seen.at(-1)?.read).toBe(3);
    expect(record(ANT).files).toHaveLength(3);
    expect(syncNotes()).toEqual([]);
  });

  test("a long run writes the record now and then as it goes", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    const plan = await planSync([d], { to: ANT });
    const onDisk: number[] = [];
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await sendSync(plan, {
        progress: (done) => {
          if (!done) return;
          onDisk.push((record(ANT).files ?? []).length);
          slow(done);
        },
      });
    } finally {
      vi.useRealTimers();
    }
    // Written as it goes, then at the end.
    expect(onDisk[0]).toBe(0);
    expect(onDisk.at(-1)).toBeGreaterThanOrEqual(2);
    expect(record(ANT).files).toHaveLength(3);
  });

  test("a run stopped partway keeps what it sent, and the next run sends none of it again", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    const plan = await planSync([d], { to: ANT });
    const stop = new AbortController();
    await expect(
      sendSync(plan, {
        signal: stop.signal,
        progress: (done) => {
          if (done) stop.abort(new Error("stopped"));
        },
      }),
    ).rejects.toThrow("stopped");
    // What went up before the stop is in the record, written as the run stopped, with a run that
    // says how far it got.
    const kept = record(ANT).files.length;
    expect(kept).toBeGreaterThan(0);
    expect(record(ANT).runs[0]?.["notes"]).toEqual([
      expect.stringMatching(/^stopped after \d of 3 files: stopped$/),
    ]);
    expect(hosted(ANT).length).toBe(kept);
    // A run that stopped with its journal unwritten (the app killed) is folded in by the next read.
    const f = readRecord(ANT)?.files[0];
    putRecord(site, ANT, { kind: "album" });
    journalFileEntry(ANT, f as NonNullable<typeof f>);
    expect(readRecord(ANT)?.files).toEqual([f]);
    const again = await syncNow([d], { to: ANT });
    expect(only(again.plan).counts).toMatchObject({ same: 1, new: 2 });
    expect(record(ANT).files).toHaveLength(3);
    expect(syncNotes()).toEqual([]);
  });

  test("a record write that fails partway still leaves the note of how far the run got", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    const plan = await planSync([d], { to: ANT });
    Object.assign(failing, { after: 0, writes: 1 });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await expect(sendSync(plan, { progress: slow })).rejects.toThrow("the disk is full");
    } finally {
      vi.useRealTimers();
      Object.assign(failing, { after: 0, writes: 0 });
    }
    expect(record(ANT).runs[0]?.["notes"]).toEqual([
      expect.stringMatching(/^stopped after \d of 3 files: the disk is full$/),
    ]);
    expect(record(ANT).files.length).toBeGreaterThan(0);
  });

  test("a pick by fingerprint takes its number from a run that stopped, or from the run after it", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    const plan = await planSync([d], { to: ANT });
    const prints = only(plan).diff.steps.flatMap((s) =>
      s.candidate ? [(s.candidate as { fingerprint: string }).fingerprint] : [],
    );
    expect(prints).toHaveLength(3);
    const page = join(site, "src/content", ANT, "page.yaml");
    const picked = (): unknown[] =>
      (parse(readFileSync(page, "utf8")) as { top: { covers: unknown[] } }).top.covers;
    const bare = readFileSync(page, "utf8");
    const pick = (): void => writeFileSync(page, `${bare}top:\n  covers: [${prints.join(", ")}]\n`);
    expect(bare).not.toMatch(/^top:/m);
    pick();
    const stop = new AbortController();
    await expect(
      sendSync(await planSync([d], { to: ANT }), {
        signal: stop.signal,
        progress: (done) => {
          if (done) stop.abort(new Error("stopped"));
        },
      }),
    ).rejects.toThrow("stopped");
    // Each file the stopped run sent has its number on the page at once.
    const sent = new Map(record(ANT).files.map((f) => [f["fingerprint"], f.n]));
    expect(sent.size).toBeGreaterThan(0);
    expect(picked()).toEqual(prints.map((p) => sent.get(p) ?? p));
    // A pick made after the stop, of a file that run had sent, takes its number in the next run.
    pick();
    await syncNow([d], { to: ANT });
    const all = new Map(record(ANT).files.map((f) => [f["fingerprint"], f.n]));
    expect(picked()).toEqual(prints.map((p) => all.get(p)));
  });

  test("a file exported again while the plan is made stops the send", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    let touched = false;
    const plan = await planSync(
      [d],
      { to: ANT },
      {
        progress: () => {
          if (touched) return;
          touched = true;
          utimesSync(join(d, "a.jpg"), new Date(), new Date(Date.now() + 5000));
        },
      },
    );
    expect(touched).toBe(true);
    await refused(sendSync(plan), "changed since the preview, so nothing was sent");
    expect(hosted(ANT)).toEqual([]);
  });

  test("folders that go to one item go together, each file as ticked", async () => {
    const d = await folder();
    const day2 = join(d, "Day 2");
    mkdirSync(day2);
    await photo(day2, "e.jpg", good("2024:12:29 09:00:00"), { color: "#555555" });
    putRecord(site, ANT, { kind: "album" });
    // Every file of the folders beneath is listed; one not ticked stays.
    expect(only(await planSync([day2], { routes: under(d, { item: ANT }) }))).toMatchObject({
      counts: {},
      leftOut: 1,
    });
    tick(ANT, [join(day2, "e.jpg")]);
    const { plan, results } = await syncNow([d], { routes: under(d, { item: ANT }) });
    expect(plan.items).toHaveLength(1);
    expect(only(plan).counts).toEqual({ new: 4 });
    expect(results).toMatchObject([{ path: ANT, sent: 4 }]);
    expect(new Set(readRecord(ANT)?.files.map((f) => f.n)).size).toBe(4);
    // Folders join in code order (capitals first), each file going as it is ticked.
    putRecord(site, ANT, { kind: "album" });
    const zed = join(d, "Zed");
    const alpha = join(d, "alpha");
    const beta = join(d, "beta");
    for (const [at, name] of [
      [zed, "z.jpg"],
      [alpha, "y.jpg"],
      [beta, "x.jpg"],
    ] as const) {
      mkdirSync(at);
      // oxlint-disable-next-line no-await-in-loop -- three pictures, one exiftool
      await photo(at, name, good("2024:12:30 09:00:00"), { color: "#666666" });
    }
    tick(ANT, [join(beta, "x.jpg")]);
    const three: Routes = () => [{ item: ANT }];
    const joinedPlan = only(await planSync([zed, alpha, beta], { routes: three }));
    expect(joinedPlan.steps.map((x) => x.name)).toEqual(["x.jpg"]);
  });

  test("two folders' files of one name keep their own gaps, and one held back leaves the other", async () => {
    const d = join(scratch(), "Two days");
    const day1 = join(d, "Day 1");
    const day2 = join(d, "Day 2");
    mkdirSync(day1, { recursive: true });
    mkdirSync(day2);
    await photo(day1, "x.jpg", good("2024:12:28 09:00:00"), { color: "#101010" });
    await photo(
      day2,
      "x.jpg",
      good("2024:12:29 09:00:00", { "XMP-iptcCore:AltTextAccessibility": "" }),
      { color: "#202020" },
    );
    putRecord(site, ANT, { kind: "album" });
    tickAll(ANT, d);
    const routes = under(d, { item: ANT });
    const stopped = only(await planSync([d], { routes }));
    expect(stopped).toMatchObject({ blocked: "gaps", gaps: { "Day 2/x.jpg": ["alt text"] } });
    expect(Object.keys(stopped.gaps)).toEqual(["Day 2/x.jpg"]);
    // Held back by its file: Day 1's goes, and its name isn't taken for the one that stays.
    const { plan, results } = await syncNow([d], { routes, holdBlocked: true });
    expect(only(plan).held).toEqual([
      { name: "x.jpg", file: join(day2, "x.jpg"), outcome: "new", why: ["no alt text"] },
    ]);
    expect(only(plan)).toMatchObject({ gaps: {}, counts: { new: 1 } });
    expect(only(plan)).not.toHaveProperty("blocked");
    expect(results[0]).toMatchObject({ sent: 1 });
  });

  test("a picture already up whose file has a person the lists lack doesn't block the album", async () => {
    listTags(site, { who: [] });
    const d = join(scratch(), "Unlisted");
    mkdirSync(d);
    await photo(d, "a.jpg", good("2024:12:28 09:00:00"), { color: "#131313" });
    const to = "studio/albums/unlisted";
    putRecord(site, to, { kind: "album" });
    tickAll(to, d);
    await syncNow([d], { to });
    // Tagged in Lightroom since, with a person the site's lists lack: the tag stays off the
    // record until it is listed, so the page names nobody and the picture is as it was.
    const who = { "XMP-lr:HierarchicalSubject": "who|Sam" };
    await photo(d, "a.jpg", good("2024:12:28 09:00:00", who), { color: "#131313" });
    await photo(d, "b.jpg", good("2024:12:28 10:00:00"), { color: "#141414" });
    tickAll(to, d);
    const { plan, results } = await syncNow([d], { to, holdBlocked: true });
    expect(only(plan).counts).toEqual({ same: 1, new: 1 });
    expect(only(plan)).toMatchObject({ unreleased: {}, held: [] });
    expect(only(plan)).not.toHaveProperty("blocked");
    expect(results[0]).toMatchObject({ sent: 1, written: true });
    expect(record(to).files[0]).not.toHaveProperty("tags");
    // Once the person is listed, the picture would name them: that is held for the release.
    acceptTag("who|Sam");
    expect(only(await planSync([d], { to })).blocked).toBe("release");
  });

  test("two folders an item already holds, planned apart, are refused", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    await syncNow([d], { to: ANT });
    const copy = join(scratch(), "Copy");
    cpSync(d, copy, { recursive: true });
    expect((await planSync([copy])).items.map((p) => p.path)).toEqual([ANT]);
    await refused(planSync([d, copy]), "both go to studio/albums/antarctica");
  });

  test("sends only what the preview saw", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    const plan = await planSync([d], { to: ANT });
    const a = join(d, "a.jpg");
    expect(plan.stamps[a]).toMatch(/^\d+ /);
    utimesSync(a, new Date(), new Date(Date.now() + 60_000));
    await refused(sendSync(plan), `changed since the preview, so nothing was sent: ${a}`);
    const again = await planSync([d], { to: ANT });
    putRecord(site, ANT, { kind: "album", draft: false });
    await refused(sendSync(again), `record ${ANT}`);
  });

  test("checks model releases again as it sends, whatever the plan says", async () => {
    const d = await folder();
    tag(join(d, "a.jpg"), { "XMP-lr:HierarchicalSubject": "who|Ana" });
    putRecord(site, ANT, { kind: "album" });
    const plan = await planSync([d], { to: ANT });
    expect(only(plan).blocked).toBe("release");
    const { blocked: _blocked, ...unblocked } = only(plan);
    const [sent] = await sendSync({ ...plan, items: [unblocked] });
    expect(sent).toMatchObject({ sent: 0, written: false });
    expect(readRecord(ANT)?.files).toEqual([]);
  });
});

/** Every file on the local host under an item, of any kind. */
const everything = (path: string): string[] => {
  const dir = join(site, "public/media", path);
  return existsSync(dir)
    ? (readdirSync(dir, { recursive: true, encoding: "utf8" }) as string[])
        .filter((f) => /\.\w+$/.test(f))
        .map((f) => f.replace(/[0-9a-f]{8}/, "<v>"))
        .toSorted()
    : [];
};

describe("films, PDFs and downloads", { tags: ["smoke"], timeout: 60_000 }, () => {
  const PROJECT = "lab/projects/bench";
  const TALK = "professional/speaking/a-talk";

  beforeEach(async () => {
    vi.stubEnv("MANAGE_PDFTOPPM", await fakePdftoppm());
  });

  test("each goes up its own way, and the record keeps what the site shows", async () => {
    const d = join(scratch(), "Bench");
    mkdirSync(d);
    video(d, "build.mov", FILM, { width: 128, height: 72, seconds: 1 });
    pdf(d, "Bench Plans.pdf", { "PDF:Title": "Bench plans" });
    other(d, "leg.3mf");
    await photo(d, "done.jpg", good("2024:12:28 09:00:00"));
    putRecord(site, PROJECT, { kind: "project" });
    tickAll(PROJECT, d);
    expect((await syncNow([d], { to: PROJECT })).results).toEqual([
      { path: PROJECT, counts: { new: 4 }, sent: 4, written: true },
    ]);
    const [still, film, plans, leg] = record(PROJECT).files;
    expect(still).toMatchObject({ kind: "image", name: "done.jpg" });
    expect(film).toMatchObject({
      kind: "video",
      name: "build.mov",
      // Never made larger than the film.
      width: 128,
      height: 72,
      copies: [1080],
      duration: "0:01",
      taken: "2024-12-28T10:30:00-03:00",
      place: { town: "Ushuaia", country: "Argentina", code: "AR" },
      alt: "Penguins on the shore",
      license: "CC BY-NC 4.0",
      creator: "Mark Kurtz",
      copyright: "© 2024 Mark Kurtz",
    });
    expect(film?.["preview"]).toMatch(/^data:image\/webp;base64,/);
    expect(plans).toMatchObject({
      kind: "pdf",
      name: "Bench Plans.pdf",
      title: "Bench plans",
      pages: 1,
      width: 300,
      height: 400,
      widths: [300],
    });
    expect(plans?.["license"]).toBeUndefined();
    expect(plans?.["draft"]).toBeUndefined();
    expect(leg).toMatchObject({ kind: "file", name: "leg.3mf", bytes: 21, type: "model/3mf" });
    expect(everything(PROJECT)).toEqual([
      "01/48-<v>.webp",
      "02/poster-<v>.jpg",
      "02/video-1080p-<v>.mp4",
      "03/300-<v>.webp",
      "03/<v>/bench-plans.pdf",
      "04/<v>/leg.3mf",
    ]);
    // A film's copies say what the site shows, in XMP, and nothing else: no GPS, no QuickTime tags.
    const copy = join(
      site,
      "public/media",
      PROJECT,
      "02",
      readdirSync(join(site, "public/media", PROJECT, "02")).find((f) =>
        f.endsWith(".mp4"),
      ) as string,
    );
    const tags = tagsOf(copy, "-XMP:all", "-Keys:all", "-UserData:all", "-ItemList:all");
    expect(tags).toMatchObject({
      "XMP-exif:DateTimeOriginal": "2024:12:28 10:30:00-03:00",
      "XMP-photoshop:City": "Ushuaia",
      "XMP-iptcCore:AltTextAccessibility": "Penguins on the shore",
      "XMP-xmpRights:WebStatement": "https://creativecommons.org/licenses/by-nc/4.0/",
    });
    expect(Object.keys(tags).filter((k) => !/^(SourceFile|XMP-)/.test(k))).toEqual([]);

    // Nothing changed: all the same. A new name for a download is a new address.
    expect(only((await syncNow([d], { to: PROJECT })).plan).counts).toEqual({ same: 4 });
    renameSync(join(d, "leg.3mf"), join(d, "Leg v2.3mf"));
    const renamed = await syncNow([d], { to: PROJECT });
    expect(steps(only(renamed.plan))).toContainEqual(["repaired", 4, "Leg v2.3mf"]);
    expect(everything(PROJECT)).toContain("04/<v>/leg-v2.3mf");
  });

  test("a 4K film gets a 4K copy too", { timeout: 120_000 }, async () => {
    const d = join(scratch(), "Big");
    mkdirSync(d);
    video(d, "big.mp4", FILM, { width: 3840, height: 2160, seconds: 0.1 });
    putRecord(site, ANT, { kind: "album" });
    tickAll(ANT, d);
    await syncNow([d], { to: ANT });
    expect(record(ANT).files[0]).toMatchObject({ copies: [1080, 2160], width: 1920 });
    expect(everything(ANT)).toEqual([
      "01/poster-<v>.jpg",
      "01/video-1080p-<v>.mp4",
      "01/video-2160p-<v>.mp4",
    ]);
  });

  test("a talk's slides are all rights reserved; a film with gaps stops", async () => {
    const d = join(scratch(), "Talk");
    mkdirSync(d);
    pdf(d, "slides.pdf");
    putRecord(site, TALK, { kind: "talk" });
    tickAll(TALK, d);
    await syncNow([d], { to: TALK });
    expect(record(TALK).files[0]).toMatchObject({ kind: "pdf", license: "All rights reserved" });
    video(d, "talk.mp4");
    tick(TALK, [join(d, "talk.mp4")]);
    expect(only(await planSync([d], { to: TALK }))).toMatchObject({
      blocked: "gaps",
      // A talk's film is no trip's: it needs only its alt text.
      gaps: { "talk.mp4": ["alt text"] },
    });
  });

  test("a PDF with no pages, or one that can't be drawn, stays or stops", async () => {
    const d = join(scratch(), "Papers");
    mkdirSync(d);
    writeFileSync(join(d, "broken.pdf"), "%PDF-1.4 not really");
    pdf(d, "paper.pdf");
    const to = "professional/research/a-paper";
    putRecord(site, to, { kind: "paper" });
    tickAll(to, d);
    vi.stubEnv("MANAGE_PDFTOPPM", join(scratch(), "no-such-pdftoppm"));
    const plan = await planSync([d], { to });
    expect(only(plan).kept.join("\n")).toMatch(
      /broken\.pdf: (exiftool found no pages in it|exiftool could not read it)/,
    );
    await expect(sendSync(plan)).rejects.toThrow("could not draw");
    // The cover is drawn first, so a PDF with no cover leaves nothing on the host.
    const up = join(site, "public/media", to);
    expect(
      existsSync(up) ? (readdirSync(up, { recursive: true, encoding: "utf8" }) as string[]) : [],
    ).toEqual([]);
  });
});

/** What a picture was taken with, as the camera writes it. */
const shot = (make: string, model: string, lens?: string): Tags => ({
  "IFD0:Make": make,
  "IFD0:Model": model,
  ...(lens ? { "ExifIFD:LensModel": lens } : {}),
});

describe("cameras and lenses", { tags: ["sanity"], timeout: 60_000 }, () => {
  test("records take Toolkit's names, Toolkit is never written, and only empty album facts fill in", async () => {
    const d = join(scratch(), "Antarctica");
    mkdirSync(d);
    const r5 = shot("Canon", "Canon EOS R5m2", "RF100-500mm F4.5-7.1 L IS USM");
    await photo(d, "a.jpg", good("2024:12:28 09:00:00", r5), { color: "#121212" });
    await photo(d, "b.jpg", good("2024:12:28 10:00:00", r5), { color: "#232323" });
    await photo(
      d,
      "c.jpg",
      good("2024:12:28 11:00:00", shot("Canon", "Canon EOS R6m2", "RF-S10-18mm F4.5-6.3 IS STM")),
      { color: "#343434" },
    );
    await photo(d, "d.jpg", good("2024:12:28 12:00:00", shot("Google", "Pixel 9 Pro")), {
      color: "#454545",
    });
    putRecord(site, ANT, { kind: "album" });
    tickAll(ANT, d);
    const albumFile = join(site, "src/content/studio/albums/antarctica/page.yaml");
    // A new album: no camera or lenses typed yet.
    editFacts(albumFile, { camera: null, lenses: null });
    const toolkit = content(site, "toolkit/page.yaml");
    const CAMERAS = "EOS R5 Mark II, EOS R6 Mark II and Google Pixel 9 Pro";

    const dry = only(await planSync([d], { to: ANT }, { dryRun: true }));
    expect(dry.newGear).toEqual(
      expect.arrayContaining([
        "EOS R6 Mark II (Toolkit's Cameras › Canon bodies could list it)",
        "RF-S10-18mm F4.5-6.3 IS STM (Toolkit's Lenses › APS-C could list it)",
        expect.stringContaining(
          'Google Pixel 9 Pro (not on Toolkit: add "Google Pixel 9 Pro" to a group',
        ),
      ]),
    );
    expect(dry.albumFacts).toMatchObject({ camera: CAMERAS });

    await syncNow([d], { to: ANT });
    const files = record(ANT).files;
    expect(files.map((f) => f["camera"])).toEqual([
      "EOS R5 Mark II",
      "EOS R5 Mark II",
      "EOS R6 Mark II",
      "Google Pixel 9 Pro",
    ]);
    expect(files[0]).toMatchObject({ lens: "RF100-500mm F4.5-7.1 L IS USM" });
    // Toolkit is a page of its own: a picture going up never changes it.
    expect(content(site, "toolkit/page.yaml")).toBe(toolkit);
    const facts = (): Record<string, string> =>
      (
        parse(content(site, "studio/albums/antarctica/page.yaml")) as {
          facts: Record<string, string>;
        }
      ).facts;
    expect(facts()["camera"]).toBe(CAMERAS);
    expect(facts()["lenses"]).toBe("RF100-500mm F4.5-7.1 L IS USM and RF-S10-18mm F4.5-6.3 IS STM");
    expect(record(ANT).runs[0]).toMatchObject({
      notes: expect.arrayContaining([
        expect.stringContaining("gear not on Toolkit: EOS R6 Mark II"),
        `album's camera: ${CAMERAS}`,
      ]),
    });

    // Run again: nothing is new, and the album's facts already say it.
    const again = await syncNow([d], { to: ANT });
    expect(only(again.plan)).toMatchObject({ newGear: [], albumFacts: {} });
    expect(again.results[0]).toMatchObject({ written: false });

    // A fact emptied by hand fills in again with no file to send, and the run log has that run.
    editFacts(albumFile, { camera: null });
    const logged = runLog(ANT).length;
    const filled = await syncNow([d], { to: ANT });
    expect(filled.results[0]).toMatchObject({ written: true, sent: 0 });
    expect(runLog(ANT)).toHaveLength(logged + 1);
    expect(runLog(ANT).at(-1)).toMatchObject({ notes: [`album's camera: ${CAMERAS}`] });

    // A fact typed by hand stays as typed, run after run.
    const typed = content(site, "studio/albums/antarctica/page.yaml").replace(
      /^ {2}camera: .*$/m,
      "  camera: Typed by hand",
    );
    writeFileSync(albumFile, typed);
    const look = only(await planSync([d], { to: ANT }, { dryRun: true }));
    expect(look.albumFacts).toEqual({});
    const kept = await syncNow([d], { to: ANT });
    expect(kept.results[0]).toMatchObject({ sent: 0, written: false });
    expect(content(site, "studio/albums/antarctica/page.yaml")).toBe(typed);

    // An emptied fact is filled again, with no file sent.
    editFacts(albumFile, { camera: null });
    const fixed = await syncNow([d], { to: ANT });
    expect(fixed.results[0]).toMatchObject({ sent: 0, written: true });
    expect(record(ANT).runs[0]).toMatchObject({ notes: [`album's camera: ${CAMERAS}`] });
    expect(facts()["camera"]).toBe(CAMERAS);

    // A picture no longer ticked stays on the site, so its camera stays in the facts.
    untick(
      ANT,
      ["a.jpg", "b.jpg", "c.jpg"].map((f) => join(d, f)),
    );
    const strict = only(await planSync([d], { to: ANT }));
    expect(strict.albumFacts).toEqual({});
    tick(
      ANT,
      ["a.jpg", "b.jpg", "c.jpg"].map((f) => join(d, f)),
    );

    // Taking out the only R6 picture leaves the typed facts as they are.
    const removed = await previewed(
      (job) => removeFiles(ANT, ["3"], job),
      (preview) => preview.removed,
    );
    expect(removed.albumFacts).toEqual({});
    expect(facts()["camera"]).toBe(CAMERAS);
  });
});

describe("Lightroom keywords", { tags: ["regression"], timeout: 60_000 }, () => {
  test("one keyword joins the site's labels as one tag, not its parents or its flat copy", async () => {
    const d = join(scratch(), "Antarctica");
    mkdirSync(d);
    await photo(
      d,
      "a.jpg",
      good("2024:12:28 09:00:00", {
        "XMP-lr:HierarchicalSubject": ["What", "What|Animals", "What|Animals|Penguins"],
        "XMP-dc:Subject": ["What", "Animals", "Penguins"],
      }),
      { color: "#123456" },
    );
    putRecord(site, ANT, { kind: "album" });
    tickAll(ANT, d);
    expect(only(await planSync([d], { to: ANT }, { dryRun: true })).newTags).toEqual([
      "what|Animals|Penguins",
    ]);
  });
});

describe("a page's cover", { tags: ["sanity"], timeout: 60_000 }, () => {
  test("never changes by itself: the first picture is kept as the cover before an earlier one goes on", async () => {
    const d = join(scratch(), "2024-12 Antarctica");
    mkdirSync(d);
    await photo(d, "b.jpg", good("2024:12:28 10:00:00"), { color: "#111111" });
    await photo(d, "c.jpg", good("2024:12:28 11:00:00"), { color: "#222222" });
    putRecord(site, ANT, { kind: "album" });
    tickAll(ANT, d);
    await syncNow([d], { to: ANT });
    // A later picture leaves the first one first: nothing is chosen for the page.
    await photo(d, "d.jpg", good("2024:12:28 12:00:00"), { color: "#333333" });
    tickAll(ANT, d);
    await syncNow([d], { to: ANT });
    expect(covers()).toBeUndefined();
    // An earlier one would open the page instead: b.jpg, the picture it opened with, is kept.
    await photo(d, "a.jpg", good("2024:12:28 09:00:00"), { color: "#444444" });
    tickAll(ANT, d);
    await syncNow([d], { to: ANT });
    expect(record(ANT).files.find((f) => f.name === "b.jpg")?.n).toBe(1);
    expect(covers()).toEqual([1]);
    // Once a page has a cover, it is the person's.
    await photo(d, "0.jpg", good("2024:12:28 08:00:00"), { color: "#555555" });
    tickAll(ANT, d);
    await syncNow([d], { to: ANT });
    expect(covers()).toEqual([1]);
  });
});

describe("removing files", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("takes named files out, by number or name, and never gives their numbers again", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    await syncNow([d], { to: ANT });
    editFacts(join(site, "src/content", ANT, "page.yaml"), { "top.covers": [2] });
    expect(covers()).toEqual([2]);
    editRecord(site, ANT, (r) => Object.assign(r, { order: "list", list: [3, 2, 1] }));

    await refused(removeFiles(ANT, []), "nothing goes unnamed");
    await refused(removeFiles(ANT, ["9"]), "has no file 9: its files are 01 02 03");
    // By entry, only file numbers name files.
    await refused(removeFiles(ANT, ["c.jpg"], {}, "entry"), "c.jpg isn't a file number");
    expect(await removeFiles(ANT, ["2"], { dryRun: true }, "entry")).toMatchObject({
      removed: [2],
    });
    await refused(removeFiles("studio/albums/nowhere", ["1"]), "has no record");
    expect(await removeFiles(ANT, ["2"], { dryRun: true })).toEqual({
      path: ANT,
      removed: [2],
      albumFacts: {},
      written: false,
    });
    expect(record(ANT).files).toHaveLength(3);

    expect(
      (
        await previewed(
          (job) => removeFiles(ANT, ["02", "C.JPG", "2"], job),
          (preview) => preview.removed,
        )
      ).removed,
    ).toEqual([2, 3]);
    const r = record(ANT);
    expect(r.files.map((f) => f.n)).toEqual([1]);
    expect(covers()).toBeUndefined();
    expect(r.list).toEqual([1]);
    expect(r.next).toBe(4);
    expect(r.runs[0]).toMatchObject({ counts: { removed: 2 } });
    expect(r.runs[0]).not.toHaveProperty("files");
    expect(runLog(ANT).at(-1)).toMatchObject({ files: { "02": "removed", "03": "removed" } });

    putRecord(site, "studio/albums/empty", { kind: "album" });
    await refused(removeFiles("studio/albums/empty", ["1"]), "its files are none yet");

    editFacts(join(site, "src/content", ANT, "page.yaml"), { "top.covers": [1] });
    await previewed(
      (job) => removeFiles(ANT, ["1"], job),
      (preview) => preview.removed,
    );
    putRecord(site, ANT, { ...record(ANT), order: "time", list: undefined });
    expect((await syncNow([d], { to: ANT })).results[0]).toMatchObject({ sent: 3 });
    expect(record(ANT).files.map((f) => f.n)).toEqual([4, 5, 6]);
    editFacts(join(site, "src/content", ANT, "page.yaml"), { "top.covers": [6] });
    await previewed(
      (job) => removeFiles(ANT, ["4"], job),
      (preview) => preview.removed,
    );
    expect(covers()).toEqual([6]);
    expect(record(ANT).list).toBeUndefined();
  });

  test("a removal the record refuses leaves the page as it was", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    await syncNow([d], { to: ANT });
    editFacts(join(site, "src/content", ANT, "page.yaml"), { "top.covers": [2] });
    const page = content(site, `${ANT}/page.yaml`);
    const off = followDev(() => true);
    try {
      await expect(removeFiles(ANT, ["2"], { confirm: ["2"] })).rejects.toThrow("Dev is on");
    } finally {
      off();
    }
    expect(content(site, `${ANT}/page.yaml`)).toBe(page);
    expect(covers()).toEqual([2]);
    expect(record(ANT).files).toHaveLength(3);
  });
});

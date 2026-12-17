// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Upkeep: catalog hosts, clean and fill, on a scratch site whose host is its local media folder.
// git is a fake the tests give, or a real repository made here.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { parse } from "yaml";
import { imageFile, posterFile } from "@markurtz/media-contract/files";
import { keys } from "@markurtz/media-contract/gallery";
import type { RecordFile } from "@markurtz/media-contract/records";
import { main } from "../../../src/cli.ts";
import {
  fillFile,
  type Git,
  deployedOf,
  inUse,
  keptReleases,
  keysAt,
  previewSource,
  releasesOf,
  siteGit,
  upkeepFor,
} from "../../../src/catalog/upkeep.ts";
import { Output } from "../../../src/shared/output.ts";
import { localStorage } from "../../../src/storage.ts";
import { photo, scratch } from "../../helpers/media.ts";
import { imageEntry, putRecord, siteCopy } from "../../helpers/site.ts";
import { sink } from "../shared/output.test.ts";
import { readFileSync } from "node:fs";

let site = "";
let bucket = "";
const DAY = 86_400_000;
const NOW = Date.parse("2027-02-01T00:00:00Z");
const ANT = "studio/albums/antarctica";

const run = async (args: string[], answer?: boolean) => {
  const out = sink();
  const err = sink();
  const code = await main(args, out, err, async () => answer);
  return { code, out: out.text, err: err.text };
};

/** Runs one upkeep command with a fake git and clock. */
const upkeep = async (
  name: "hosts" | "clean",
  words: string[],
  flags: Record<string, boolean>,
  git: Git,
  answer?: boolean,
) => {
  const out = sink();
  const err = sink();
  const code = await upkeepFor(git, NOW)[name]({
    words,
    flags,
    output: new Output({ json: false, quiet: false }, out, err),
    ask: async () => answer,
  });
  return { code, out: out.text, err: err.text };
};

/** A file on the local host. */
const host = (key: string, body = "x"): string => {
  const file = join(site, "public/media", key);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
  return key;
};
const hosted = (key: string): boolean => existsSync(join(site, "public/media", key));

/** git with no repository at all. */
const noGit: Git = () => undefined;

/** main's records in the fake git: one record that names no files. */
const MAIN = { [ANT]: { files: [] } };

/** A ref's name in the fake git, however git spells it. */
const name = (ref: string): string =>
  ref.replace(/^refs\/(heads|remotes\/origin)\//, "").replace(/^origin\//, "");

/** git with releases whose records name some keys, main's records and other branches' records. */
const fakeGit =
  (
    releases: Record<string, { at: number; files?: Record<string, unknown> }>,
    mainFiles: Record<string, unknown> | null = MAIN,
    branches: Record<string, Record<string, unknown>> = {},
  ): Git =>
  (args) => {
    const refs: Record<string, { files?: Record<string, unknown> } | undefined> = {
      ...releases,
      main: mainFiles ? { files: mainFiles } : undefined,
      ...Object.fromEntries(Object.entries(branches).map(([b, files]) => [b, { files }])),
    };
    // origin matches this clone: its branches are the fake's main and branches, its tags the releases.
    const heads = [...(mainFiles ? ["main"] : []), ...Object.keys(branches)];
    const tags = Object.keys(releases).map((tag) => `refs/tags/${tag}`);
    if (args[0] === "ls-remote")
      return [...heads.map((h) => `refs/heads/${h}`), ...tags].map((r) => `0123\t${r}`).join("\n");
    if (args[1] === "--format=%(objectname) %(refname)")
      return [
        "0123 refs/remotes/origin/HEAD",
        ...heads.map((h) => `0123 refs/remotes/origin/${h}`),
        ...(args.includes("refs/tags/v*") ? tags.map((t) => `0123 ${t}`) : []),
      ].join("\n");
    if (args[0] === "for-each-ref")
      return Object.entries(releases)
        .map(([tag, r]) => `${tag} ${r.at / 1000}`)
        .join("\n");
    if (args[0] === "show-ref") return refs[name(args[3] as string)] ? "" : undefined;
    if (args[0] === "rev-parse") return "apps/web/\n";
    if (args[0] === "ls-tree") {
      const files = refs[name(args[args.indexOf("--") - 1] as string)]?.files;
      return files
        ? Object.keys(files)
            .map((f) => `apps/web/src/content/media/${f}.yaml`)
            .join("\n")
        : "";
    }
    const at = (args[1] as string).lastIndexOf(":");
    const ref = (args[1] as string).slice(0, at);
    const path = (args[1] as string).slice(at + 1 + "apps/web/src/content/media/".length, -5);
    const body = refs[name(ref)]?.files?.[path];
    if (body === undefined) return undefined;
    return body === null ? "" : JSON.stringify(body);
  };

beforeEach(() => {
  site = siteCopy();
  bucket = scratch();
  vi.stubEnv("MEDIA_SITE", site);
  vi.stubEnv("MEDIA_DRIVER", "");
  vi.stubEnv("MEDIA_CLIENT_DIR", bucket);
  vi.stubEnv("CI", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("what releases use", { tags: ["smoke"] }, () => {
  test("the newest release, and each one replaced less than 30 days ago", () => {
    const rs = [
      { tag: "v1", at: NOW - 100 * DAY },
      { tag: "v2", at: NOW - 40 * DAY },
      { tag: "v3", at: NOW - 10 * DAY },
      { tag: "v4", at: NOW - DAY },
    ];
    expect(keptReleases(rs, NOW).map((r) => r.tag)).toEqual(["v2", "v3", "v4"]);
    expect(keptReleases([], NOW)).toEqual([]);
  });

  test("the release the deploy serves, whenever it was made", () => {
    // A backport and a prerelease made after the deployed release don't push it out.
    const rs = [
      { tag: "v0.9.0", at: NOW - 200 * DAY },
      { tag: "v0.10.0", at: NOW - 100 * DAY },
      { tag: "v0.9.1", at: NOW - 60 * DAY },
      { tag: "v0.11.0-rc.1", at: NOW - 40 * DAY },
    ];
    expect(deployedOf(rs)?.tag).toBe("v0.10.0");
    expect(keptReleases(rs, NOW).map((r) => r.tag)).toEqual(["v0.10.0", "v0.11.0-rc.1"]);
    expect(deployedOf([{ tag: "v1.0.0-rc.1", at: NOW }])).toBeUndefined();
  });

  test("an open pull request's records keep its photos", () => {
    const pr = { [`${ANT}-pr`]: { files: [imageEntry(1, { widths: [480] })] } };
    const use = inUse(
      fakeGit({ v1: { at: NOW - DAY, files: MAIN } }, MAIN, { "feat/x": pr, "renovate/y": {} }),
      NOW,
    );
    expect("keys" in use && [...use.keys]).toContain(imageFile(`${ANT}-pr/01`, "0123abcd", 480));
  });

  test("read from the tags' records", () => {
    const git = fakeGit({
      v1: {
        at: NOW - 50 * DAY,
        files: { [ANT]: { files: [imageEntry(1, { widths: [480] })] }, "lab/projects/empty": null },
      },
      v2: { at: NOW - 5 * DAY },
    });
    expect(releasesOf(git)?.map((r) => r.tag)).toEqual(["v1", "v2"]);
    expect([...(keysAt(git, "v1") as Set<string>)]).toEqual([
      imageFile(`${ANT}/01`, "0123abcd", 480),
    ]);
    expect(keysAt(git, "v2")).toBeUndefined();
    expect(inUse(git, NOW)).toEqual({
      unknown: expect.stringContaining("release v2 predates the media records"),
    });
    expect(releasesOf(noGit)).toBeUndefined();
    expect(siteGit(["status"])).toBeUndefined();
  });

  test("fails closed when git can't tell what is in use", () => {
    const v1 = { v1: { at: NOW - DAY, files: MAIN } };
    expect(inUse(noGit, NOW)).toEqual({ unknown: expect.stringContaining("not a git repository") });
    expect(inUse(fakeGit(v1, null), NOW)).toEqual({
      unknown: expect.stringContaining("this clone has no origin/main"),
    });
    // Local main alone isn't enough: origin/main must have records.
    expect(inUse(fakeGit(v1, {}), NOW)).toEqual({
      unknown: expect.stringContaining("origin/main has no media records"),
    });
    expect(inUse(fakeGit({}), NOW)).toEqual({
      unknown: expect.stringContaining("git fetch --tags"),
    });
    const noTags: Git = (args) =>
      args.includes("--sort=creatordate") ? undefined : fakeGit(v1)(args);
    expect(inUse(noTags, NOW)).toEqual({ unknown: expect.stringContaining("git fetch --tags") });
    const unreadable: Git = (args) => (args[0] === "show" ? undefined : fakeGit(v1)(args));
    expect(() => inUse(unreadable, NOW)).toThrow(
      /git can't read .* at refs\/remotes\/origin\/main/,
    );
    // main is there but can't be listed: fail, never read it as "no records".
    const unlisted: Git = (args) => (args[0] === "ls-tree" ? undefined : fakeGit(v1)(args));
    expect(() => inUse(unlisted, NOW)).toThrow(
      /git can't list the media records at refs\/remotes\/origin\/main/,
    );
    // main and the release tags must be origin's: a tag this clone lacks, one only it has, one
    // that moved, a stale main, or no answer from origin stops it.
    const origin =
      (lines: string): Git =>
      (args) =>
        args[0] === "ls-remote" ? lines : fakeGit(v1)(args);
    const v1Main = "0123\trefs/heads/main\n0123\trefs/tags/v1";
    expect(inUse(origin(`${v1Main}\n0123\trefs/tags/v0`), NOW)).toEqual({
      unknown: expect.stringContaining("this clone's v0 differ from origin's"),
    });
    expect(inUse(origin("0123\trefs/heads/main"), NOW)).toEqual({
      unknown: expect.stringContaining("this clone's v1 differ"),
    });
    expect(inUse(origin("0123\trefs/heads/main\n0999\trefs/tags/v1"), NOW)).toEqual({
      unknown: expect.stringContaining("this clone's v1 differ"),
    });
    expect(inUse(origin("0999\trefs/heads/main\n0123\trefs/tags/v1"), NOW)).toEqual({
      unknown: expect.stringContaining("this clone's main differ"),
    });
    const offline: Git = (args) => (args[0] === "ls-remote" ? undefined : fakeGit(v1)(args));
    expect(inUse(offline, NOW)).toEqual({ unknown: expect.stringContaining("try again online") });
    expect("keys" in inUse(fakeGit(v1), NOW)).toBe(true);
  });

  test("real git: main's records and a release's, with the site in a subfolder", () => {
    // As in the repository: git's top is above the site's folder.
    const root = scratch();
    const nested = join(root, "apps", "web");
    mkdirSync(dirname(nested), { recursive: true });
    renameSync(site, nested);
    site = nested;
    vi.stubEnv("MEDIA_SITE", site);
    const g = (...args: string[]) =>
      execFileSync("git", ["-C", root, ...args], { stdio: "ignore" });
    g("init", "-q", "-b", "main");
    // The clone is its own origin, so origin's tags are the ones here.
    g("remote", "add", "origin", root);
    g("config", "user.email", "t@example.com");
    g("config", "user.name", "T");
    putRecord(site, ANT, {
      kind: "album",
      next: 2,
      files: [imageEntry(1, { widths: [480] })],
      runs: [],
    });
    g("add", "-A");
    g("commit", "-q", "-m", "one");
    g("tag", "-a", "v9", "-m", "v9");
    g("fetch", "-q", "origin");
    putRecord(site, ANT, {
      kind: "album",
      next: 3,
      files: [imageEntry(2, { widths: [480] })],
      runs: [],
    });
    const use = inUse(siteGit, Date.now());
    expect("keys" in use && [...use.keys].toSorted()).toEqual([
      imageFile(`${ANT}/01`, "0123abcd", 480),
      imageFile(`${ANT}/02`, "0123abcd", 480),
    ]);
    expect(releasesOf(siteGit)?.map((r) => r.tag)).toEqual(["v9"]);
  });
});

describe("media catalog hosts", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("lists missing copies with their sync command, and strays", async () => {
    putRecord(site, ANT, {
      kind: "album",
      next: 3,
      files: [imageEntry(1), imageEntry(2)],
      runs: [],
    });
    const key1 = `${ANT}/01`;
    for (const w of [480, 960, 1600]) host(imageFile(key1, "0123abcd", w));
    host(imageFile(`${ANT}/02`, "0123abcd", 480));
    const stray = host(imageFile(`${ANT}/01`, "deadbeef", 480));
    const old = host("lab/projects/bench/01/v-1.pdf");
    const git = fakeGit({ v1: { at: NOW - DAY, files: MAIN } });
    const r = await upkeep("hosts", [], {}, git);
    expect(r.code).toBe(1);
    expect(r.out).toContain(
      `missing  ${ANT} 02 IMG_0002.jpg (2 copies): put it back with media sync <its folder> --to ${ANT}`,
    );
    expect(r.out).toContain(`stray    ${stray}`);
    expect(r.out).toContain(`stray    ${old}`);
    expect(r.out).toContain("1 item checked: 1 file missing, 2 stray files.");

    const one = await upkeep("hosts", [ANT], { "delete-stray": true }, git, true);
    expect(one.out).toContain("1 deleted");
    expect(hosted(stray)).toBe(false);
    expect(hosted(old)).toBe(true);
    expect((await upkeep("hosts", [ANT], { "delete-stray": true }, git, false)).out).not.toContain(
      "deleted",
    );
  });

  test("keeps strays a recent release uses, and refuses to judge before records existed", async () => {
    putRecord(site, ANT, {
      kind: "album",
      next: 2,
      files: [imageEntry(1, { widths: [480] })],
      runs: [],
    });
    host(imageFile(`${ANT}/01`, "0123abcd", 480));
    const used = host(imageFile(`${ANT}/01`, "aaaaaaaa", 480));
    const git = fakeGit({
      v1: {
        at: NOW - DAY,
        files: { [ANT]: { files: [imageEntry(1, { version: "aaaaaaaa", widths: [480] })] } },
      },
    });
    const r = await upkeep("hosts", [], {}, git);
    expect(r).toMatchObject({
      code: 0,
      out: expect.stringContaining("0 files missing, 0 stray files."),
    });
    expect(hosted(used)).toBe(true);
    const unknown = fakeGit({ v1: { at: NOW - DAY } });
    const listed = await upkeep("hosts", [], {}, unknown);
    expect(listed.out).toContain("predates the media records");
    await expect(upkeep("hosts", [], { "delete-stray": true }, unknown)).rejects.toThrow(
      /can't delete stray files/,
    );
    await expect(upkeep("hosts", ["studio/albums/none"], {}, noGit)).rejects.toThrow(
      /has no record/,
    );
  });

  test("checks a client gallery in the private bucket", async () => {
    const d = join(scratch(), "Lee");
    mkdirSync(d);
    await photo(d, "p1.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 18:00:00" });
    const G = "studio/clients/lee";
    expect((await run(["sync", d, "--to", G, "--yes"])).code).toBe(0);
    rmSync(join(bucket, keys.size("lee", "crop", "p1")));
    writeFileSync(join(bucket, "galleries/lee/stray.txt"), "x");
    const r = await run(["catalog", "hosts", G]);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`missing  p1.jpg: put it back with media sync <its folder> --to ${G}`);
    expect(r.out).toContain("stray    galleries/lee/stray.txt");
    expect((await run(["catalog", "hosts", G, "--delete-stray"], false)).out).toContain(
      "1 stray file",
    );
    expect(existsSync(join(bucket, "galleries/lee/stray.txt"))).toBe(true);
    await run(["catalog", "hosts", G, "--delete-stray", "--yes"]);
    expect(existsSync(join(bucket, "galleries/lee/stray.txt"))).toBe(false);
    expect(await run(["catalog", "hosts", "studio/clients/none"])).toMatchObject({
      code: 1,
      err: expect.stringContaining("has no gallery"),
    });
  });
});

describe("media catalog clean", { tags: ["smoke"] }, () => {
  test("deletes copies no record or kept release uses", async () => {
    putRecord(site, ANT, {
      kind: "album",
      next: 2,
      files: [imageEntry(1, { widths: [480] })],
      runs: [],
    });
    const now = host(imageFile(`${ANT}/01`, "0123abcd", 480));
    const recent = host(imageFile(`${ANT}/01`, "bbbbbbbb", 480));
    const stale = host(imageFile(`${ANT}/01`, "cccccccc", 480));
    const outside = host("studio/antarctica/01-480.webp");
    const git = fakeGit({
      v1: {
        at: NOW - 90 * DAY,
        files: { [ANT]: { files: [imageEntry(1, { version: "cccccccc", widths: [480] })] } },
      },
      v2: {
        at: NOW - 60 * DAY,
        files: { [ANT]: { files: [imageEntry(1, { version: "bbbbbbbb", widths: [480] })] } },
      },
      v3: { at: NOW - 5 * DAY, files: { [ANT]: {} } },
    });
    expect(await upkeep("clean", ["x"], {}, git).catch((e: Error) => e.message)).toContain(
      "takes no item",
    );
    const dry = await upkeep("clean", [], { "dry-run": true }, git);
    expect(dry.out).toContain(`deleted  ${stale}`);
    expect(dry.out).not.toContain(recent);
    expect(dry.out).toContain("Dry run: nothing was deleted.");
    expect((await upkeep("clean", [], {}, git, false)).out).toContain("Nothing deleted.");
    expect((await upkeep("clean", [], { yes: true }, git)).out).toContain("Deleted 1 old copy");
    expect([hosted(now), hosted(recent), hosted(stale), hosted(outside)]).toEqual([
      true,
      true,
      false,
      true,
    ]);
    expect((await upkeep("clean", [], {}, git)).out).toContain("Nothing to clean");
    expect((await upkeep("clean", [], {}, fakeGit({ v1: { at: NOW } }))).out).toContain(
      "Nothing deleted: release v1 predates",
    );
    const blind = [noGit, fakeGit({}), fakeGit({ v4: { at: NOW } }, null)];
    for (const r of await Promise.all(blind.map((g) => upkeep("clean", [], { yes: true }, g))))
      expect(r.out).toContain("Nothing deleted:");
    expect(hosted(now)).toBe(true);
  });

  test("runs as a command", async () => {
    expect((await run(["catalog", "clean", "--dry-run"])).code).toBe(0);
    expect((await run(["catalog", "hosts", ANT])).code).toBe(1);
  });
});

describe("media catalog fill", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("previews from the host's copies, pins from towns, licenses by kind", async () => {
    const {
      preview: _p,
      license: _l,
      ...bare
    } = imageEntry(1, { draft: true, widths: [960, 480], place: { town: "Ushuaia", code: "AR" } });
    putRecord(site, ANT, { kind: "album", next: 2, files: [bare], runs: [] });
    const copy = join(site, "public/media", imageFile(`${ANT}/01`, "0123abcd", 480));
    mkdirSync(dirname(copy), { recursive: true });
    await sharp({ create: { width: 48, height: 32, channels: 3, background: "#123456" } })
      .webp()
      .toFile(copy);
    const dry = await run(["catalog", "fill", "--dry-run"]);
    expect(dry.err).toBe("");
    expect(dry.out).toContain("added  01 IMG_0001.jpg: preview, pin, license");
    expect(dry.out).toContain("Dry run: nothing was written.");
    expect((await run(["catalog", "fill", ANT], false)).out).toContain("Nothing written.");
    expect((await run(["catalog", "fill", ANT, "--yes"])).out).toContain("Filled 1 record.");
    const r = parse(readFileSync(join(site, "src/content/media", `${ANT}.yaml`), "utf8")) as {
      files: RecordFile[];
      runs: { command: string }[];
    };
    expect(r.files[0]).toMatchObject({
      preview: expect.stringMatching(/^data:image\/webp/),
      license: "CC BY-NC 4.0",
      place: { pin: [expect.any(Number), expect.any(Number)] },
    });
    expect(r.runs[0]?.command).toContain("media catalog fill");
    expect((await run(["catalog", "fill"])).out).toContain("Every record has its details.");
    expect(await run(["catalog", "fill", "studio/albums/none"])).toMatchObject({
      code: 1,
      err: expect.stringContaining("has no record"),
    });
  });

  test("one file's details", async () => {
    const storage = localStorage(scratch());
    const nowhere = { named: async () => undefined };
    const film = {
      n: 1,
      kind: "video",
      name: "a.mp4",
      fingerprint: "a".repeat(64),
      version: "0123abcd",
    } as RecordFile;
    expect(previewSource("p", film)).toBe(posterFile("p/01", "0123abcd"));
    expect(previewSource("p", { ...film, kind: "file" })).toBeUndefined();
    const filled = await fillFile(
      "p",
      "paper",
      { ...film, kind: "pdf", place: { town: "Nowhere" } },
      storage,
      nowhere,
    );
    expect(filled.added).toEqual([]);
    const pinned = await fillFile(
      "p",
      "album",
      { ...film, place: { town: "Ushuaia", pin: [1, 2] }, license: "x" },
      storage,
      nowhere,
    );
    expect(pinned.added).toEqual([]);
  });
});

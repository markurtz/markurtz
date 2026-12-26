// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Upkeep: checking hosts, cleaning and filling records, on a scratch site whose host is its local media folder.
// git is a fake the tests give, or a real repository made here.
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { parse } from "yaml";
import { imageFile, posterFile } from "@markurtz/media-contract/files";
import { keys } from "@markurtz/media-contract/gallery";
import { recordFile, type RecordFile } from "@markurtz/media-contract/records";
import {
  fillFile,
  type Gh,
  type Git,
  keptDeploys,
  deployedOf,
  inUse,
  keptReleases,
  keysAt,
  previewSource,
  releasesOf,
  siteGh,
  siteGit,
  checkHosts,
  cleanHosts,
  fillRecords,
} from "../../../src/catalog/upkeep.ts";
import { InputError } from "../../../src/shared/job.ts";
import { agedOf, localStorage, type Storage } from "../../../src/storage.ts";
import { photo, scratch } from "../../helpers/media.ts";
import { imageEntry, putRecord, siteCopy } from "../../helpers/site.ts";
import { previewed, syncNow, tickAll } from "../../helpers/sync.ts";
import { readFileSync } from "node:fs";

let site = "";
let bucket = "";
const DAY = 86_400_000;
const NOW = Date.parse("2027-02-01T00:00:00Z");
const ANT = "studio/albums/antarctica";

/** A file on the local host. */
const host = (key: string, body = "x"): string => {
  const file = join(site, "public/media", key);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
  return key;
};
const hosted = (key: string): boolean => existsSync(join(site, "public/media", key));

/** GitHub with no deploys of production yet. */
const GH: Gh = () => [];

/** git with no repository at all. */
const noGit: Git = () => undefined;

/** main's records in the fake git: one record that names no files. */
const MAIN = { [ANT]: { files: [] } };

/** A ref's name in the fake git, however git spells it. */
const name = (ref: string): string =>
  ref.replace(/^refs\/(heads|remotes\/origin)\//, "").replace(/^origin\//, "");

/** A record written before page folders, at `media/<page path>.yaml`: its key in the fake git. */
const before = (path: string): string => `old:${path}`;

/** A record's file in the fake git, by its page folder: today's place, or the one before page folders. */
const fileOf = (folder: string): string =>
  folder.startsWith("old:")
    ? `apps/web/src/content/media/${folder.slice("old:".length)}.yaml`
    : `apps/web/${recordFile(folder)}`;

/**
 * git with releases whose records name some keys, main's records and other branches' records.
 * Each record is given by its page folder (Home's is ""), and sits where a record does today.
 */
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
      return files ? Object.keys(files).map(fileOf).join("\n") : "";
    }
    const at = (args[1] as string).lastIndexOf(":");
    const ref = (args[1] as string).slice(0, at);
    const file = (args[1] as string).slice(at + 1);
    const files = refs[name(ref)]?.files ?? {};
    const body = files[Object.keys(files).find((f) => fileOf(f) === file) ?? ""];
    if (body === undefined) return undefined;
    return body === null ? "" : JSON.stringify(body);
  };

beforeEach(() => {
  site = siteCopy();
  bucket = scratch();
  vi.stubEnv("MANAGE_SITE", site);
  vi.stubEnv("MANAGE_DRIVER", "");
  vi.stubEnv("MANAGE_CLIENT_DIR", bucket);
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

  test("an open pull request's records keep its photos", async () => {
    const pr = { [`${ANT}-pr`]: { files: [imageEntry(1, { widths: [480] })] } };
    const use = await inUse(
      fakeGit({ v1: { at: NOW - DAY, files: MAIN } }, MAIN, { "feat/x": pr, "renovate/y": {} }),
      NOW,
      GH,
    );
    expect("keys" in use && [...use.keys]).toContain(imageFile(`${ANT}-pr/01`, "0123abcd", 480));
  });

  test("reads Home's record, a dated post's, and a release's from before page folders", async () => {
    const POST = "blog/posts/2025-06-the-post";
    const git = fakeGit(
      {
        v1: {
          at: NOW - DAY,
          files: { [before(ANT)]: { files: [imageEntry(1, { widths: [480] })] } },
        },
      },
      {
        "": { files: [imageEntry(2, { widths: [480] })] },
        [POST]: { files: [imageEntry(3, { widths: [480] })] },
        [ANT]: { files: [imageEntry(4, { widths: [480] })] },
      },
    );
    const use = await inUse(git, NOW, GH);
    expect("keys" in use && [...use.keys].toSorted()).toEqual(
      [
        imageFile("blog/posts/the-post/03", "0123abcd", 480),
        imageFile("home/02", "0123abcd", 480),
        imageFile(`${ANT}/01`, "0123abcd", 480),
        imageFile(`${ANT}/04`, "0123abcd", 480),
      ].toSorted(),
    );
  });

  test("read from the tags' records", async () => {
    const git = fakeGit({
      v1: {
        at: NOW - 50 * DAY,
        files: { [ANT]: { files: [imageEntry(1, { widths: [480] })] }, "lab/projects/empty": null },
      },
      v2: { at: NOW - 5 * DAY },
    });
    expect((await releasesOf(git))?.map((r) => r.tag)).toEqual(["v1", "v2"]);
    expect([...((await keysAt(git, "v1")) as Set<string>)]).toEqual([
      imageFile(`${ANT}/01`, "0123abcd", 480),
    ]);
    expect(await keysAt(git, "v2")).toBeUndefined();
    expect(await inUse(git, NOW, GH)).toEqual({
      unknown: expect.stringContaining("release v2 predates the media records"),
    });
    expect(await releasesOf(noGit)).toBeUndefined();
    expect(await siteGit(["status"])).toBeUndefined();
  });

  test("fails closed when git can't tell what is in use", async () => {
    const v1 = { v1: { at: NOW - DAY, files: MAIN } };
    expect(await inUse(noGit, NOW, GH)).toEqual({
      unknown: expect.stringContaining("not a git repository"),
    });
    expect(await inUse(fakeGit(v1, null), NOW, GH)).toEqual({
      unknown: expect.stringContaining("this clone has no origin/main"),
    });
    // Local main alone isn't enough: origin/main must have records.
    expect(await inUse(fakeGit(v1, {}), NOW, GH)).toEqual({
      unknown: expect.stringContaining("origin/main has no media records"),
    });
    expect(await inUse(fakeGit({}), NOW, GH)).toEqual({
      unknown: expect.stringContaining("git fetch --tags"),
    });
    const noTags: Git = (args) =>
      args.includes("--sort=creatordate") ? undefined : fakeGit(v1)(args);
    expect(await inUse(noTags, NOW, GH)).toEqual({
      unknown: expect.stringContaining("git fetch --tags"),
    });
    const unreadable: Git = (args) => (args[0] === "show" ? undefined : fakeGit(v1)(args));
    await expect(inUse(unreadable, NOW, GH)).rejects.toThrow(
      /git can't read .* at refs\/remotes\/origin\/main/,
    );
    // main is there but can't be listed: fail, never read it as "no records".
    const unlisted: Git = (args) => (args[0] === "ls-tree" ? undefined : fakeGit(v1)(args));
    await expect(inUse(unlisted, NOW, GH)).rejects.toThrow(
      /git can't list the media records at refs\/remotes\/origin\/main/,
    );
    // main and the release tags must be origin's: a tag this clone lacks, one only it has, one
    // that moved, a stale main, or no answer from origin stops it.
    const origin =
      (lines: string): Git =>
      (args) =>
        args[0] === "ls-remote" ? lines : fakeGit(v1)(args);
    const v1Main = "0123\trefs/heads/main\n0123\trefs/tags/v1";
    expect(await inUse(origin(`${v1Main}\n0123\trefs/tags/v0`), NOW, GH)).toEqual({
      unknown: expect.stringContaining("this clone's v0 differ from origin's"),
    });
    expect(await inUse(origin("0123\trefs/heads/main"), NOW, GH)).toEqual({
      unknown: expect.stringContaining("this clone's v1 differ"),
    });
    expect(await inUse(origin("0123\trefs/heads/main\n0999\trefs/tags/v1"), NOW, GH)).toEqual({
      unknown: expect.stringContaining("this clone's v1 differ"),
    });
    expect(await inUse(origin("0999\trefs/heads/main\n0123\trefs/tags/v1"), NOW, GH)).toEqual({
      unknown: expect.stringContaining("this clone's main differ"),
    });
    // A branch and a tag of one name are two refs: a branch origin has that this clone lacks is
    // seen, though a tag of its name matches.
    expect(await inUse(origin(`0999\trefs/heads/v1\n${v1Main}`), NOW, GH)).toEqual({
      unknown: expect.stringContaining("this clone's v1 differ"),
    });
    const offline: Git = (args) => (args[0] === "ls-remote" ? undefined : fakeGit(v1)(args));
    expect(await inUse(offline, NOW, GH)).toEqual({
      unknown: expect.stringContaining("try again online"),
    });
    expect("keys" in (await inUse(fakeGit(v1), NOW, GH))).toBe(true);
  });

  test("real git: main's records and a release's, with the site in a subfolder", async () => {
    // As in the repository: git's top is above the site's folder.
    const root = scratch();
    const nested = join(root, "apps", "web");
    mkdirSync(dirname(nested), { recursive: true });
    renameSync(site, nested);
    site = nested;
    vi.stubEnv("MANAGE_SITE", site);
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
    const use = await inUse(siteGit, Date.now(), GH);
    expect("keys" in use && [...use.keys].toSorted()).toEqual([
      imageFile(`${ANT}/01`, "0123abcd", 480),
      imageFile(`${ANT}/02`, "0123abcd", 480),
    ]);
    expect((await releasesOf(siteGit))?.map((r) => r.tag)).toEqual(["v9"]);
  });
});

/**
 * A fake gh answering production's deploys, newest first, each with the content it noted as live
 * (deploy.mjs's note), if any.
 */
const deploysGh =
  (deploys: { sha: string; days: number; live?: string }[]): Gh =>
  (path) => {
    const page = Number(/[?&]page=(\d+)/.exec(path)?.[1] ?? 1);
    if (path.includes("/statuses")) {
      const live = deploys[Number(/deployments\/(\d+)/.exec(path)?.[1])]?.live;
      return [
        { state: "success", description: "" },
        ...(live ? [{ state: "in_progress", description: `Live content ${live}` }] : []),
      ];
    }
    return deploys
      .map((d, id) => ({ id, sha: d.sha, created_at: new Date(NOW - d.days * DAY).toISOString() }))
      .slice((page - 1) * 100, page * 100);
  };

/** A full commit id, all of one character. */
const full = (c: string): string => c.repeat(40);

describe("what production's deploys use", { tags: ["smoke"] }, () => {
  test("every deploy in the last 30 days with its live content, and the live one before them", async () => {
    const gh = deploysGh([
      { sha: "c", days: 1 },
      { sha: "b", days: 20, live: full("b") },
      // Waited: green, with no note, so it never counts as live.
      { sha: "x", days: 40 },
      { sha: "a", days: 45, live: full("a") },
      { sha: "old", days: 90, live: full("0") },
    ]);
    expect((await keptDeploys(gh, NOW))?.map((d) => d.sha)).toEqual([
      "c",
      "b",
      full("b"),
      full("a"),
    ]);
    expect(await keptDeploys(() => [], NOW)).toEqual([]);
    expect(await keptDeploys(() => undefined, NOW)).toBeUndefined();
    const noStates: Gh = (path) => (path.includes("/statuses") ? undefined : gh(path));
    expect(await keptDeploys(noStates, NOW)).toBeUndefined();
  });

  test("a long wait keeps the content that went live before it, however old", async () => {
    const waits = Array.from({ length: 150 }, (_, i) => ({ sha: `w${i}`, days: i / 3 }));
    const gh = deploysGh([
      ...waits,
      { sha: "l", days: 70, live: full("1") },
      { sha: "m", days: 80, live: full("2") },
    ]);
    const kept = (await keptDeploys(gh, NOW))?.map((d) => d.sha);
    expect(kept).toContain(full("1"));
    expect(kept).not.toContain(full("2"));
    expect(kept).not.toContain("w149");
  });

  test("reads the next page while the window goes on", async () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ sha: `s${i}`, days: i / 10 }));
    const gh = deploysGh([...many, { sha: "live", days: 50, live: full("9") }]);
    const kept = (await keptDeploys(gh, NOW))?.map((d) => d.sha);
    expect(kept).toHaveLength(101);
    expect(kept?.at(-1)).toBe(full("9"));
  });

  test("siteGh runs gh api in the site's folder, and gives undefined when gh fails", async () => {
    const bin = scratch();
    const gh = join(bin, "gh");
    writeFileSync(
      gh,
      `#!/bin/sh\n[ "$2" = fails ] && exit 1\nprintf '{"path":"%s","in":"%s"}' "$2" "$PWD"\n`,
    );
    chmodSync(gh, 0o755);
    vi.stubEnv("PATH", `${bin}:${process.env["PATH"] ?? ""}`);
    expect(await siteGh("repos/{owner}/{repo}/deployments")).toEqual({
      path: "repos/{owner}/{repo}/deployments",
      in: realpathSync(site),
    });
    expect(await siteGh("fails")).toBeUndefined();
  });

  test("keeps what each kept deploy's records use, and fails closed without them", async () => {
    const v1 = { v1: { at: NOW - 100 * DAY, files: MAIN } };
    const live = { [`${ANT}-live`]: { files: [imageEntry(1, { widths: [480] })] } };
    const git = fakeGit(v1, MAIN, { "deploy-commit": live });
    const use = await inUse(git, NOW, deploysGh([{ sha: "deploy-commit", days: 3 }]));
    expect("keys" in use && [...use.keys]).toContain(imageFile(`${ANT}-live/01`, "0123abcd", 480));
    // A deploy whose commit has no records (from before them) keeps nothing more.
    expect("keys" in (await inUse(git, NOW, deploysGh([{ sha: "renovate/y", days: 3 }])))).toBe(
      true,
    );
    expect(await inUse(git, NOW, () => undefined)).toEqual({
      unknown: expect.stringContaining("gh can't read markurtz.com's deploys"),
    });
    const lacking: Git = (args) =>
      args[0] === "ls-tree" && args.includes("gone") ? undefined : git(args);
    expect(await inUse(lacking, NOW, deploysGh([{ sha: "gone", days: 3 }]))).toEqual({
      unknown: expect.stringContaining("this clone lacks gone"),
    });
  });
});

describe("checking hosts", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("lists missing copies and strays, and deletes strays when asked", async () => {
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
    const r = await checkHosts(undefined, {}, {}, git, NOW, GH);
    expect(r).toMatchObject({
      checked: 1,
      missing: [
        {
          path: ANT,
          n: 2,
          name: "IMG_0002.jpg",
          keys: [imageFile(`${ANT}/02`, "0123abcd", 960), imageFile(`${ANT}/02`, "0123abcd", 1600)],
        },
      ],
      deleted: 0,
    });
    expect(r.strays.toSorted()).toEqual([old, stray].toSorted());
    expect(r).not.toHaveProperty("unknown");

    const dry = await checkHosts(ANT, { deleteStray: true }, { dryRun: true }, git, NOW, GH);
    expect(dry).toMatchObject({ strays: [stray], deleted: 0 });
    expect(hosted(stray)).toBe(true);
    expect(
      await previewed(
        (job) => checkHosts(ANT, { deleteStray: true }, job, git, NOW, GH),
        (preview) => preview.strays,
      ),
    ).toMatchObject({
      deleted: 1,
    });
    expect(hosted(stray)).toBe(false);
    expect(hosted(old)).toBe(true);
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
    expect(await checkHosts(undefined, {}, {}, git, NOW, GH)).toMatchObject({
      missing: [],
      strays: [],
    });
    expect(hosted(used)).toBe(true);
    const unknown = fakeGit({ v1: { at: NOW - DAY } });
    expect((await checkHosts(undefined, {}, {}, unknown, NOW, GH)).unknown).toContain(
      "predates the media records",
    );
    const refused = checkHosts(undefined, { deleteStray: true }, {}, unknown, NOW, GH);
    await expect(refused).rejects.toBeInstanceOf(InputError);
    await expect(refused).rejects.toThrow(/can't delete leftover files/);
    // A look still lists them, and says why none can go.
    const look = await checkHosts(
      undefined,
      { deleteStray: true },
      { dryRun: true },
      unknown,
      NOW,
      GH,
    );
    expect(look).toMatchObject({ deleted: 0, unknown: expect.stringContaining("predates") });
    await expect(checkHosts("studio/albums/none", {}, {}, noGit, NOW, GH)).rejects.toThrow(
      /has no record/,
    );
    // The public host has no dev one: with Dev on, it is left alone.
    await Promise.all(
      [
        checkHosts(undefined, {}, { dev: true }, git, NOW, GH),
        cleanHosts({ dev: true }, git, NOW, GH),
        fillRecords(undefined, { dev: true }),
      ].map((onDev) => expect(onDev).rejects.toThrow(/^Dev is on, and .* has no dev host/)),
    );
  });

  test("checks a client gallery in the private bucket", async () => {
    const d = join(scratch(), "Lee");
    mkdirSync(d);
    await photo(d, "p1.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 18:00:00" });
    const G = "studio/clients/lee";
    tickAll(G, d);
    await syncNow([d], { to: G });
    rmSync(join(bucket, keys.size("lee", "crop", "p1")));
    writeFileSync(join(bucket, "galleries/lee/stray.txt"), "x");
    expect(await checkHosts(G)).toMatchObject({
      checked: 1,
      missing: [{ path: G, name: "p1.jpg", keys: [keys.size("lee", "crop", "p1")] }],
      strays: ["galleries/lee/stray.txt"],
      deleted: 0,
    });
    expect(await checkHosts(G, { deleteStray: true }, { dryRun: true })).toMatchObject({
      deleted: 0,
    });
    expect(existsSync(join(bucket, "galleries/lee/stray.txt"))).toBe(true);
    expect(
      await previewed(
        (job) => checkHosts(G, { deleteStray: true }, job),
        (preview) => preview.strays,
      ),
    ).toMatchObject({ deleted: 1 });
    expect(existsSync(join(bucket, "galleries/lee/stray.txt"))).toBe(false);
    expect(await checkHosts(G)).toMatchObject({ missing: [{ name: "p1.jpg" }], strays: [] });
    await expect(checkHosts("studio/clients/none")).rejects.toThrow("has no gallery");
  });
});

describe("cleaning hosts", { tags: ["smoke"] }, () => {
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
    expect(await cleanHosts({ dryRun: true }, git, NOW, GH)).toMatchObject({
      old: [stale],
      deleted: 0,
    });
    expect(hosted(stale)).toBe(true);
    await expect(cleanHosts({}, git, NOW, GH)).rejects.toThrow("confirm what this deletes");
    expect(
      await previewed(
        (job) => cleanHosts(job, git, NOW, GH),
        (preview) => preview.old,
      ),
    ).toMatchObject({ old: [stale], deleted: 1 });
    expect([hosted(now), hosted(recent), hosted(stale), hosted(outside)]).toEqual([
      true,
      true,
      false,
      true,
    ]);
    expect(await cleanHosts({}, git, NOW, GH)).toMatchObject({ old: [], deleted: 0 });
    expect((await cleanHosts({}, fakeGit({ v1: { at: NOW } }), NOW, GH)).unknown).toContain(
      "release v1 predates",
    );
    const blind = [noGit, fakeGit({}), fakeGit({ v4: { at: NOW } }, null)];
    for (const r of await Promise.all(blind.map((g) => cleanHosts({}, g, NOW, GH))))
      expect(r).toMatchObject({ unknown: expect.any(String), deleted: 0 });
    expect(hosted(now)).toBe(true);
  });

  test("never takes away a file written lately, which another clone's work may name", async () => {
    putRecord(site, ANT, {
      kind: "album",
      next: 2,
      files: [imageEntry(1, { widths: [480] })],
      runs: [],
    });
    host(imageFile(`${ANT}/01`, "0123abcd", 480));
    const lately = host(imageFile(`${ANT}/01`, "dddddddd", 480));
    const long = host(imageFile(`${ANT}/01`, "eeeeeeee", 480));
    const at = (key: string, when: number) =>
      utimesSync(join(site, "public/media", key), new Date(when), new Date(when));
    at(lately, NOW - 2 * DAY);
    at(long, NOW - 40 * DAY);
    const git = fakeGit({ v1: { at: NOW - DAY, files: MAIN } });
    expect(await cleanHosts({ dryRun: true }, git, NOW, GH)).toMatchObject({ old: [long] });
    expect((await checkHosts(ANT, {}, {}, git, NOW, GH)).strays).toEqual([long]);
    // A host that can't say when a file was written keeps them all.
    expect(await agedOf({ list: async () => ["a"] } as unknown as Storage, "")).toEqual([
      { key: "a", at: Number.NaN },
    ]);
  });

  test("reads this clone's git by default", async () => {
    expect(await cleanHosts({ dryRun: true })).toMatchObject({ deleted: 0 });
    expect(await checkHosts(undefined)).toMatchObject({ checked: 0 });
  });
});

describe("filling records", { tags: ["smoke"], timeout: 60_000 }, () => {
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
    // A look draws no preview: it only asks whether the copy is there.
    const drawn = vi.spyOn(sharp.prototype, "toBuffer");
    expect(await fillRecords(undefined, { dryRun: true })).toEqual({
      items: [{ path: ANT, added: ["01 IMG_0001.jpg: preview, pin, license"] }],
      written: false,
    });
    expect(drawn).not.toHaveBeenCalled();
    drawn.mockRestore();
    // Given the app's own places, their pin is the one written.
    const own = await fillRecords(ANT, { dryRun: true }, { pinOf: async () => undefined });
    expect(own.items[0]?.added).toEqual(["01 IMG_0001.jpg: preview, license"]);
    await expect(fillRecords(ANT, { confirm: [] })).rejects.toThrow("changed since the preview");
    expect(
      (await fillRecords(ANT, { confirm: [`${ANT} 01 IMG_0001.jpg: preview, pin, license`] }))
        .written,
    ).toBe(true);
    const r = parse(readFileSync(join(site, "src/content", ANT, "media.yaml"), "utf8")) as {
      files: RecordFile[];
      runs: { command: string }[];
    };
    expect(r.files[0]).toMatchObject({
      preview: expect.stringMatching(/^data:image\/webp/),
      license: "CC BY-NC 4.0",
      place: { pin: [expect.any(Number), expect.any(Number)] },
    });
    expect(r.runs[0]?.command).toBe("Site manager: fill");
    expect(await fillRecords()).toEqual({ items: [], written: false });
    await expect(fillRecords("studio/albums/none")).rejects.toThrow("has no record");
  });
  test("one file's details", async () => {
    const storage = localStorage(scratch());
    const nowhere = { pinOf: async () => undefined };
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
    // A named place with no town is pinned as a sync pins it.
    const asked: unknown[] = [];
    const harbor = await fillFile(
      "p",
      "album",
      { ...film, place: { name: "Neko Harbor", code: "AQ" }, license: "x" },
      storage,
      {
        pinOf: async (facts) => {
          asked.push(facts);
          return { lat: -64.84, lon: -62.53 };
        },
      },
    );
    expect(harbor.added).toEqual(["pin"]);
    expect(harbor.file.place).toEqual({ name: "Neko Harbor", code: "AQ", pin: [-64.84, -62.53] });
    expect(asked).toEqual([
      { location: "Neko Harbor", town: undefined, country: undefined, countryCode: "AQ" },
    ]);
  });
});

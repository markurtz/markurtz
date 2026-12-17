// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Upkeep of the hosts and records:
 *
 * - `media catalog hosts [item] [--delete-stray]` checks the host against the records: each file a
 *   record names but the host lacks, with the sync command that puts it back, and each stray file
 *   no record or recent release uses, deleted only with the flag.
 * - `media catalog clean` deletes old web copies 30 days after the newest release stopped using
 *   them.
 * - `media catalog fill` adds the small details a record lacks and can get without the
 *   originals: blurred previews (from the host's copies), map pins (from the town) and licenses.
 *
 * What a release uses is read from its tag's records with git, so nothing is deleted that a
 * deployed site still shows. The current records and main's count as in use too.
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { entryFiles, keys, type Gallery } from "@markurtz/media-contract/gallery";
import { imageFile, posterFile } from "@markurtz/media-contract/files";
import {
  fileKey,
  fileNumber,
  ITEM_KINDS,
  ITEMS,
  RECORDS_DIR,
  type MediaRecord,
  type RecordFile,
} from "@markurtz/media-contract/records";
import { Gazetteer } from "../meta/places.ts";
import { type Command, type Context, UsageError } from "../shared/args.ts";
import { goAhead } from "../shared/ask.ts";
import { clientFromEnv, devFlag, ledgerKey, readJson, runsKey } from "../shared/client.ts";
import { count, EXIT } from "../shared/output.ts";
import { pool } from "../shared/pool.ts";
import { withExifTool } from "../shared/run.ts";
import { siteDir } from "../shared/site.ts";
import { storageFromEnv, type Storage } from "../storage.ts";
import { makePreview } from "../sync/make/image.ts";
import { copiesOf } from "../sync/match.ts";
import { licenseFor } from "../sync/record.ts";
import { galleryOf } from "./links.ts";
import { allRecords, itemOf, withRun, writeRecord } from "./records.ts";

/** How long an old copy stays after the newest release stopped using it. */
export const GRACE_DAYS = 30;
const DAY_MS = 86_400_000;

/** The folders public items keep their files in on the host. */
export const PUBLIC_FOLDERS = ITEM_KINDS.filter((k) => k !== "gallery").map(
  (k) => `${ITEMS[k].folder}/`,
);

/** Every host key a set of records uses. */
export const keysOf = (
  records: readonly { path: string; record: Pick<MediaRecord, "files"> }[],
): Set<string> =>
  new Set(records.flatMap(({ path, record }) => record.files.flatMap((f) => copiesOf(path, f))));

/** Runs git in the site's repository; undefined when it fails (no repository, no such ref). */
export type Git = (args: readonly string[]) => string | undefined;

/** git in the site's folder. */
export const siteGit: Git = (args) => {
  try {
    return execFileSync("git", ["-C", siteDir(), ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return undefined;
  }
};

/** A release: its tag and when it was made, in ms. */
export interface Release {
  readonly tag: string;
  readonly at: number;
}

/** Every release tag (`v…`), oldest first; undefined when git can't list them. */
export const releasesOf = (git: Git): Release[] | undefined =>
  git([
    "for-each-ref",
    "refs/tags/v*",
    "--sort=creatordate",
    "--format=%(refname:short) %(creatordate:unix)",
  ])
    ?.split("\n")
    .filter(Boolean)
    .map((line) => {
      const [tag, at] = line.split(" ");
      return { tag: tag as string, at: Number(at) * 1000 };
    });

/**
 * The release the deploy serves: the highest version that isn't a prerelease, as
 * `.github/scripts/deploy.mjs` picks it, whenever it was made.
 */
export const deployedOf = (releases: readonly Release[]): Release | undefined =>
  releases
    .filter((r) => !r.tag.includes("-"))
    .toSorted((a, b) => b.tag.localeCompare(a.tag, "en", { numeric: true }))[0];

/**
 * The releases a deployed site may still show: the deployed one, the newest, and each one a newer
 * release replaced less than the grace period ago.
 */
export const keptReleases = (releases: readonly Release[], now: number): Release[] => {
  const deployed = deployedOf(releases);
  return releases.filter((r, i) => {
    const next = releases[i + 1];
    return r === deployed || next === undefined || now - next.at < GRACE_DAYS * DAY_MS;
  });
};

/**
 * The records at a git ref, as host keys.
 *
 * @returns The keys, or undefined when the ref has no records (it predates them), so what it uses
 *   can't be told.
 */
export const keysAt = (git: Git, ref: string): Set<string> | undefined => {
  const prefix = (git(["rev-parse", "--show-prefix"]) ?? "").trim();
  const dir = `${prefix}${RECORDS_DIR}`;
  // --full-tree: git runs in the site's folder, and the records' path is from the repository's top.
  const listed = git(["ls-tree", "-r", "--full-tree", "--name-only", ref, "--", dir]);
  if (listed === undefined) throw new Error(`git can't list the media records at ${ref}`);
  const files = listed.split("\n").filter((f) => f.endsWith(".yaml"));
  if (!files.length) return undefined;
  return keysOf(
    files.map((f) => {
      const body = git(["show", `${ref}:${f}`]);
      // A record git lists but can't read would hide the files it names: never guess.
      if (body === undefined) throw new Error(`git can't read ${f} at ${ref}`);
      // Read loosely: an older release's records may lack fields the schema wants today.
      const record = parse(body) as Pick<MediaRecord, "files"> | null;
      return {
        path: f.slice(dir.length + 1, -".yaml".length),
        record: { files: record?.files ?? [] },
      };
    }),
  );
};

/** A ref's short name: main for origin's main as either side names it, else the tag. */
const shortRef = (ref: string): string => ref.replace(/^refs\/(heads|remotes\/origin|tags)\//, "");

/** Refs as `<object id> <ref>` lines, by short name. */
const refIds = (lines: string): Map<string, string> =>
  new Map(
    lines
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [id, ref] = line.split(/\s+/);
        return [shortRef(ref as string), id as string];
      }),
  );

/** This clone's copies of origin's branches, as `refs/remotes/origin/<name>`, origin's HEAD left out. */
const originBranches = (lines: string): string[] =>
  lines
    .split("\n")
    .map((line) => line.split(/\s+/)[1] ?? "")
    .filter((ref) => ref.startsWith("refs/remotes/origin/") && ref !== "refs/remotes/origin/HEAD");

/**
 * Where this clone's copies of origin's branches and release tags differ from origin's, by name;
 * undefined when either side can't be listed.
 */
export const staleRefs = (git: Git): string[] | undefined => {
  const there = git(["ls-remote", "--refs", "origin", "refs/heads/*", "refs/tags/v*"]);
  const here = git([
    "for-each-ref",
    "--format=%(objectname) %(refname)",
    "refs/remotes/origin/",
    "refs/tags/v*",
  ]);
  if (there === undefined || here === undefined) return undefined;
  const a = refIds(there);
  const b = refIds(here);
  b.delete("HEAD");
  return [...new Set([...a.keys(), ...b.keys()])].filter((n) => a.get(n) !== b.get(n)).toSorted();
};

/** What the host must keep: the keys in use, or why that can't be told. */
export type InUse = { readonly keys: Set<string> } | { readonly unknown: string };

/**
 * The keys the current records, origin's branches' records (main's, and an open pull request's,
 * whose preview loads its photos from the same host) and the kept releases use.
 *
 * It fails closed: with no repository, branches or release tags that aren't origin's (a stale or
 * shallow clone, tags not fetched or made here, origin out of reach), or no origin/main with
 * records, what is in use can't be told, and nothing may be deleted.
 */
export const inUse = (git: Git, now: number): InUse => {
  if (git(["rev-parse", "--git-dir"]) === undefined)
    return { unknown: "the site's folder is not a git repository git can read" };
  // A stale main misses what the dev site shows; a missing, extra or moved tag changes which
  // releases are kept. So this clone's main and release tags must be origin's, exactly.
  const stale = staleRefs(git);
  if (stale === undefined)
    return {
      unknown:
        "git can't compare this clone's main and release tags with origin's; try again online",
    };
  if (stale.length)
    return {
      unknown: `this clone's ${stale.join(", ")} differ from origin's; run git fetch origin --prune --tags --force, and delete release tags origin doesn't have`,
    };
  const used = keysOf(allRecords());
  // origin/main is what the dev site shows: it must be here, with records. Local main only adds.
  if (git(["show-ref", "--verify", "--quiet", "refs/remotes/origin/main"]) === undefined)
    return { unknown: "this clone has no origin/main; fetch main" };
  const main = keysAt(git, "refs/remotes/origin/main");
  if (!main) return { unknown: "origin/main has no media records here; fetch main" };
  for (const k of main) used.add(k);
  const branches = originBranches(
    git(["for-each-ref", "--format=%(objectname) %(refname)", "refs/remotes/origin/"]) ?? "",
  ).filter((ref) => ref !== "refs/remotes/origin/main");
  if (git(["show-ref", "--verify", "--quiet", "refs/heads/main"]) !== undefined)
    branches.push("refs/heads/main");
  // A branch git can't read stops the run (keysAt throws); one with no records uses nothing.
  for (const ref of branches) for (const k of keysAt(git, ref) ?? []) used.add(k);
  const releases = releasesOf(git);
  if (!releases?.length)
    return { unknown: "git lists no release tags here; fetch them with git fetch --tags" };
  for (const r of keptReleases(releases, now)) {
    const at = keysAt(git, r.tag);
    if (!at)
      return {
        unknown: `release ${r.tag} predates the media records, so what it uses can't be told; this works once a release with records is out`,
      };
    for (const k of at) used.add(k);
  }
  return { keys: used };
};

/** Every public file on the host, in the item folders only. */
const publicFiles = async (storage: Storage, path?: string): Promise<string[]> =>
  path === undefined
    ? (await Promise.all(PUBLIC_FOLDERS.map((f) => storage.list(f)))).flat()
    : storage.list(`${path}/`);

/** A gallery's files that its gallery.json doesn't name. */
const galleryStrays = (gallery: Gallery, files: readonly string[]): string[] => {
  const known = new Set([
    keys.gallery(gallery.id),
    keys.zip(gallery.id),
    ledgerKey(gallery.id),
    runsKey(gallery.id),
    ...gallery.photos.flatMap((p) => entryFiles(gallery.id, p)),
  ]);
  return files.filter((f) => !known.has(f));
};

/** Checks one client gallery's files in the private bucket. */
const galleryHosts = async (ctx: Context): Promise<number> => {
  const { output, flags } = ctx;
  const { path, id } = galleryOf(ctx.words[0], "media catalog hosts --help");
  const client = clientFromEnv(flags["dev"] === true);
  const gallery = await readJson<Gallery>(client.storage, keys.gallery(id));
  if (!gallery) throw new Error(`${path} has no gallery in ${client.name}`);
  const files = await client.storage.list(`galleries/${id}/`);
  const have = new Set(files);
  const missing = gallery.photos.filter((p) => entryFiles(id, p).some((k) => !have.has(k)));
  const strays = galleryStrays(gallery, files);
  for (const p of missing)
    output.line(
      `  missing  ${p.file}: put it back with media sync <its folder> --to ${path}${devFlag(client)}`,
    );
  for (const s of strays) output.line(`  stray    ${s}`);
  if (
    strays.length &&
    flags["delete-stray"] === true &&
    (await goAhead(ctx, `Delete ${count(strays.length, "stray file")}?`))
  )
    await pool(strays, 4, (k) => client.storage.delete(k));
  output.summary(
    `${path}: ${count(gallery.photos.length, "photo")}, ${count(missing.length, "photo")} with missing files, ${count(strays.length, "stray file")}.`,
  );
  output.result({ path, missing: missing.map((p) => p.file), strays });
  return missing.length ? EXIT.failed : EXIT.ok;
};

const hostsRun = async (ctx: Context, git: Git = siteGit, now = Date.now()): Promise<number> => {
  const { output, flags } = ctx;
  const hint = "media catalog hosts --help";
  if (ctx.words[0] !== undefined && itemOf(ctx.words[0], hint).kind === "gallery")
    return galleryHosts(ctx);
  const only = ctx.words[0] === undefined ? undefined : itemOf(ctx.words[0], hint).path;
  const storage = storageFromEnv();
  const records = allRecords().filter((r) => only === undefined || r.path === only);
  if (only !== undefined && !records.length) throw new Error(`${only} has no record`);
  const hosted = new Set(await publicFiles(storage, only));
  const missing: { path: string; file: RecordFile; keys: string[] }[] = [];
  for (const { path, record } of records)
    for (const f of record.files) {
      const gone = copiesOf(path, f).filter((k) => !hosted.has(k));
      if (gone.length) missing.push({ path, file: f, keys: gone });
    }
  const use = inUse(git, now);
  const current = keysOf(records);
  const strays = [...hosted].filter((k) => !current.has(k) && !("keys" in use && use.keys.has(k)));
  output.line(`${only ?? "every item"} on ${storage.name}`);
  for (const m of missing)
    output.line(
      `  missing  ${m.path} ${fileNumber(m.file.n)} ${m.file.name} (${count(m.keys.length, "copy", "copies")}): put it back with media sync <its folder> --to ${m.path}`,
    );
  for (const s of strays) output.line(`  stray    ${s}`);
  if ("unknown" in use && strays.length)
    output.line(`  These files are in no record, but ${use.unknown}, so they stay.`);
  let deleted = 0;
  if (strays.length && flags["delete-stray"] === true) {
    if ("unknown" in use) throw new Error(`can't delete stray files: ${use.unknown}`);
    if (await goAhead(ctx, `Delete ${count(strays.length, "stray file")} from ${storage.name}?`)) {
      await pool(strays, 4, (k) => storage.delete(k));
      deleted = strays.length;
    }
  }
  output.summary(
    `${count(records.length, "item")} checked: ${count(missing.length, "file")} missing, ${count(strays.length, "stray file")}${deleted ? `, ${deleted} deleted` : ""}.`,
  );
  output.result({
    missing: missing.map((m) => ({ path: m.path, n: m.file.n, keys: m.keys })),
    strays,
    deleted,
  });
  return missing.length ? EXIT.failed : EXIT.ok;
};

export const hostsCommand: Command = {
  name: "hosts",
  summary: "Check the host against the records: missing files and strays",
  usage: "[item]",
  flags: {
    "delete-stray": { help: "Delete the files no record or recent release uses (asks first)" },
  },
  more: [
    "A missing file comes with the sync command that puts it back. A stray file is one no",
    "record, origin's branches' records or a release the deploy may show uses. A client gallery is",
    "checked in the private bucket: media catalog hosts studio/clients/<name>.",
  ],
  run: (ctx) => hostsRun(ctx),
};

const cleanRun = async (ctx: Context, git: Git = siteGit, now = Date.now()): Promise<number> => {
  const { output, flags } = ctx;
  if (ctx.words.length)
    throw new UsageError(
      "clean takes no item: it looks at every one",
      "media catalog clean --help",
    );
  const use = inUse(git, now);
  if ("unknown" in use) {
    output.summary(`Nothing deleted: ${use.unknown}.`);
    output.result({ deleted: 0, reason: use.unknown });
    return EXIT.ok;
  }
  const storage = storageFromEnv();
  const old = (await publicFiles(storage)).filter((k) => !use.keys.has(k));
  for (const k of old) output.line(`  deleted  ${k}`);
  if (!old.length) {
    output.summary(`Nothing to clean on ${storage.name}.`);
    output.result({ deleted: 0 });
    return EXIT.ok;
  }
  if (
    !(await goAhead(
      ctx,
      `Delete ${count(old.length, "old copy", "old copies")} from ${storage.name}?`,
    ))
  ) {
    output.summary(
      flags["dry-run"] === true ? "Dry run: nothing was deleted." : "Nothing deleted.",
    );
    output.result({ deleted: 0 });
    return EXIT.ok;
  }
  await pool(old, 4, (k) => storage.delete(k));
  output.summary(`Deleted ${count(old.length, "old copy", "old copies")} from ${storage.name}.`);
  output.result({ deleted: old.length });
  return EXIT.ok;
};

export const cleanCommand: Command = {
  name: "clean",
  summary: "Delete old web copies 30 days after the newest release stopped using them",
  usage: "",
  flags: {},
  more: [
    "A copy stays while the records, origin's branches' records (main's and open pull",
    "requests'), the deployed release, the newest release or any release",
    "replaced less than 30 days ago use it. Client galleries are never cleaned: their files go",
    "when their photos do.",
  ],
  run: (ctx) => cleanRun(ctx),
};

/** The smallest picture copy a file has on the host, which a preview is made from. */
export const previewSource = (path: string, f: RecordFile): string | undefined => {
  const key = fileKey(path, f.n);
  if (f.kind === "video") return posterFile(key, f.version);
  const w = f.widths?.[0];
  return w === undefined
    ? undefined
    : imageFile(key, f.version, Math.min(...(f.widths as number[])));
};

/** What fill adds to one file, and the file with it. */
export const fillFile = async (
  path: string,
  kind: MediaRecord["kind"],
  f: RecordFile,
  storage: Storage,
  places: Pick<Gazetteer, "named">,
): Promise<{ file: RecordFile; added: string[] }> => {
  const added: string[] = [];
  let file = f;
  const source = f.preview === undefined ? previewSource(path, f) : undefined;
  const bytes = source === undefined ? undefined : await storage.bytes(source);
  if (bytes) {
    const dir = mkdtempSync(join(tmpdir(), "media-fill-"));
    try {
      const at = join(dir, "copy");
      writeFileSync(at, bytes);
      file = { ...file, preview: await makePreview(at) };
      added.push("preview");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const place = f.place;
  if (place?.town !== undefined && place.pin === undefined) {
    const town = await places.named(place.code ? `${place.town},${place.code}` : place.town);
    if (town?.at) {
      file = { ...file, place: { ...place, pin: [town.at.lat, town.at.lon] } };
      added.push("pin");
    }
  }
  const license = licenseFor(kind, f.kind);
  if (f.license === undefined && license !== undefined) {
    file = { ...file, license };
    added.push("license");
  }
  return { file, added };
};

const fillRun = async (ctx: Context): Promise<number> => {
  const { output } = ctx;
  const only =
    ctx.words[0] === undefined ? undefined : itemOf(ctx.words[0], "media catalog fill --help").path;
  const records = allRecords().filter((r) => only === undefined || r.path === only);
  if (only !== undefined && !records.length) throw new Error(`${only} has no record`);
  const storage = storageFromEnv();
  const changed = await withExifTool(async (tool) => {
    const places = new Gazetteer(tool);
    const out: { path: string; record: MediaRecord; notes: string[] }[] = [];
    for (const { path, record } of records) {
      const notes: string[] = [];
      const files: RecordFile[] = [];
      for (const f of record.files) {
        // oxlint-disable-next-line no-await-in-loop -- one file at a time, one exiftool
        const { file, added } = await fillFile(path, record.kind, f, storage, places);
        if (added.length) notes.push(`${fileNumber(f.n)} ${f.name}: ${added.join(", ")}`);
        files.push(file);
      }
      if (notes.length) out.push({ path, record: { ...record, files }, notes });
    }
    return out;
  });
  for (const c of changed) {
    output.line(c.path);
    for (const n of c.notes) output.line(`  added  ${n}`);
  }
  const result = changed.map((c) => ({ path: c.path, added: c.notes }));
  if (!changed.length) {
    output.summary("Every record has its details.");
    output.result({ items: result, written: false });
    return EXIT.ok;
  }
  if (!(await goAhead(ctx, `Write ${count(changed.length, "record")}?`))) {
    output.summary(
      ctx.flags["dry-run"] === true ? "Dry run: nothing was written." : "Nothing written.",
    );
    output.result({ items: result, written: false });
    return EXIT.ok;
  }
  for (const c of changed)
    writeRecord(c.path, withRun(c.record, ctx.line ?? "media catalog fill", c.notes));
  output.summary(
    `Filled ${count(changed.length, "record")}. Commit them, and the site shows them on its next deploy.`,
  );
  output.result({ items: result, written: true });
  return EXIT.ok;
};

export const fillCommand: Command = {
  name: "fill",
  summary: "Add missing small details: blurred previews, map pins, licenses",
  usage: "[item]",
  flags: {},
  more: [
    "A preview is made from the file's smallest copy on the host, a pin from its town, and a",
    "license from the item's kind. It never needs the originals.",
  ],
  run: fillRun,
};

/** For the tests: the commands with their git and clock. */
export const upkeepFor = (git: Git, now: number) => ({
  hosts: (ctx: Context) => hostsRun(ctx, git, now),
  clean: (ctx: Context) => cleanRun(ctx, git, now),
});

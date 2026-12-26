// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Upkeep of the hosts and records:
 *
 * - The host check compares the host with the records: each file a record names but the host
 *   lacks, which a sync puts back, and each stray file no record, recent deploy or recent release
 *   uses, deleted only when asked.
 * - The clean-up deletes old web copies once no deploy of markurtz.com in the last 30 days used
 *   them. Nothing written to the host in the last 30 days is taken away, used here or not: it may
 *   be another clone's work, not published yet.
 * - The fill adds the small details a record lacks and can get without the originals: blurred
 *   previews (from the host's copies), map pins (from the town) and licenses.
 *
 * markurtz.com shows the newest release's code with main's content, which goes live with no
 * release. Which commits' content it showed in the last 30 days comes from GitHub's deployment
 * history for production (gh), and what each used is read from that commit's records with git,
 * so nothing is deleted that the live site, or one a visitor loaded in that time, still shows.
 * The current records, origin's branches' and the recent releases' count as in use too.
 *
 * @module
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { entryFiles, keys, ZIPS, type Gallery } from "@markurtz/media-contract/gallery";
import { imageFile, posterFile } from "@markurtz/media-contract/files";
import {
  fileKey,
  fileNumber,
  ITEM_KINDS,
  ITEMS,
  CONTENT_DIR,
  folderOfRecord,
  pathOfFolder,
  type MediaRecord,
  type RecordFile,
} from "@markurtz/media-contract/records";
import { Gazetteer } from "../meta/places.ts";
import { clientFromEnv, ledgerKey, readJson, runsKey } from "../shared/client.ts";
import { byOf, confirmed, InputError, type Job, noDevHost, stepper } from "../shared/job.ts";
import { pool } from "../shared/pool.ts";
import { withExifTool, withScratch } from "../shared/run.ts";
import { siteDir } from "../shared/site.ts";
import { agedOf, storageFromEnv, type Storage } from "../storage.ts";
import { makePreview } from "../sync/make/image.ts";
import { copiesOf } from "../sync/match.ts";
import { licenseFor } from "../sync/record.ts";
import { galleryOf } from "./links.ts";
import { allRecords, itemOf, withRun, writeRecord } from "./records.ts";
import { run } from "../shared/program.ts";

/** How long an old copy stays after the last deploy that used it was replaced. */
const GRACE_DAYS = 30;
const DAY_MS = 86_400_000;

/** The folders public items keep their files in on the host. */
const PUBLIC_FOLDERS = ITEM_KINDS.filter((k) => k !== "gallery").map((k) => `${ITEMS[k].folder}/`);

/** Every host key a set of records uses. */
export const keysOf = (
  records: readonly { path: string; record: Pick<MediaRecord, "files"> }[],
): Set<string> =>
  new Set(records.flatMap(({ path, record }) => record.files.flatMap((f) => copiesOf(path, f))));

/** How long git or gh may take to hear from GitHub. */
const ONLINE_MS = 120_000;

/** Runs git in the site's repository; undefined when it fails (no repository, no such ref). */
export type Git = (args: readonly string[]) => string | undefined | Promise<string | undefined>;

/** git in the site's folder. */
export const siteGit: Git = async (args) => {
  try {
    return (await run("git", ["-C", siteDir(), ...args], { timeout: ONLINE_MS })).stdout;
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
export const releasesOf = async (git: Git): Promise<Release[] | undefined> =>
  (
    await git([
      "for-each-ref",
      "refs/tags/v*",
      "--sort=creatordate",
      "--format=%(refname:short) %(creatordate:unix)",
    ])
  )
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

/** Where releases older than page folders kept the media records, inside the content folder. */
const OLD_RECORDS = "media/";

/**
 * The records at a git ref, as host keys.
 *
 * @returns The keys, or undefined when the ref has no records (it predates them), so what it uses
 *   can't be told.
 */
export const keysAt = async (git: Git, ref: string): Promise<Set<string> | undefined> => {
  const prefix = ((await git(["rev-parse", "--show-prefix"])) ?? "").trim();
  const dir = `${prefix}${CONTENT_DIR}`;
  // --full-tree: git runs in the site's folder, and the records' path is from the repository's top.
  const listed = await git(["ls-tree", "-r", "--full-tree", "--name-only", ref, "--", dir]);
  if (listed === undefined) throw new Error(`git can't list the media records at ${ref}`);
  // A record is `<page folder>/media.yaml`; a release older than page folders kept each one at
  // `media/<page path>.yaml`, and its files stay on the host while that release may be live.
  const records = listed.split("\n").flatMap((f) => {
    const at = f.slice(dir.length + 1);
    const folder = folderOfRecord(at);
    if (folder !== undefined) return [{ f, path: pathOfFolder(folder) }];
    return at.startsWith(OLD_RECORDS) && at.endsWith(".yaml")
      ? [{ f, path: at.slice(OLD_RECORDS.length, -".yaml".length) }]
      : [];
  });
  if (!records.length) return undefined;
  const read: { path: string; record: Pick<MediaRecord, "files"> }[] = [];
  await pool(records, 8, async ({ f, path }) => {
    const body = await git(["show", `${ref}:${f}`]);
    // A record git lists but can't read would hide the files it names: never guess.
    if (body === undefined) throw new Error(`git can't read ${f} at ${ref}`);
    // Read loosely: an older release's records may lack fields the schema wants today.
    const record = parse(body) as Pick<MediaRecord, "files"> | null;
    read.push({ path, record: { files: record?.files ?? [] } });
  });
  return keysOf(read);
};

/**
 * A ref's name with its kind in front, `branch main` or `tag v1.0.0`, the same for origin's main
 * as either side names it. A branch and a tag of one name are two refs, never one.
 */
const kindRef = (ref: string): string =>
  ref.replace(/^refs\/(heads|remotes\/origin)\//, "branch ").replace(/^refs\/tags\//, "tag ");

/** Refs as `<object id> <ref>` lines, by kind and name. */
const refIds = (lines: string): Map<string, string> =>
  new Map(
    lines
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [id, ref] = line.split(/\s+/);
        return [kindRef(ref as string), id as string];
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
const staleRefs = async (git: Git): Promise<string[] | undefined> => {
  const there = await git(["ls-remote", "--refs", "origin", "refs/heads/*", "refs/tags/v*"]);
  const here = await git([
    "for-each-ref",
    "--format=%(objectname) %(refname)",
    "refs/remotes/origin/",
    "refs/tags/v*",
  ]);
  if (there === undefined || here === undefined) return undefined;
  const a = refIds(there);
  const b = refIds(here);
  b.delete("branch HEAD");
  const differ = [...new Set([...a.keys(), ...b.keys()])].filter((n) => a.get(n) !== b.get(n));
  return [...new Set(differ.map((n) => n.slice(n.indexOf(" ") + 1)))].toSorted();
};

/** What the host must keep: the keys in use, or why that can't be told. */
export type InUse = { readonly keys: Set<string> } | { readonly unknown: string };

/**
 * The keys the current records, origin's branches' records (main's, and an open pull request's,
 * whose preview loads its photos from the same host), the kept releases and the kept deploys use.
 *
 * It fails closed: with no repository, branches or release tags that aren't origin's (a stale or
 * shallow clone, tags not fetched or made here, origin out of reach), no origin/main with
 * records, or a deploy history gh can't read or whose commits this clone lacks, what is in use
 * can't be told, and nothing may be deleted.
 */
export const inUse = async (git: Git, now: number, gh: Gh = siteGh): Promise<InUse> => {
  if ((await git(["rev-parse", "--git-dir"])) === undefined)
    return { unknown: "the site's folder is not a git repository git can read" };
  // A stale main misses what the dev site shows; a missing, extra or moved tag changes which
  // releases are kept. So this clone's main and release tags must be origin's, exactly.
  const stale = await staleRefs(git);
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
  if ((await git(["show-ref", "--verify", "--quiet", "refs/remotes/origin/main"])) === undefined)
    return { unknown: "this clone has no origin/main; fetch main" };
  const main = await keysAt(git, "refs/remotes/origin/main");
  if (!main) return { unknown: "origin/main has no media records here; fetch main" };
  for (const k of main) used.add(k);
  const branches = originBranches(
    (await git(["for-each-ref", "--format=%(objectname) %(refname)", "refs/remotes/origin/"])) ??
      "",
  ).filter((ref) => ref !== "refs/remotes/origin/main");
  if ((await git(["show-ref", "--verify", "--quiet", "refs/heads/main"])) !== undefined)
    branches.push("refs/heads/main");
  // A branch git can't read stops the run (keysAt throws); one with no records uses nothing.
  /* oxlint-disable no-await-in-loop -- one ref at a time: each already reads its records together */
  for (const ref of branches) for (const k of (await keysAt(git, ref)) ?? []) used.add(k);
  const releases = await releasesOf(git);
  if (!releases?.length)
    return { unknown: "git lists no release tags here; fetch them with git fetch --tags" };
  for (const r of keptReleases(releases, now)) {
    const at = await keysAt(git, r.tag);
    if (!at)
      return {
        unknown: `release ${r.tag} predates the media records, so what it uses can't be told; this works once a release with records is out`,
      };
    for (const k of at) used.add(k);
  }
  const deploys = await keptDeploys(gh, now);
  if (!deploys)
    return {
      unknown:
        "gh can't read markurtz.com's deploys from GitHub; sign in with gh auth login and try again online",
    };
  for (const d of deploys) {
    let at: Set<string> | undefined;
    try {
      at = await keysAt(git, d.sha);
    } catch {
      return {
        unknown: `this clone lacks ${d.sha.slice(0, 7)}, a recent deploy of markurtz.com; run git fetch origin`,
      };
    }
    // A deploy from before the records showed no recorded files.
    for (const k of at ?? []) used.add(k);
  }
  /* oxlint-enable no-await-in-loop */
  return { keys: used };
};

/** Runs `gh api` on a path in the site's repository, now or later; undefined when it fails. */
export type Gh = (path: string) => unknown;

/** `gh api` in the site's folder, whose GitHub repository fills in `{owner}/{repo}`. */
export const siteGh: Gh = async (path) => {
  try {
    const { stdout } = await run("gh", ["api", path], { cwd: siteDir(), timeout: ONLINE_MS });
    return JSON.parse(stdout) as unknown;
  } catch {
    return undefined;
  }
};

/** Production's GitHub environment, whose deploys put markurtz.com live. */
export const PRODUCTION = "cloudflare-production";

/** A deploy of markurtz.com: a commit whose content it may have shown, and when it was made, in ms. */
export interface Deploy {
  readonly sha: string;
  readonly at: number;
}

/**
 * The note a deploy that put content live leaves on its GitHub deployment, as a status's
 * description, naming the content's whole commit id (.github/scripts/deploy-live.mjs writes it,
 * liveNote). Publish reads the same note, by this one pattern.
 */
export const LIVE_NOTE = /^Live content ([0-9a-f]{40})$/;

/** The content commit a deployment's statuses note as live, or undefined. */
const notedContent = (statuses: unknown[]): string | undefined =>
  statuses
    .map((s) => LIVE_NOTE.exec((s as { description?: unknown }).description as string)?.[1])
    .find(Boolean);

/**
 * The deploys whose content markurtz.com may have shown in the last 30 days: every production
 * deploy made in that time, with the content it noted as live, and the newest one before that
 * noted content as live, whose content was live when the 30 days began, however long ago (a
 * deploy whose content waited notes none). Undefined when GitHub's history can't be read.
 */
export const keptDeploys = async (gh: Gh, now: number): Promise<Deploy[] | undefined> => {
  const kept: Deploy[] = [];
  const api = "repos/{owner}/{repo}/deployments";
  /* oxlint-disable no-await-in-loop -- page by page, stopping at the oldest it needs */
  for (let page = 1; ; page++) {
    const list = await gh(`${api}?environment=${PRODUCTION}&per_page=100&page=${page}`);
    if (!Array.isArray(list)) return undefined;
    for (const d of list as { id: number; sha: string; created_at: string }[]) {
      const at = Date.parse(d.created_at);
      const statuses = await gh(`${api}/${d.id}/statuses?per_page=100`);
      if (!Array.isArray(statuses)) return undefined;
      const noted = notedContent(statuses);
      if (now - at < GRACE_DAYS * DAY_MS) {
        kept.push({ sha: d.sha, at });
        if (noted) kept.push({ sha: noted, at });
      } else if (noted) {
        kept.push({ sha: noted, at });
        return kept;
      }
    }
    if (list.length < 100) return kept;
  }
  /* oxlint-enable no-await-in-loop */
};

/** Every public file on the host, in the item folders only, with when it was last written. */
const publicFiles = async (
  storage: Storage,
  path?: string,
): Promise<{ readonly key: string; readonly at: number }[]> =>
  path === undefined
    ? (await Promise.all(PUBLIC_FOLDERS.map((f) => agedOf(storage, f)))).flat()
    : agedOf(storage, `${path}/`);

/**
 * Whether a file on the host is old enough to take away when nothing here uses it: written over
 * {@link GRACE_DAYS} ago. "In use" is this clone's records and origin's, so a newer file may be
 * another clone's work not yet published; a file whose age the host can't tell is never old.
 */
const oldEnough = (at: number, now: number): boolean => now - at >= GRACE_DAYS * DAY_MS;

/** A gallery's files that its gallery.json doesn't name. */
const galleryStrays = (gallery: Gallery, files: readonly string[]): string[] => {
  const known = new Set([
    keys.gallery(gallery.id),
    ...ZIPS.map((z) => keys.zip(gallery.id, z)),
    ledgerKey(gallery.id),
    runsKey(gallery.id),
    ...gallery.photos.flatMap((p) => entryFiles(gallery.id, p)),
  ]);
  return files.filter((f) => !known.has(f));
};

/** What a host check found, and what it deleted. */
export interface HostCheck {
  /** The host it checked. */
  readonly host: string;
  /** How many items (or a gallery's photos) it checked. */
  readonly checked: number;
  /** Files a record names that the host lacks: by item and number, or a gallery's file name. */
  readonly missing: readonly {
    readonly path: string;
    readonly n?: number;
    readonly name: string;
    readonly keys: readonly string[];
  }[];
  /** Files on the host no record or recent release uses. */
  readonly strays: readonly string[];
  /** Why strays must stay, when what is in use can't be told. */
  readonly unknown?: string;
  readonly deleted: number;
}

/** Checks one client gallery's files in the private bucket. */
const galleryHosts = async (word: string, strays: boolean, job: Job): Promise<HostCheck> => {
  const { path, id } = galleryOf(word);
  const client = clientFromEnv(job.dev === true);
  const gallery = await readJson<Gallery>(client.storage, keys.gallery(id));
  if (!gallery) throw new InputError(`${path} has no gallery in ${client.name}`);
  const files = await client.storage.list(`galleries/${id}/`);
  const have = new Set(files);
  const missing = gallery.photos
    .map((p) => ({ path, name: p.file, keys: entryFiles(id, p).filter((k) => !have.has(k)) }))
    .filter((m) => m.keys.length);
  const found = galleryStrays(gallery, files);
  const deletes = strays && found.length && job.dryRun !== true;
  if (deletes) confirmed(job, found, true);
  if (deletes) await pool(found, 4, (k) => client.storage.delete(k));
  return {
    host: client.name,
    checked: gallery.photos.length,
    missing,
    strays: found,
    deleted: deletes ? found.length : 0,
  };
};

/**
 * Checks a host against the records: each file a record names but the host lacks, and each stray
 * file no record, origin's branches' records or a release the deploy may show uses. A client
 * gallery is checked in the private bucket.
 *
 * @param path One item; every public item otherwise.
 * @param opts `deleteStray` deletes the strays (not on a dry run), which can't be told apart from
 *   files in use without git, so it fails then.
 */
export const checkHosts = async (
  path: string | undefined,
  opts: { readonly deleteStray?: boolean } = {},
  job: Job = {},
  git: Git = siteGit,
  now = Date.now(),
  gh: Gh = siteGh,
): Promise<HostCheck> => {
  const deleteStray = opts.deleteStray === true;
  const item = path === undefined ? undefined : itemOf(path);
  if (item?.kind === "gallery") return galleryHosts(path as string, deleteStray, job);
  noDevHost(job, "checking the public host");
  const storage = storageFromEnv();
  const records = allRecords().filter((r) => item === undefined || r.path === item.path);
  if (item !== undefined && !records.length) throw new InputError(`${item.path} has no record`);
  const listed = await publicFiles(storage, item?.path);
  const hosted = new Set(listed.map((o) => o.key));
  const young = new Set(listed.filter((o) => !oldEnough(o.at, now)).map((o) => o.key));
  const missing: HostCheck["missing"][number][] = [];
  for (const { path: p, record } of records)
    for (const f of record.files) {
      const gone = copiesOf(p, f).filter((k) => !hosted.has(k));
      if (gone.length) missing.push({ path: p, n: f.n, name: f.name, keys: gone });
    }
  const use = await inUse(git, now, gh);
  const current = keysOf(records);
  // A file written lately is no stray yet: another clone's unpublished work may name it.
  const strays = [...hosted].filter(
    (k) => !current.has(k) && !young.has(k) && !("keys" in use && use.keys.has(k)),
  );
  let deleted = 0;
  // A look lists them, and says why none can be deleted when what is in use is unknown.
  if (strays.length && deleteStray && job.dryRun !== true) {
    if ("unknown" in use) throw new InputError(`can't delete leftover files: ${use.unknown}`);
    confirmed(job, strays, true);
    await pool(strays, 4, (k) => storage.delete(k));
    deleted = strays.length;
  }
  return {
    host: storage.name,
    checked: records.length,
    missing,
    strays,
    ...("unknown" in use ? { unknown: use.unknown } : {}),
    deleted,
  };
};

/** What a clean-up deleted, or with `dryRun` would delete. */
export interface Cleaned {
  readonly host: string;
  readonly old: readonly string[];
  /** Why nothing may be deleted, when what is in use can't be told. */
  readonly unknown?: string;
  readonly deleted: number;
}

/**
 * Deletes old web copies once no deploy of markurtz.com in the last 30 days used them. A copy
 * stays while the records, origin's branches' records (main's and open pull requests'), any
 * production deploy made in the last 30 days or the one live when they began, the deployed
 * release, the newest release or any release replaced less than 30 days ago use it. A version's
 * copies (its WebP widths and HDR JPEGs) are named by one record entry, so they stay
 * or go together. Client galleries are never cleaned: their files go when their photos do.
 */
export const cleanHosts = async (
  job: Job = {},
  git: Git = siteGit,
  now = Date.now(),
  gh: Gh = siteGh,
): Promise<Cleaned> => {
  noDevHost(job, "cleaning up the public host");
  const storage = storageFromEnv();
  const use = await inUse(git, now, gh);
  if ("unknown" in use) return { host: storage.name, old: [], unknown: use.unknown, deleted: 0 };
  // Written lately, a file stays: another clone's unpublished work may name it.
  const old = (await publicFiles(storage))
    .filter((o) => oldEnough(o.at, now) && !use.keys.has(o.key))
    .map((o) => o.key);
  if (!old.length || job.dryRun === true) return { host: storage.name, old, deleted: 0 };
  confirmed(job, old, true);
  await pool(old, 4, (k) => storage.delete(k));
  return { host: storage.name, old, deleted: old.length };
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
  places: Pick<Gazetteer, "pinOf">,
  dry = false,
): Promise<{ file: RecordFile; added: string[] }> => {
  const added: string[] = [];
  let file = f;
  const source = f.preview === undefined ? previewSource(path, f) : undefined;
  // A look only asks whether the copy is there: it is fetched and drawn once, when it is written.
  if (dry && source !== undefined && (await storage.has(source))) added.push("preview");
  const bytes = source === undefined || dry ? undefined : await storage.bytes(source);
  if (bytes) {
    const preview = await withScratch("manage-fill", async (dir) => {
      const at = join(dir, "copy");
      writeFileSync(at, bytes);
      return makePreview(at);
    });
    file = { ...file, preview };
    added.push("preview");
  }
  const place = f.place;
  // The pin a sync would give it: its named place's, else its town's.
  if (place && (place.town ?? place.name) !== undefined && place.pin === undefined) {
    const at = await places.pinOf({
      location: place.name,
      town: place.town,
      country: place.country,
      countryCode: place.code,
    });
    if (at) {
      file = { ...file, place: { ...place, pin: [at.lat, at.lon] } };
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

/** What a fill added, or with `dryRun` would add, by item: one note per file. */
export interface Filled {
  readonly items: readonly { readonly path: string; readonly added: readonly string[] }[];
  readonly written: boolean;
}

/**
 * Adds the small details records lack and can get without the originals: blurred previews (from
 * the host's smallest copy), map pins (from the town) and licenses (from the item's kind).
 *
 * @param path One item; every item otherwise.
 * @param known The app's own places, with its saved and online names; a bare reader otherwise.
 */
export const fillRecords = async (
  path?: string,
  job: Job = {},
  known?: Pick<Gazetteer, "pinOf">,
): Promise<Filled> => {
  const only = path === undefined ? undefined : itemOf(path).path;
  const records = allRecords().filter((r) => only === undefined || r.path === only);
  if (only !== undefined && !records.length) throw new InputError(`${only} has no record`);
  noDevHost(job, "filling in the records");
  const storage = storageFromEnv();
  const step = stepper(job, records.length);
  const fill = async (places: Pick<Gazetteer, "pinOf">) => {
    const out: { path: string; record: MediaRecord; notes: string[] }[] = [];
    for (const { path: p, record } of records) {
      const notes: string[] = [];
      const files: RecordFile[] = [];
      for (const f of record.files) {
        // oxlint-disable-next-line no-await-in-loop -- one file at a time, one exiftool
        const { file, added } = await fillFile(
          p,
          record.kind,
          f,
          storage,
          places,
          job.dryRun === true,
        );
        if (added.length) notes.push(`${fileNumber(f.n)} ${f.name}: ${added.join(", ")}`);
        files.push(file);
      }
      if (notes.length) out.push({ path: p, record: { ...record, files }, notes });
      step(p);
    }
    return out;
  };
  const changed = known
    ? await fill(known)
    : await withExifTool((tool) => fill(new Gazetteer(tool)));
  const items = changed.map((c) => ({ path: c.path, added: c.notes }));
  confirmed(
    job,
    items.flatMap((i) => i.added.map((n) => `${i.path} ${n}`)),
  );
  if (!changed.length || job.dryRun === true) return { items, written: false };
  for (const c of changed) writeRecord(c.path, withRun(c.record, byOf(job, "fill"), c.notes));
  return { items, written: true };
};

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The gallery tool, run by `media:gallery` with one of its flags. Client galleries live only in
 * the private bucket: nothing about a client enters the repo. Runs only on Mark's machine; it
 * refuses to run when `CI` is set.
 *
 * - `--make <folder>`: makes or updates a gallery from a folder of photos and its
 *   `gallery.yaml`. New files become a dated delivery; files already in the gallery keep theirs.
 *   Each photo gets a grid size, a viewer size and a small preview crop; the originals are
 *   uploaded as they are, and the whole gallery is zipped for "Download all".
 * - `--mint <gallery>`: prints a new client link (`--download`, `--expires <days>`).
 * - `--links <gallery>`: every client link minted for it, and the shares each has made.
 * - `--revoke <link id>`: puts a link on the revoked list, for good.
 * - `--remove <gallery>`: deletes its files and revokes its links, after asking.
 *
 * `--dev` works on the dev bucket, KV namespace and secret instead, which only ever hold sample
 * galleries. The revoked list and the share records are in KV, reached through wrangler, so these
 * commands need `wrangler login` once; they ignore the read-only CLOUDFLARE_API_TOKEN in .env.
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { parse } from "yaml";
import { z } from "zod";
import {
  keys,
  PHOTO_ID,
  type Delivery,
  type Gallery,
  type Photo,
} from "@markurtz/media-contract/gallery";
import {
  GALLERY_ID,
  importSecret,
  LINK_ID,
  newLinkId,
  signToken,
  type Claims,
} from "@markurtz/media-contract/token";
import { r2Storage, type Storage } from "./storage.ts";

/** The file a gallery's folder describes itself in. */
export const GALLERY_YAML = "gallery.yaml";
/** Photo files the tool takes. */
const PHOTO_EXT = new Set([".jpg", ".jpeg", ".tif", ".tiff", ".png"]);
/** Photo files it can't size: sharp reads no HEIC, so they need exporting first. */
const UNREADABLE = /\.hei[cf]$/i;
/** Content types for the originals. */
const ORIGINAL_TYPES: Readonly<Record<string, string>> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".png": "image/png",
};
/** The grid size's longest edge, in pixels. */
const THUMB_EDGE = 640;
/** The viewer size's longest edge, in pixels. */
const WEB_EDGE = 2048;
/** The preview crop chat apps show: small and fixed, at the 1.91:1 shape they expect. */
const CROP = { width: 600, height: 315 } as const;
const THUMB_QUALITY = 76;
const WEB_QUALITY = 82;
const CROP_QUALITY = 78;
/** Photos prepared at once. */
const POOL = 4;
/** The largest zip one upload can carry (R2's single-upload limit is 5 GiB), with a margin. */
export const ZIP_LIMIT_BYTES = 4.9 * 1024 ** 3;
const SECONDS_PER_DAY = 86_400;
/** Where each environment's links open. */
export const ORIGINS = {
  production: "https://markurtz.com",
  dev: "https://dev.markurtz.com",
} as const;

/** Where a gallery's minted client links are recorded, beside its photos. */
const ledgerKey = (g: string): string => `galleries/${g}/links.json`;

/** A photo's own files in the bucket, as against gallery.json, the zip and the ledger. */
const PHOTO_FILE = /^galleries\/[^/]+\/(?:original|thumb|web|crop)\//;

/** Tags a part, a range or one photo can set. Never required. */
const tags = z.object({
  who: z.array(z.string().min(1)).optional(),
  where: z.string().min(1).optional(),
  kind: z.string().min(1).optional(),
});

/** gallery.yaml: the title, date and headings with the first photo of each, and any tags. */
export const gallerySchema = z.object({
  id: z.string().regex(GALLERY_ID, "id: lowercase letters, digits and dashes").optional(),
  title: z.string().min(1),
  place: z.string().min(1).optional(),
  date: z.iso.date(),
  /** The photo on the gallery's card; the first photo when left out. */
  cover: z.string().optional(),
  /** Parts of the day, in order, each starting at its `from` photo. */
  parts: z.array(tags.extend({ title: z.string().min(1), from: z.string().min(1) })).min(1),
  /** Tags for one photo (`DSC_0101.jpg`) or a range (`DSC_0100.jpg..DSC_0150.jpg`), overriding the part's. */
  photos: z.record(z.string(), tags).optional(),
});
export type GalleryYaml = z.infer<typeof gallerySchema>;

/** One photo as read from its file. */
export interface Shot {
  readonly file: string;
  readonly path: string;
  /** Local wall time, YYYY-MM-DDTHH:MM:SS. */
  readonly taken: string;
  readonly w: number;
  readonly h: number;
}

/** A client link recorded in the ledger. */
export interface LedgerEntry {
  readonly id: string;
  readonly token: string;
  readonly download: boolean;
  readonly made: string;
  readonly expires?: number;
}

/** A gallery id from a folder name: lowercase, dashes. */
export const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

/** A photo id from its file name, unique among those taken. */
export const photoId = (file: string, taken: ReadonlySet<string>): string => {
  const base = slug(basename(file, extname(file))) || "photo";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  if (!PHOTO_ID.test(id)) throw new Error(`Can't make a photo id from ${file}`);
  return id;
};

/** exiftool's "YYYY:MM:DD HH:MM:SS" as "YYYY-MM-DDTHH:MM:SS"; undefined when it isn't one. */
export const wallTime = (exif: unknown): string | undefined => {
  if (typeof exif !== "string") return undefined;
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(exif);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : undefined;
};

/** Whether a gallery.yaml key names this file: the file itself, or a range `A..B` holding it. */
export const keyMatches = (key: string, file: string): boolean => {
  const [from, to] = key.split("..");
  if (to === undefined) return key === file;
  return (
    from !== undefined &&
    file.localeCompare(from, "en", { numeric: true }) >= 0 &&
    file.localeCompare(to, "en", { numeric: true }) <= 0
  );
};

/**
 * The gallery: the shots in capture order, split into parts at each part's first photo, tagged by
 * part, then range, then single photo, and each in its delivery. A file already in `previous`
 * keeps its id and delivery; new files join a new delivery dated `today`.
 */
export const buildGallery = (
  id: string,
  yaml: GalleryYaml,
  shots: readonly Shot[],
  previous: Gallery | undefined,
  today: string,
): Gallery => {
  if (shots.length === 0) throw new Error("The folder has no photos");
  const ordered = shots.toSorted(
    (a, b) =>
      a.taken.localeCompare(b.taken) || a.file.localeCompare(b.file, "en", { numeric: true }),
  );
  // A part whose first photo isn't here yet waits for a later delivery; the first part must be.
  const starts = new Map<string, number>();
  yaml.parts.forEach((part, i) => {
    if (ordered.some((s) => s.file === part.from)) starts.set(part.from, i);
  });
  if (!starts.has(yaml.parts[0]?.from ?? ""))
    throw new Error(
      `${GALLERY_YAML}: the first part starts at ${yaml.parts[0]?.from}, which isn't in the folder`,
    );
  const partIds = new Set<string>();
  const parts = yaml.parts.map((p) => {
    const partId = photoId(p.title, partIds);
    partIds.add(partId);
    return { id: partId, title: p.title };
  });
  // Ordered by capture time, so each present part's first photo must come after the last one's.
  const firsts = [...starts.keys()].map((file) => ordered.findIndex((s) => s.file === file));
  if (firsts.some((at, i) => i > 0 && at <= (firsts[i - 1] ?? -1)))
    throw new Error(`${GALLERY_YAML}: the parts' first photos must be in capture order`);

  const known = new Map((previous?.photos ?? []).map((p) => [p.file, p]));
  const deliveries: Delivery[] = [...(previous?.deliveries ?? [])];
  const isNew = ordered.some((s) => !known.has(s.file));
  const newDelivery = String(Math.max(0, ...deliveries.map((d) => Number(d.id) || 0)) + 1);
  if (isNew) deliveries.push({ id: newDelivery, date: today });

  const ids = new Set<string>([...known.values()].map((p) => p.id));
  let partIndex = -1;
  const photos: Photo[] = ordered.map((shot) => {
    const start = starts.get(shot.file);
    if (start !== undefined) partIndex = start;
    // Photos before the first part's first photo belong to the first part.
    const index = Math.max(partIndex, 0);
    const partYaml = yaml.parts[index];
    const old = known.get(shot.file);
    let pid = old?.id;
    if (pid === undefined) {
      pid = photoId(shot.file, ids);
      ids.add(pid);
    }
    const t = { who: partYaml?.who, where: partYaml?.where, kind: partYaml?.kind };
    // Ranges first, then single photos, so the more specific key wins.
    const entries = Object.entries(yaml.photos ?? {}).toSorted(
      ([a], [b]) => Number(b.includes("..")) - Number(a.includes("..")),
    );
    for (const [key, value] of entries) {
      if (!keyMatches(key, shot.file)) continue;
      if (value.who !== undefined) t.who = value.who;
      if (value.where !== undefined) t.where = value.where;
      if (value.kind !== undefined) t.kind = value.kind;
    }
    return {
      id: pid,
      taken: shot.taken,
      w: shot.w,
      h: shot.h,
      part: parts[index]?.id ?? "",
      delivery: old?.delivery ?? newDelivery,
      file: shot.file,
      ...(t.who?.length ? { who: t.who } : {}),
      ...(t.where ? { where: t.where } : {}),
      ...(t.kind ? { kind: t.kind } : {}),
    };
  });
  const coverFile = yaml.cover ?? ordered[0]?.file;
  const cover = photos.find((p) => p.file === coverFile);
  if (!cover) throw new Error(`${GALLERY_YAML}: the cover ${yaml.cover} isn't in the folder`);
  return {
    id,
    title: yaml.title,
    ...(yaml.place ? { place: yaml.place } : {}),
    date: yaml.date,
    cover: cover.id,
    parts: parts.filter((p) => photos.some((ph) => ph.part === p.id)),
    deliveries: deliveries.filter((d) => photos.some((p) => p.delivery === d.id)),
    photos,
  };
};

/** Reads capture time and size from every photo with one exiftool run. */
const readShots = (folder: string): Shot[] => {
  const all = readdirSync(folder);
  const heic = all.filter((f) => UNREADABLE.test(f) && !f.startsWith("."));
  if (heic.length > 0)
    throw new Error(`Export these as JPEG first, HEIC can't be sized here: ${heic.join(", ")}`);
  const files = all
    .filter((f) => PHOTO_EXT.has(extname(f).toLowerCase()) && !f.startsWith("."))
    .toSorted();
  if (files.length === 0) return [];
  const out = execFileSync(
    "exiftool",
    [
      "-json",
      "-n",
      "-DateTimeOriginal",
      "-CreateDate",
      "-ImageWidth",
      "-ImageHeight",
      "-Orientation",
      ...files.map((f) => join(folder, f)),
    ],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  const rows = JSON.parse(out) as Record<string, unknown>[];
  return rows.map((row) => {
    const path = String(row["SourceFile"]);
    const taken = wallTime(row["DateTimeOriginal"]) ?? wallTime(row["CreateDate"]);
    if (!taken) throw new Error(`${basename(path)} has no capture time`);
    const sideways = row["Orientation"] === 6 || row["Orientation"] === 8;
    const w = Number(row["ImageWidth"]);
    const h = Number(row["ImageHeight"]);
    return { file: basename(path), path, taken, w: sideways ? h : w, h: sideways ? w : h };
  });
};

/** Runs jobs a few at a time. */
const pool = async <T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> => {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const item = items[next++] as T;
      // oxlint-disable-next-line no-await-in-loop -- each worker takes the next photo when free
      await work(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(POOL, items.length) }, worker));
};

/** The environment a command works on, from the .env and --dev. */
export interface Target {
  readonly dev: boolean;
  readonly storage: Storage;
  readonly secret: string;
  readonly origin: string;
  /** Runs a `wrangler kv key` command on the client Worker's namespace, giving its output. */
  readonly kv: (args: readonly string[]) => string;
}

/**
 * The environment wrangler's KV commands run with: this one without CLOUDFLARE_API_TOKEN, which
 * mise loads from .env for the infra tasks. That token is read-only, and wrangler would use it
 * over your `wrangler login`, so writes such as a revoke failed with an authentication error.
 */
export const wranglerEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([name]) => name !== "CLOUDFLARE_API_TOKEN"));

/** Runs wrangler's KV commands against the client Worker's namespace, production's or dev's. */
/* v8 ignore next -- the real wrangler; tests give the target their own */
const wranglerKv =
  (dev: boolean) =>
  (args: readonly string[]): string =>
    execFileSync(
      "pnpm",
      [
        "--dir",
        "apps/api",
        "exec",
        "wrangler",
        "kv",
        "key",
        ...args,
        "--binding",
        "LINKS",
        "--remote",
        ...(dev ? ["--env", "dev"] : ["--env", ""]),
      ],
      {
        encoding: "utf8",
        env: wranglerEnv(process.env),
      },
    );

/** Every client link of a gallery, and the shares each made, as lines to print. */
export const listLinks = async (
  t: Target,
  gallery: string,
  kvList = (prefix: string): string => t.kv(["list", "--prefix", prefix]),
  isRevoked = (id: string): boolean => kvGet(t, `revoked:${id}`),
): Promise<string[]> => {
  const ledger = (await readJson<LedgerEntry[]>(t, ledgerKey(gallery))) ?? [];
  const lines: string[] = [];
  for (const link of ledger) {
    const state = isRevoked(link.id)
      ? "revoked"
      : link.expires !== undefined && link.expires * 1000 < Date.now()
        ? "expired"
        : "live";
    lines.push(
      `${link.id}  client  ${link.download ? "download" : "view"}  ${link.made.slice(0, 10)}  ${state}`,
    );
    if (state !== "live") continue;
    lines.push(`  ${t.origin}/studio/clients/#${link.token}`);
    const shares = JSON.parse(kvList(`share:${link.id}:`)) as {
      name: string;
      metadata?: { n: number | null; d: boolean; m: string; x?: string };
    }[];
    for (const share of shares) {
      const meta = share.metadata;
      // Deleted by the client within the hour.
      if (meta?.x !== undefined) continue;
      const sid = share.name.split(":")[2] ?? "";
      lines.push(
        `  ${sid}  share  ${meta?.d ? "download" : "view"}  ${meta?.n === null || meta === undefined ? "whole gallery" : `${meta.n} photos`}  ${meta?.m.slice(0, 10) ?? ""}`,
      );
    }
  }
  return lines;
};

/** The bucket, secret and address for production or dev, from the environment. Refuses in CI. */
export const targetFromEnv = (
  dev: boolean,
  env: NodeJS.ProcessEnv = process.env,
  storage?: Storage,
  kv: (args: readonly string[]) => string = wranglerKv(dev),
): Target => {
  if (env["CI"]) throw new Error("The gallery tool runs on your own machine, never in CI");
  const need = (name: string): string => {
    const value = env[name];
    if (!value)
      throw new Error(
        `The gallery tool needs ${name} in your .env; see "Client galleries" in DEVELOPING.md`,
      );
    return value;
  };
  const suffix = dev ? "_DEV" : "";
  return {
    dev,
    secret: need(`CLIENT_SIGNING_SECRET${suffix}`),
    origin: dev ? ORIGINS.dev : ORIGINS.production,
    kv,
    storage:
      storage ??
      r2Storage({
        accountId: need("R2_ACCOUNT_ID"),
        bucket: need(`R2_CLIENT_BUCKET${suffix}`),
        accessKeyId: need("R2_ACCESS_KEY_ID"),
        secretAccessKey: need("R2_SECRET_ACCESS_KEY"),
        // Private: nothing in it has a public address; the Worker serves it.
        publicUrl: "https://invalid.example/",
      }),
  };
};

/** Reads a JSON file from the bucket through the Worker's own layout; undefined when missing. */
const readJson = async <T>(t: Target, key: string): Promise<T | undefined> => {
  if (!(await t.storage.has(key))) return undefined;
  const text = await t.storage.read(key);
  return text === undefined ? undefined : (JSON.parse(text) as T);
};

/** Makes or updates a gallery from a folder. A photo no longer in the folder leaves the gallery. */
export const makeGallery = async (
  t: Target,
  folder: string,
  today = new Date().toISOString().slice(0, 10),
): Promise<Gallery> => {
  const yaml = gallerySchema.parse(parse(readFileSync(join(folder, GALLERY_YAML), "utf8")));
  const id = yaml.id ?? slug(basename(folder));
  if (!GALLERY_ID.test(id))
    throw new Error(`Can't make a gallery id from ${basename(folder)}: set id in ${GALLERY_YAML}`);
  const previous = await readJson<Gallery>(t, keys.gallery(id));
  const shots = readShots(folder);
  const gallery = buildGallery(id, yaml, shots, previous, today);
  const byFile = new Map(shots.map((s) => [s.file, s]));
  const done = new Set((previous?.photos ?? []).map((p) => p.id));
  const fresh = gallery.photos.filter((p) => !done.has(p.id));
  console.log(`${gallery.title}: ${gallery.photos.length} photos, ${fresh.length} new`);
  let count = 0;
  await pool(fresh, async (p) => {
    const shot = byFile.get(p.file) as Shot;
    const image = sharp(shot.path).rotate();
    const [thumb, web, crop] = await Promise.all([
      image
        .clone()
        .resize(THUMB_EDGE, THUMB_EDGE, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: THUMB_QUALITY })
        .toBuffer(),
      image
        .clone()
        .resize(WEB_EDGE, WEB_EDGE, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: WEB_QUALITY })
        .toBuffer(),
      image
        .clone()
        .resize(CROP.width, CROP.height, { fit: "cover", position: "attention" })
        .jpeg({ quality: CROP_QUALITY, mozjpeg: true })
        .toBuffer(),
    ]);
    await t.storage.put(keys.size(id, "thumb", p.id), thumb, "image/webp");
    await t.storage.put(keys.size(id, "web", p.id), web, "image/webp");
    await t.storage.put(keys.size(id, "crop", p.id), crop, "image/jpeg");
    await t.storage.put(
      keys.original(id, p.id),
      { path: shot.path },
      ORIGINAL_TYPES[extname(p.file).toLowerCase()] ?? "application/octet-stream",
    );
    count++;
    if (count % 25 === 0 || count === fresh.length)
      console.log(`  ${count} of ${fresh.length} uploaded`);
  });
  // A zip of other photos goes first: until the new one is up, "Download all" goes photo by photo.
  const dropped = [...done].some((pid) => !gallery.photos.some((p) => p.id === pid));
  if (fresh.length > 0 || dropped) await t.storage.delete(keys.zip(id));
  // After the photos, so the Worker never lists one whose files aren't there yet.
  await t.storage.put(
    keys.gallery(id),
    new TextEncoder().encode(JSON.stringify(gallery)),
    "application/json",
  );
  await deleteDropped(t, gallery);
  // Last, so a zip that won't upload doesn't keep the gallery closed. The next run tries it again.
  if (!(await t.storage.has(keys.zip(id)))) await uploadZip(t, id, gallery, byFile);
  console.log(
    `Done: ${gallery.photos.length} photos in ${gallery.parts.length} parts, ${gallery.deliveries.length} deliveries.`,
  );
  return gallery;
};

/** Deletes the files of photos the gallery no longer has. */
const deleteDropped = async (t: Target, gallery: Gallery): Promise<void> => {
  const keep = new Set(
    gallery.photos.flatMap((p) => [
      keys.original(gallery.id, p.id),
      ...(["thumb", "web", "crop"] as const).map((size) => keys.size(gallery.id, size, p.id)),
    ]),
  );
  const files = await t.storage.list(`galleries/${gallery.id}/`);
  const gone = files.filter((f) => PHOTO_FILE.test(f) && !keep.has(f));
  await pool(gone, (key) => t.storage.delete(key));
  if (gone.length > 0) console.log(`  ${gone.length} files of removed photos deleted`);
};

/** Zips the originals, uncompressed (photos don't compress), and uploads it as "Download all". */
const uploadZip = async (
  t: Target,
  id: string,
  gallery: Gallery,
  byFile: ReadonlyMap<string, Shot>,
): Promise<void> => {
  const dir = mkdtempSync(join(tmpdir(), "gallery-zip-"));
  try {
    const zip = join(dir, `${id}.zip`);
    const files = gallery.photos
      .map((p) => byFile.get(p.file)?.path)
      .filter((p): p is string => p !== undefined);
    execFileSync("zip", ["-0", "-j", "-q", zip, ...files]);
    /* v8 ignore if -- a zip this big can't be made in a test */
    if (statSync(zip).size > ZIP_LIMIT_BYTES) {
      console.warn(
        `The zip is over ${Math.floor(ZIP_LIMIT_BYTES / 1024 ** 3)} GB, too big for one upload; "Download all" will download photo by photo.`,
      );
      await t.storage.delete(keys.zip(id));
      return;
    }
    console.log("  uploading the zip");
    await t.storage.put(keys.zip(id), { path: zip }, "application/zip");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** Mints a client link and records it in the gallery's ledger. Gives its address. */
export const mint = async (
  t: Target,
  gallery: string,
  opts: { download: boolean; days?: number },
  now = Date.now(),
): Promise<string> => {
  if (!GALLERY_ID.test(gallery) || !(await t.storage.has(keys.gallery(gallery))))
    throw new Error(`No gallery ${gallery}`);
  const claims: Claims = {
    id: newLinkId(),
    gallery,
    kind: "client",
    download: opts.download,
    ...(opts.days === undefined
      ? {}
      : { expires: Math.floor(now / 1000) + opts.days * SECONDS_PER_DAY }),
  };
  const token = await signToken(claims, await importSecret(t.secret));
  const ledger = (await readJson<LedgerEntry[]>(t, ledgerKey(gallery))) ?? [];
  const entry: LedgerEntry = {
    id: claims.id,
    token,
    download: claims.download,
    made: new Date(now).toISOString(),
    ...(claims.expires === undefined ? {} : { expires: claims.expires }),
  };
  await t.storage.put(
    ledgerKey(gallery),
    new TextEncoder().encode(JSON.stringify([...ledger, entry], null, 2)),
    "application/json",
  );
  return `${t.origin}/studio/clients/#${token}`;
};

/** Whether a KV key exists, through wrangler (it prints "Value not found" and exits 0 when not). */
const kvGet = (t: Target, key: string): boolean => {
  try {
    return !/Value not found/i.test(t.kv(["get", key]));
  } catch {
    return false;
  }
};

/** Puts a link on the revoked list. The value is never read, but wrangler refuses an empty one. */
export const revokeLink = (
  t: Target,
  id: string,
  put = (key: string) => t.kv(["put", key, "1"]),
): void => {
  if (!LINK_ID.test(id)) throw new Error(`${id} isn't a link id`);
  put(`revoked:${id}`);
};

/** Deletes a gallery's files and revokes every client link minted for it. */
export const removeGallery = async (
  t: Target,
  gallery: string,
  revoke = (id: string) => revokeLink(t, id),
): Promise<number> => {
  if (!GALLERY_ID.test(gallery)) throw new Error(`No gallery ${gallery}`);
  const ledger = (await readJson<LedgerEntry[]>(t, ledgerKey(gallery))) ?? [];
  for (const link of ledger) revoke(link.id);
  const files = await t.storage.list(`galleries/${gallery}/`);
  await pool(files, (key) => t.storage.delete(key));
  return files.length;
};

/* v8 ignore next -- the real terminal; tests pass their own ask */
const confirm = async (question: string): Promise<boolean> => {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} [y/N] `);
  rl.close();
  return /^y(es)?$/i.test(answer.trim());
};

/** The command line: `node gallery.ts --make <folder> | --mint <g> | --links <g> | --revoke <id> | --remove <g>`. */
export const cli = async (
  argv: readonly string[],
  target: (dev: boolean) => Target = targetFromEnv,
  ask: (question: string) => Promise<boolean> = confirm,
): Promise<number> => {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      make: { type: "string" },
      mint: { type: "string" },
      download: { type: "boolean", default: false },
      expires: { type: "string" },
      links: { type: "string" },
      revoke: { type: "string" },
      remove: { type: "string" },
      dev: { type: "boolean", default: false },
      yes: { type: "boolean", default: false },
    },
  });
  const t = target(values.dev);
  if (values.make) {
    await makeGallery(t, values.make);
  } else if (values.mint) {
    const days = values.expires === undefined ? undefined : Number(values.expires);
    if (days !== undefined && !(Number.isInteger(days) && days > 0))
      throw new Error("--expires takes a whole number of days");
    console.log(
      await mint(t, values.mint, {
        download: values.download,
        ...(days === undefined ? {} : { days }),
      }),
    );
  } else if (values.links) {
    for (const line of await listLinks(t, values.links)) console.log(line);
  } else if (values.revoke) {
    revokeLink(t, values.revoke);
    console.log(`Revoked ${values.revoke}. It stops working within a minute.`);
  } else if (values.remove) {
    const g = values.remove;
    if (
      !values.yes &&
      !(await ask(`Delete every file of ${g} and revoke its links? This can't be undone.`))
    )
      return 1;
    console.log(`Removed ${await removeGallery(t, g)} files from ${g}.`);
  } else {
    throw new Error("Give one of --make, --mint, --links, --revoke or --remove");
  }
  return 0;
};

/* v8 ignore if -- runs only as a command */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await cli(process.argv.slice(2));
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What is left from before, listed so the code that still reads it can be taken out once
 * the list is empty. It reads only, and changes nothing:
 *
 * - client galleries whose gallery.yaml still holds its page in the long form;
 * - galleries sent before photos had their Screen download or their HDR grid copy, which the
 *   client Worker stands in for until they are sent again;
 * - photos whose files on the host name the spot inside the town they were taken at, as every send
 *   up to 0.6.0 left it; the next Send of their gallery takes it out;
 * - client links still working that were made before a link said what it shares.
 *
 * Run it from the repository's root, for Production, and again with `--dev` for Dev. `--cd` gives it
 * the tool's own programs (exiftool), as the root's settings alone don't:
 *
 * ```sh
 * mise exec --cd tools/manage -- node src/old-data.ts
 * ```
 *
 * It says how many galleries it read, and exits 0 with nothing listed, 1 with something listed or
 * something it couldn't read.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { downloadKey, downloadsOf, type Gallery, keys } from "@markurtz/media-contract/gallery";
import { claimsIn } from "@markurtz/media-contract/token";
import { parse } from "yaml";
import { galleryFolderIn } from "./app/page/file.ts";
import { type Local, LOCAL_FILE, readLocal } from "./app/albums/local.ts";
import { itemOf } from "./catalog/records.ts";
import { galleriesIn, linksOf } from "./catalog/links.ts";
import {
  type Client,
  clientFromEnv,
  type LedgerEntry,
  ledgerKey,
  readJson,
  runsKey,
} from "./shared/client.ts";
import { withExifTool, withScratch } from "./shared/run.ts";
import { count } from "./shared/words.ts";
import { refuseOldNames } from "./shared/old-names.ts";
import { isLong } from "./sync/gallery-page.ts";
import { GALLERY_YAML, type GalleryRun, mayNameSpot } from "./sync/gallery.ts";

/** What is left from before, each as a line to read. */
interface OldData {
  /** Galleries whose gallery.yaml is in the long form, by their page. */
  readonly long: readonly string[];
  /** Galleries sent before downloads or HDR grid copies, with how many photos lack each. */
  readonly sends: readonly string[];
  /** Galleries with photos whose hosted files name a spot inside their town, with their names. */
  readonly spots: readonly string[];
  /** Links still working that were made before links said what they share. */
  readonly links: readonly string[];
  /** What couldn't be read, so nothing can be said of it. */
  readonly unread: readonly string[];
}

/** The galleries in the local settings whose gallery.yaml is still in the long form. */
const longGalleries = (local: Local): Pick<OldData, "long" | "unread"> => {
  const long: string[] = [];
  const unread: string[] = [];
  for (const [album, folders] of Object.entries(local.albums)) {
    if (itemOf(album).kind !== "gallery") continue;
    const folder = galleryFolderIn(folders);
    if (folder === undefined) continue;
    if (!existsSync(folder)) {
      unread.push(`${album}: its folder ${folder} isn't there (a drive unplugged?)`);
      continue;
    }
    const file = join(folder, GALLERY_YAML);
    if (!existsSync(file)) continue;
    try {
      const raw = parse(readFileSync(file, "utf8")) as unknown;
      if (raw && typeof raw === "object" && isLong(raw as Record<string, unknown>))
        long.push(`${album}: ${file}`);
    } catch (error) {
      unread.push(`${album}: ${file} can't be read: ${(error as Error).message}`);
    }
  }
  return { long, unread };
};

/** The galleries a client holds whose photos lack a Screen download or an HDR grid copy. */
const oldSends = async (client: Client): Promise<Pick<OldData, "sends" | "unread">> => {
  const sends: string[] = [];
  const unread: string[] = [];
  /* oxlint-disable no-await-in-loop -- one gallery at a time */
  for (const id of await galleriesIn(client)) {
    const gallery = await readJson<Gallery>(client.storage, keys.gallery(id)).catch(
      () => undefined,
    );
    if (!gallery) {
      unread.push(`${id}: its gallery.json can't be read`);
      continue;
    }
    const has = new Set(await client.storage.list(`galleries/${id}/`));
    const noScreen = gallery.photos.filter(
      (p) => downloadsOf(p).includes("screen") && !has.has(downloadKey(id, p.id, "screen")),
    ).length;
    const noGrid = gallery.photos.filter((p) => p.hdr && !has.has(keys.hdrThumb(id, p.id))).length;
    if (noScreen)
      sends.push(`${id}: ${noScreen} of ${gallery.photos.length} have no Screen download`);
    if (noGrid) sends.push(`${id}: ${noGrid} HDR photos have no HDR grid copy`);
  }
  /* oxlint-enable no-await-in-loop */
  return { sends, unread };
};

/**
 * The galleries a client holds with photos whose files there name the spot inside the town they
 * were taken at. Read from the files themselves, so a photo no longer in its folder counts too.
 */
const spotsIn = (client: Client): Promise<string[]> =>
  withExifTool(async (tool) => {
    const { storage } = client;
    // Asked before anything is read: with no exiftool, no gallery's list means anything.
    await tool.run(["-ver"]).catch((cause: unknown) => {
      throw new Error(
        "exiftool isn't here, so nothing was checked: run this with `mise exec --cd tools/manage -- node src/old-data.ts`",
        { cause },
      );
    });
    /** Whether a photo's smallest download that is there, or a film as it went up, names one. */
    const named = (id: string, p: Gallery["photos"][number]): Promise<boolean> =>
      withScratch("manage-old-data", async (dir) => {
        const file = join(dir, "copy");
        const original = keys.original(id, p.id);
        const from = p.film ? [original] : [keys.share(id, p.id), keys.screen(id, p.id), original];
        for (const key of from) {
          // oxlint-disable-next-line no-await-in-loop -- the next is read only when this one isn't there
          if (!(await storage.save(key, file))) continue;
          // oxlint-disable-next-line no-await-in-loop -- one file, and no other after it
          const [tags] = await tool.json<{ Location?: unknown }>(["-XMP-iptcCore:Location", file]);
          return tags?.Location !== undefined;
        }
        return false;
      });
    const spots: string[] = [];
    /* oxlint-disable no-await-in-loop -- one photo at a time: a film can be gigabytes */
    for (const id of await galleriesIn(client)) {
      const gallery = await readJson<Gallery>(storage, keys.gallery(id)).catch(() => undefined);
      const runs = (await readJson<GalleryRun[]>(storage, runsKey(id))) ?? [];
      const photos = (gallery?.photos ?? []).filter((p) => mayNameSpot(runs, p.file));
      const found: string[] = [];
      for (const p of photos) if (await named(id, p)) found.push(p.file);
      if (found.length)
        spots.push(
          `${id}: ${found.length} of ${gallery?.photos.length} name one (${found.join(", ")})`,
        );
    }
    /* oxlint-enable no-await-in-loop */
    return spots;
  });

/** The links of a client's galleries that still work and say nothing of what they share. */
const oldLinks = async (client: Client): Promise<string[]> => {
  const now = Date.now();
  const links: string[] = [];
  /* oxlint-disable no-await-in-loop -- one gallery at a time */
  for (const id of await galleriesIn(client)) {
    const ledger = (await readJson<LedgerEntry[]>(client.storage, ledgerKey(id))) ?? [];
    // One past its end works no more, whatever else is known of it.
    const old = new Set(
      ledger
        .filter((l) => claimsIn(l.token)?.shareOne === undefined)
        .filter((l) => l.expires === undefined || l.expires * 1000 >= now)
        .map((l) => l.id),
    );
    if (!old.size) continue;
    for (const row of await linksOf(client, id)) {
      // One whose state couldn't be read may still work, so it is listed too.
      if (!old.has(row.id) || row.state === "revoked" || row.state === "expired") continue;
      const more = [row.note, row.state === "unknown" ? "may be revoked" : ""].filter(Boolean);
      links.push(
        `${id}: link ${row.id}, made ${row.made.slice(0, 10)}${more.map((m) => `, ${m}`).join("")}`,
      );
    }
  }
  /* oxlint-enable no-await-in-loop */
  return links;
};

/** The list as it is printed: each kind under its heading, or one line saying there is none. */
const report = (found: OldData, where: string, galleries: number): string => {
  const parts: [string, readonly string[]][] = [
    [
      "Galleries whose gallery.yaml is in the long form (open each in the Site manager and Convert):",
      found.long,
    ],
    ["Galleries sent before Screen downloads or HDR grid copies (Send each again):", found.sends],
    [
      "Galleries whose photos' files name the spot in the town they were taken at (Send each again):",
      found.spots,
    ],
    [
      "Links still working from before links said what they share (make a new link, then revoke):",
      found.links,
    ],
    ["Not read, so nothing is known of these:", found.unread],
  ];
  const listed = parts.filter(([, lines]) => lines.length);
  const read = `${count(galleries, "client gallery", "client galleries")} read`;
  if (!listed.length) return `${where}: nothing from before is left (${read}).\n`;
  return `${where} (${read}):\n${listed.map(([title, lines]) => `\n${title}\n${lines.map((l) => `  ${l}`).join("\n")}\n`).join("")}`;
};

/**
 * Everything left from before, in the local settings and in one client storage.
 *
 * @returns The list as it is printed, and whether nothing is on it.
 */
export const oldData = async (
  dev: boolean,
  settings: string = LOCAL_FILE,
): Promise<{ readonly text: string; readonly none: boolean }> => {
  const client = clientFromEnv(dev);
  const folders = longGalleries(readLocal(settings));
  const sent = await oldSends(client);
  const found = {
    long: folders.long,
    sends: sent.sends,
    spots: await spotsIn(client),
    links: await oldLinks(client),
    unread: [...folders.unread, ...sent.unread],
  };
  return {
    text: report(found, dev ? "Dev" : "Production", (await galleriesIn(client)).length),
    none: Object.values(found).every((lines) => !lines.length),
  };
};

/* v8 ignore if -- runs only as a command */
if (import.meta.main) {
  refuseOldNames();
  try {
    const { text, none } = await oldData(process.argv.includes("--dev"));
    process.stdout.write(text);
    process.exitCode = none ? 0 : 1;
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}

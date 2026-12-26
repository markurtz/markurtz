// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery not sent yet, made into a draft so the dev site can show it as its first Send
 * would: the same plan, only the photos ticked for it, and the same photos' sizes, sent into a folder of the preview's own
 * instead of the client storage. Nothing reaches the client bucket, and the draft makes no
 * "Download all" zips. A draft is made again from the folder each time the gallery is shown;
 * photos that didn't change since are kept.
 *
 * @module
 */

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keys } from "@markurtz/media-contract/gallery";
import { recordsBeside } from "../../catalog/records.ts";
import { readLocal } from "../../app/albums/local.ts";
import type { Scanner } from "../../app/scan.ts";
import { planAlbum, runAlbum } from "../../app/sync/plan.ts";
import { type Client, LOCAL_SECRET } from "../../shared/client.ts";
import type { Job } from "../../shared/job.ts";
import { localStorage } from "../../storage.ts";
import { type Reading, readingOf } from "./preview.ts";

/** Where a client gallery's page lives, by its name. */
const GALLERIES = "studio/clients/";

/**
 * A client place in a folder: storage there, and no KV or links of any use. `dev` says which
 * client storage the gallery is checked against before it is drafted (read only).
 */
export const draftClient = (dir: string, dev = false): Client => ({
  name: `preview (${dir})`,
  dev,
  storage: localStorage(dir),
  secret: LOCAL_SECRET,
  origin: "http://localhost",
  kv: () => "[]",
});

/** What drafting needs. */
export interface DraftOptions {
  readonly scanner: Scanner;
  readonly localFile: string;
  /** Whether the tool works on Dev now, so a gallery is checked against Dev's storage. */
  readonly dev?: () => boolean;
  /** The drafts' folder; else one made for this launch, taken away when the tool stops. */
  readonly dir?: string;
}

/** Makes a gallery's draft, as the preview's `draft` option asks. */
export const drafter = (options: DraftOptions) => {
  let dir = options.dir;
  const root = (): string => {
    if (dir) return dir;
    const made = mkdtempSync(join(tmpdir(), "manage-preview-"));
    /* v8 ignore next -- runs as the tool stops */
    process.once("exit", () => rmSync(made, { recursive: true, force: true }));
    dir = made;
    return made;
  };
  return async (gallery: string, job: Job): Promise<Reading | undefined> => {
    const album = `${GALLERIES}${gallery}`;
    const local = readLocal(options.localFile);
    if (!local.albums[album]?.length) return undefined;
    const at = join(root(), gallery);
    mkdirSync(at, { recursive: true });
    const client = draftClient(at, options.dev?.() === true);
    const side = { records: recordsBeside(), gallery: options.scanner.gallery };
    const planned = await planAlbum(options.scanner, local, album, side, {}, { ...job, client });
    if (!planned.plan) return undefined;
    await runAlbum(planned, { ...job, client });
    // With none of its photos ticked, a first Send would put no page up: there is nothing to show.
    return (await client.storage.bytes(keys.gallery(gallery)))
      ? readingOf(client.storage)
      : undefined;
  };
};

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Cloud edits waiting to be written back: an edit made with no folder here changed the cloud, not
 * the picture's own files, so each is kept as a change for the files, per album beside its
 * history. When the picture's folder is back, the page offers them as ordinary collected changes,
 * and the one review shows where a file changed the same fact since (each change keeps the value
 * it replaced).
 *
 * @module
 */

import { existsSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { writeWhole } from "../../shared/yaml.ts";
import { type AlbumId, type Change, MADE_IN_CLOUD } from "../albums/types.ts";
import { InputError } from "../../shared/job.ts";
import { historyDir } from "../history/log.ts";
import { type CloudPlan, CLOUD_FACTS } from "./edit.ts";

/** An album's waiting file. */
export const waitingFile = (localFile: string, album: AlbumId): string =>
  join(historyDir(localFile), `${encodeURIComponent(album)}.waiting.json`);

/**
 * The changes waiting to be written back to an album's files.
 *
 * @throws InputError for a file that can't be read, which says so rather than hide its edits.
 */
export const readWaiting = (localFile: string, album: AlbumId): Change[] => {
  const file = waitingFile(localFile, album);
  if (!existsSync(file)) return [];
  let got: unknown;
  try {
    got = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    got = undefined;
  }
  if (!Array.isArray(got))
    throw new InputError(
      `${file} can't be read, so the site edits waiting in it are hidden: mend or remove it`,
    );
  return got as Change[];
};

/** An album's waiting changes; a broken file is set aside beside it, kept for a look. */
const waitingOrNone = (localFile: string, album: AlbumId): Change[] => {
  try {
    return readWaiting(localFile, album);
  } catch {
    const file = waitingFile(localFile, album);
    renameSync(file, `${file}.broken`);
    return [];
  }
};

/** The changes a written cloud edit leaves for the files, one per picture. */
export const waitingOf = (plan: CloudPlan, log: string): Change[] =>
  plan.pictures.map((p) => {
    const fields = CLOUD_FACTS.filter((f) => f in p.now);
    return {
      id: `cloud-${log}-${p.entry}`,
      title: `${fields.join(", ")} for ${p.name}`,
      set: Object.fromEntries(fields.map((f) => [f, p.now[f]])),
      add: [],
      remove: [],
      targets: [
        {
          ref: {
            files: [],
            cloud: { album: plan.album, entry: p.entry },
            ...(p.fingerprint === undefined ? {} : { fingerprint: p.fingerprint }),
          },
          was: p.was,
        },
      ],
      source: "edit",
      reason: MADE_IN_CLOUD,
    };
  });

/** The cloud entry a waiting change is for. */
const entryOf = (c: Change): string | undefined => c.targets[0]?.ref.cloud?.entry;

/**
 * Keeps more changes waiting for an album's files. A later one for the same picture and fact
 * replaces that fact in the earlier one, so only the latest value is written back.
 */
export const addWaiting = (localFile: string, album: AlbumId, changes: readonly Change[]): void => {
  const fresh = new Set(
    changes.flatMap((c) => Object.keys(c.set).map((f) => `${entryOf(c)} ${f}`)),
  );
  const kept = waitingOrNone(localFile, album).flatMap((c): Change[] => {
    const set = Object.fromEntries(
      Object.entries(c.set).filter(([f]) => !fresh.has(`${entryOf(c)} ${f}`)),
    );
    return Object.keys(set).length ? [{ ...c, set }] : [];
  });
  writeWhole(waitingFile(localFile, album), JSON.stringify([...kept, ...changes], null, 1));
};

/** Takes changes out of an album's waiting list, by id: written back, or dropped. */
export const dropWaiting = (localFile: string, album: AlbumId, ids: readonly string[]): number => {
  const gone = new Set(ids);
  const all = readWaiting(localFile, album);
  const left = all.filter((c) => !gone.has(c.id));
  if (left.length !== all.length)
    writeWhole(waitingFile(localFile, album), JSON.stringify(left, null, 1));
  return all.length - left.length;
};

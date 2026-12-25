// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Pictures in two steps. Stage makes a file's web copies on this machine and writes its record,
 * so the dev site shows it at once: while the Site manager runs, the host is staged
 * ({@link STAGED_ENV}), so every Sync stages. Upload, at Publish, sends each staged copy that a
 * record still names to the host and takes it out of the staging folder; a copy no record names
 * (its picture taken off, its page deleted) is dropped, never sent. An upload that stops leaves
 * what is left staged, so Publish can be run again.
 *
 * Client galleries are not staged: their photos go to the client bucket at their Sync, as before.
 *
 * @module
 */

import { basename, join } from "node:path";
import { pathOfFolder } from "@markurtz/media-contract/records";
import { keysOf } from "../catalog/upkeep.ts";
import { allRecords } from "../catalog/records.ts";
import { checkStop, InputError, type Job, stepper } from "../shared/job.ts";
import { pool } from "../shared/pool.ts";
import { localStorage, type Storage } from "../storage.ts";
import { planSync, sendSync, UPLOADS } from "../sync/send.ts";
import { dropTicked, readTicked, tickedStamp, writeTicked } from "../sync/ticked.ts";
import { typeOf } from "./media.ts";

/** The copies waiting in a staging folder, by their keys on the host. */
export const stagedIn = (dir: string): Promise<string[]> => localStorage(dir).list();

/**
 * The numbers of a page's pictures whose copies wait in a staging folder: they are in the page's
 * record on this machine and go to the host at the next Publish.
 */
export const stagedNumbers = async (dir: string, page: string): Promise<number[]> =>
  [
    ...new Set(
      (await stagedIn(dir))
        .filter((key) => pageOfKey(key) === page)
        .map((key) => Number(key.split("/").at(-2))),
    ),
  ].toSorted((a, b) => a - b);

/** What an upload did: the copies sent, and those dropped because no record names them now. */
export interface Uploaded {
  readonly sent: readonly string[];
  readonly dropped: readonly string[];
  /** The pages the dropped copies were made for, so the panel can say whose copies went. */
  readonly lost: readonly string[];
}

/** The page a copy's key was made for: the key less its number and file (`a/b/03/1600.webp`). */
const pageOfKey = (key: string): string => key.split("/").slice(0, -2).join("/");

/**
 * Sends the staged copies the records name to the host, four at a time, and takes each out of the
 * staging folder once it is there. Only once every one is sent are the copies no record names
 * dropped, so a run that stops loses nothing.
 *
 * @param records The records as they are now: a staged copy none of them names is dropped.
 * @param only The pages whose copies go now, by their page paths (`studio/albums/a`): the copies
 *   of every other page stay staged for a later Publish. Every page when left out.
 * @throws When a copy can't be sent: the run stops, and what wasn't sent stays staged.
 */
export const uploadStaged = async (
  dir: string,
  host: Storage,
  records: Parameters<typeof keysOf>[0] = allRecords(),
  job: Job = {},
  only?: ReadonlySet<string>,
): Promise<Uploaded> => {
  const staged = localStorage(dir);
  const keys = await staged.list();
  const named = keysOf(records);
  const going = only ? keysOf(records.filter((r) => only.has(r.path))) : named;
  const send = keys.filter((k) => going.has(k));
  const dropped = keys.filter((k) => !named.has(k));
  const lost = [...new Set(dropped.map(pageOfKey))].toSorted();
  if (job.dryRun) return { sent: send, dropped, lost };
  const step = stepper(job, send.length);
  await pool(send, UPLOADS, async (key) => {
    checkStop(job);
    await host.put(key, { path: join(dir, key) }, typeOf(key), job.signal);
    await staged.delete(key);
    step(key);
  });
  for (const k of dropped)
    // oxlint-disable-next-line no-await-in-loop -- a few small files, in turn
    await staged.delete(k);
  return { sent: send, dropped, lost };
};

/**
 * Stages one file into a page's media record, for a picture dropped on one place of a page (a
 * talk's picture, a post's): its web copies are made here and its record entry written, like a
 * Sync of that one file.
 *
 * @param folder The page's folder under the content folder, such as `professional/speaking/a-talk`.
 * @param file The file, on this machine.
 * @returns Its number in the page's record, and what it lacks (`alt text`, `time`): a picture
 *   with no alt text goes in as a draft, so the drop zone can say so and ask for it.
 * @throws InputError when it can't go: the page takes no file of its kind, or it lacks what a
 *   picture needs.
 */
/** A file staged on its place: its number in the page's record and what it lacks. */
export interface StagedFile {
  readonly n: number;
  readonly gaps: readonly string[];
}

export const stageFile = async (
  folder: string,
  file: string,
  job: Job = {},
): Promise<StagedFile> => {
  const path = pathOfFolder(folder);
  const name = basename(file);
  // A file dropped on its place is ticked: it was picked by hand.
  const before = readTicked(path);
  const kept = tickedStamp(path) !== "";
  const had = before.ticked.some((e) => e.name === name);
  writeTicked(path, { on: [{ name }] }, before.stamp);
  /** Takes the tick back for a file that can't go: the list is as it was before the drop. */
  const untick = (): void => {
    if (!kept) dropTicked(path);
    else if (!had) writeTicked(path, { off: [{ name }] }, readTicked(path).stamp);
  };
  let plan: Awaited<ReturnType<typeof planSync>>;
  try {
    plan = await planSync([file], { to: path, allowGaps: true, added: true }, job);
  } catch (error) {
    untick();
    throw error;
  }
  const [item] = plan.items;
  const step =
    item?.kind === "item" && !item.blocked ? item.steps.find((s) => s.name === name) : undefined;
  if (!step) {
    untick();
    const why = item?.kind === "item" ? [...item.kept, ...item.held.flatMap((h) => h.why)] : [];
    throw new InputError(`${name} can't go on ${path}${why.length ? `: ${why.join("; ")}` : ""}`);
  }
  await sendSync(plan, job);
  return {
    n: step.n,
    gaps: (item as { gaps: Record<string, readonly string[]> }).gaps[name] ?? [],
  };
};

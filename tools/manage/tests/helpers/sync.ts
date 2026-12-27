// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A sync as the app runs one, the plan then sending it; a job previewed then confirmed; and a
// job refusing a request.
import { readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { expect } from "vitest";
import { InputError, type Job } from "../../src/shared/job.ts";
import { localDir } from "../../src/catalog/records.ts";
import { planSync, sendSync, type SyncInput } from "../../src/sync/send.ts";
import { readTicked, writeTicked } from "../../src/sync/ticked.ts";

/** Plans a sync and sends it; returns both. */
export const syncNow = async (paths: readonly string[], input: SyncInput = {}, job: Job = {}) => {
  const plan = await planSync(paths, input, job);
  return { plan, results: await sendSync(plan, job) };
};

/**
 * Runs a job as the app does: its preview first, then the job confirmed with what the preview
 * listed.
 */
export const previewed = async <T>(
  run: (job: Job) => Promise<T>,
  listed: (preview: T) => readonly (string | number)[],
  job: Job = {},
): Promise<T> => {
  const preview = await run({ ...job, dryRun: true });
  return run({ ...job, confirm: listed(preview).map(String) });
};

/** Expects a job to refuse what it was asked, with an input error saying so. */
export const refused = async (call: Promise<unknown>, message: string): Promise<void> => {
  await expect(call).rejects.toBeInstanceOf(InputError);
  await expect(call).rejects.toThrow(message);
};

/**
 * Ticks files for an item, as Choose does: only ticked files go up. Each by its file, so a
 * test's folders of the same names apart stay apart.
 */
export const tick = (item: string, files: readonly string[]): void => {
  const { stamp } = readTicked(item);
  const wrote = writeTicked(
    item,
    { on: files.map((file) => ({ name: basename(file), file })) },
    stamp,
  );
  if (!wrote.kept) throw new Error(`${item}'s ticked list changed while ticking`);
};

/** Unticks files for an item. */
export const untick = (item: string, files: readonly string[]): void => {
  const { stamp } = readTicked(item);
  const wrote = writeTicked(
    item,
    { off: files.map((file) => ({ name: basename(file), file })) },
    stamp,
  );
  if (!wrote.kept) throw new Error(`${item}'s ticked list changed while unticking`);
};

/** Ticks every file in a folder, and in the folders beneath it, for an item. */
export const tickAll = (item: string, folder: string): void =>
  tick(
    item,
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => join(f.parentPath, f.name)),
  );

/** The folder the ticked lists are kept in, a file for each item. */
export const tickedDir = (): string => join(localDir(), "ticked");

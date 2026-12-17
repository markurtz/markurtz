// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A sync as the app runs one, the plan then sending it, and a job refusing a request.
import { expect } from "vitest";
import { InputError, type Job } from "../../src/shared/job.ts";
import { planSync, sendSync, type SyncInput } from "../../src/sync/send.ts";

/** Plans a sync and sends it; returns both. */
export const syncNow = async (paths: readonly string[], input: SyncInput = {}, job: Job = {}) => {
  const plan = await planSync(paths, input, job);
  return { plan, results: await sendSync(plan, job) };
};

/** Expects a job to refuse what it was asked, with an input error saying so. */
export const refused = async (call: Promise<unknown>, message: string): Promise<void> => {
  await expect(call).rejects.toBeInstanceOf(InputError);
  await expect(call).rejects.toThrow(message);
};

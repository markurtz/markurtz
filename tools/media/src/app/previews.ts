// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The previews the server keeps until they run. Every write and every cloud job is looked at
 * first; what the look found stays here under an id, and the page sends back only that id, so
 * what runs is what was shown. A preview runs once: it is taken out before it runs, and put back
 * only when it was refused before it did anything (an {@link InputError}), never after a run that
 * failed part way, which is previewed again instead.
 *
 * @module
 */

import { InputError } from "../shared/job.ts";

/** How many previews a keeper holds; older ones must be previewed again. */
export const KEEP_PREVIEWS = 50;

/** How long a preview is kept: one older than this shows a world that may have moved on. */
export const PREVIEW_MS = 60 * 60_000;

/** Kept previews of one kind, each under an id that starts with the keeper's prefix. */
export class Previews<T> {
  private readonly kept = new Map<string, { readonly value: T; readonly at: number }>();
  private next = 0;
  private readonly prefix: string;
  private readonly now: () => number;

  /**
   * @param prefix What each id starts with, so ids of different keepers never meet.
   * @param now The clock, for tests.
   */
  constructor(prefix: string, now: () => number = Date.now) {
    this.prefix = prefix;
    this.now = now;
  }

  /** Keeps a preview, dropping the oldest past {@link KEEP_PREVIEWS}. @returns Its id. */
  keep(value: T): string {
    this.next += 1;
    const id = `${this.prefix}${this.next}`;
    this.kept.set(id, { value, at: this.now() });
    for (const old of [...this.kept.keys()].slice(0, Math.max(0, this.kept.size - KEEP_PREVIEWS)))
      this.kept.delete(old);
    return id;
  }

  /**
   * A kept preview, left kept.
   *
   * @throws InputError when it is gone: run, dropped for newer ones, or kept too long.
   */
  peek(id: string): T {
    const had = this.kept.get(id);
    if (!had || this.now() - had.at > PREVIEW_MS) {
      this.kept.delete(id);
      throw new InputError("that preview is gone: preview it again");
    }
    return had.value;
  }

  /**
   * Runs a kept preview once: taken out first, so a second click can't run it twice, and put back
   * only when the run refused it before doing anything. A run calls `begin` as it starts to
   * change things: refused after that, it is gone, since running it again would do part twice.
   *
   * @throws InputError when it is gone, and whatever the run throws.
   */
  async run<R>(id: string, run: (value: T, begin: () => void) => Promise<R>): Promise<R> {
    const value = this.peek(id);
    const had = this.kept.get(id) as { readonly value: T; readonly at: number };
    this.kept.delete(id);
    let begun = false;
    try {
      return await run(value, () => {
        begun = true;
      });
    } catch (error) {
      if (error instanceof InputError && !begun) this.kept.set(id, had);
      throw error;
    }
  }
}

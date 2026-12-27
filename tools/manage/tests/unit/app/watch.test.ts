// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Watching the library: a folder whose files change is news once it settles. The watcher is a
// stand-in the test drives, so what the system reports, and when, can't make a run differ.
import { EventEmitter } from "node:events";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { watchFolders } from "../../../src/app/watch.ts";
import { scratch } from "../../helpers/media.ts";

const SETTLE_MS = 300;
const RETRY_MS = 5000;

type Heard = (event: string, name: string | null) => void;

/** The watchers the app made, by root, each with what it hears. */
const made = vi.hoisted(() => new Map<string, { hear: Heard; watcher: unknown }>());
/** Roots the system refuses to watch. */
const refused = vi.hoisted(() => new Set<string>());
vi.mock("node:fs", async (real) => {
  const fs = await real<typeof import("node:fs")>();
  const { EventEmitter: Emitter } = await import("node:events");
  return {
    ...fs,
    watch: (root: string, _options: unknown, hear: Heard) => {
      if (refused.has(root)) throw new Error("EMFILE: too many open files");
      const watcher = Object.assign(new Emitter(), { close: vi.fn<() => void>() });
      made.set(root, { hear, watcher });
      return watcher;
    },
  };
});

/** The stand-in watching a root. */
const watcherOf = (root: string) => {
  const w = made.get(root);
  if (!w) throw new Error(`nothing watches ${root}`);
  return w as { hear: Heard; watcher: EventEmitter & { close: () => void } };
};

beforeEach(() => {
  made.clear();
  refused.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("watching", { tags: ["smoke"] }, () => {
  test("tells which folder changed, once it settles, and not for hidden files", () => {
    const root = scratch();
    const changed = vi.fn<(folder: string) => void>();
    const lost = vi.fn<(folder: string) => void>();
    const stop = watchFolders([root], changed, lost);
    try {
      const { hear } = watcherOf(root);
      hear("change", ".manage-cache");
      hear("change", join("trip", ".hidden", "x.jpg"));
      hear("rename", null);
      hear("change", join("trip", "a.jpg"));
      vi.advanceTimersByTime(SETTLE_MS - 1);
      hear("change", join("trip", "b.jpg"));
      vi.advanceTimersByTime(SETTLE_MS - 1);
      expect(changed).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(changed).toHaveBeenCalledExactlyOnceWith(join(root, "trip"));
      vi.advanceTimersByTime(SETTLE_MS * 2);
      expect(changed).toHaveBeenCalledTimes(1);
      expect(lost).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });

  test("tells nothing once stopped, even of a change still settling", () => {
    const root = scratch();
    const changed = vi.fn<(folder: string) => void>();
    const stop = watchFolders([root], changed, () => {});
    watcherOf(root).hear("change", "a.jpg");
    stop();
    expect(watcherOf(root).watcher.close).toHaveBeenCalled();
    vi.advanceTimersByTime(SETTLE_MS * 2);
    expect(changed).not.toHaveBeenCalled();
  });

  test("lets go of folders that are gone, or go", () => {
    const root = scratch();
    const gone = join(root, "unplugged");
    const lost = vi.fn<(folder: string) => void>();
    const stop = watchFolders([root, gone], vi.fn<(folder: string) => void>(), lost);
    const { watcher } = watcherOf(root);
    try {
      expect(lost).toHaveBeenCalledWith(gone);
      expect(made.has(gone)).toBe(false);
      watcher.emit("error", new Error("EPERM"));
      expect(lost).toHaveBeenCalledWith(root);
      expect(watcher.close).toHaveBeenCalledTimes(1);
    } finally {
      stop();
    }
    // Stopping doesn't close it twice: it was let go already.
    expect(watcher.close).toHaveBeenCalledTimes(1);
  });

  test("watches a folder again once it is back, and the rest when one can't be watched", () => {
    const root = scratch();
    const gone = join(root, "unplugged");
    const held = join(root, "held");
    mkdirSync(held);
    refused.add(held);
    const changed = vi.fn<(folder: string) => void>();
    const lost = vi.fn<(folder: string) => void>();
    const stop = watchFolders([gone, held, root], changed, lost);
    try {
      // The refused watch stops nothing: the folder after it is watched.
      expect(lost.mock.calls).toEqual([[gone], [held]]);
      expect(made.has(root)).toBe(true);
      vi.advanceTimersByTime(RETRY_MS);
      expect(made.has(gone)).toBe(false);
      // The drive is plugged back in, and the system lets the other be watched.
      mkdirSync(gone);
      refused.clear();
      vi.advanceTimersByTime(RETRY_MS);
      // Being back is news by itself: files may have changed while it was away.
      expect(lost.mock.calls).toEqual([[gone], [held], [gone], [held]]);
      watcherOf(gone).hear("change", "a.jpg");
      watcherOf(held).hear("change", "b.jpg");
      vi.advanceTimersByTime(SETTLE_MS);
      expect(changed.mock.calls).toEqual([[gone], [held]]);
      // Told once each, and not looked for again once watched.
      const again = watcherOf(gone);
      made.clear();
      vi.advanceTimersByTime(RETRY_MS * 3);
      expect(made.size).toBe(0);
      expect(lost).toHaveBeenCalledTimes(4);
      // One that goes while watched is looked for again too.
      again.watcher.emit("error", new Error("ENOENT"));
      expect(lost).toHaveBeenLastCalledWith(gone);
      vi.advanceTimersByTime(RETRY_MS);
      expect(made.has(gone)).toBe(true);
      expect(lost).toHaveBeenCalledTimes(6);
    } finally {
      stop();
    }
    // Stopped, nothing is looked for again.
    made.clear();
    vi.advanceTimersByTime(RETRY_MS * 2);
    expect(made.size).toBe(0);
  });
});

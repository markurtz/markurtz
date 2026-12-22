// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Watching the library: a folder whose files change is news once it settles. The watcher is a
// stand-in the test drives, so what the system reports, and when, can't make a run differ.
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SETTLE_MS, watchFolders } from "../../../src/app/watch.ts";
import { scratch } from "../../helpers/media.ts";

type Heard = (event: string, name: string | null) => void;

/** The watchers the app made, by root, each with what it hears. */
const made = vi.hoisted(() => new Map<string, { hear: Heard; watcher: unknown }>());
vi.mock("node:fs", async (real) => {
  const fs = await real<typeof import("node:fs")>();
  const { EventEmitter: Emitter } = await import("node:events");
  return {
    ...fs,
    watch: (root: string, _options: unknown, hear: Heard) => {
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
      hear("change", ".media-cache");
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
});

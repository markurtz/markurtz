// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Watching the library: a folder whose files change is news once it settles.
import { EventEmitter } from "node:events";
import { type FSWatcher, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { SETTLE_MS, watchFolders } from "../../../src/app/watch.ts";
import { scratch } from "../../helpers/media.ts";

/** A watcher a test stands in for the next watch(), to fail it. */
const standIn = vi.hoisted(() => ({ next: undefined as unknown }));
vi.mock("node:fs", async (real) => {
  const fs = await real<typeof import("node:fs")>();
  return {
    ...fs,
    watch: (...args: Parameters<typeof fs.watch>) => {
      const w = standIn.next;
      standIn.next = undefined;
      return w ?? fs.watch(...args);
    },
  };
});

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

describe("watching", { tags: ["smoke"] }, () => {
  test("tells which folder changed, once, and not for hidden files", async () => {
    const root = scratch();
    mkdirSync(join(root, "trip"));
    await wait(50);
    const changed = vi.fn<(folder: string) => void>();
    const lost = vi.fn<(folder: string) => void>();
    const stop = watchFolders([root], changed, lost);
    try {
      writeFileSync(join(root, ".media-cache"), "x");
      writeFileSync(join(root, "trip", "a.jpg"), "1");
      writeFileSync(join(root, "trip", "b.jpg"), "2");
      await vi.waitFor(() => expect(changed).toHaveBeenCalledWith(join(root, "trip")), {
        timeout: 5000,
      });
      await wait(SETTLE_MS * 2);
      expect(changed).toHaveBeenCalledTimes(1);
      expect(lost).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });

  test("tells nothing once stopped, even of a change still settling", async () => {
    const root = scratch();
    const changed = vi.fn<(folder: string) => void>();
    const stop = watchFolders([root], changed, () => {});
    writeFileSync(join(root, "a.jpg"), "1");
    await wait(100);
    stop();
    await wait(SETTLE_MS * 2);
    expect(changed).not.toHaveBeenCalled();
  });

  test("lets go of folders that are gone, or go", async () => {
    const root = scratch();
    const gone = join(root, "unplugged");
    const lost = vi.fn<(folder: string) => void>();
    const errors = Object.assign(new EventEmitter(), { close: vi.fn<() => void>() });
    standIn.next = errors as unknown as FSWatcher;
    const stop = watchFolders([root, gone], vi.fn<(folder: string) => void>(), lost);
    try {
      expect(lost).toHaveBeenCalledWith(gone);
      errors.emit("error", new Error("EPERM"));
      expect(lost).toHaveBeenCalledWith(root);
      expect(errors.close).toHaveBeenCalledTimes(1);
    } finally {
      stop();
    }
    expect(errors.close).toHaveBeenCalledTimes(1);
  });
});

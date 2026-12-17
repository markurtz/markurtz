// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Watching the library: a folder whose files change is news once it settles.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { SETTLE_MS, watchFolders } from "../../../src/app/watch.ts";
import { scratch } from "../../helpers/media.ts";

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

describe("watching", { tags: ["smoke"] }, () => {
  test("tells which folder changed, once, and not for hidden files", async () => {
    const root = scratch();
    mkdirSync(join(root, "trip"));
    await wait(50);
    const changed = vi.fn<(folder: string) => void>();
    const stop = watchFolders([root], changed);
    try {
      writeFileSync(join(root, ".media-cache"), "x");
      writeFileSync(join(root, "trip", "a.jpg"), "1");
      writeFileSync(join(root, "trip", "b.jpg"), "2");
      await vi.waitFor(() => expect(changed).toHaveBeenCalledWith(join(root, "trip")), {
        timeout: 5000,
      });
      await wait(SETTLE_MS * 2);
      expect(changed).toHaveBeenCalledTimes(1);
    } finally {
      stop();
    }
  });

  test("tells nothing once stopped, even of a change still settling", async () => {
    const root = scratch();
    const changed = vi.fn<(folder: string) => void>();
    const stop = watchFolders([root], changed);
    writeFileSync(join(root, "a.jpg"), "1");
    await wait(100);
    stop();
    await wait(SETTLE_MS * 2);
    expect(changed).not.toHaveBeenCalled();
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Where statuses come from: a client gallery's gallery.json, read once a run, and read again after
// a failed read.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { galleryReader } from "../../../src/app/status.ts";
import { scratch } from "../../helpers/media.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a gallery's gallery.json", { tags: ["smoke"] }, () => {
  test("is read once, and again after a failed read", async () => {
    const dir = scratch();
    vi.stubEnv("MANAGE_DRIVER", "");
    vi.stubEnv("MANAGE_CLIENT_DIR", dir);
    vi.stubEnv("CI", "");
    const file = join(dir, "galleries", "lee", "gallery.json");
    mkdirSync(join(dir, "galleries", "lee"), { recursive: true });
    writeFileSync(file, "{ half");
    const read = galleryReader(false);
    await expect(read("lee")).rejects.toThrow(SyntaxError);
    writeFileSync(file, JSON.stringify({ title: "Lee", photos: [] }));
    expect(await read("lee")).toEqual({ title: "Lee", photos: [] });
    writeFileSync(file, "{ half");
    expect(await read("lee")).toEqual({ title: "Lee", photos: [] });
    expect(await read("none")).toBeUndefined();
    // After a send changes it, it is read again.
    writeFileSync(file, JSON.stringify({ title: "Lee's party", photos: [] }));
    read.forget();
    expect(await read("lee")).toEqual({ title: "Lee's party", photos: [] });
  });
});

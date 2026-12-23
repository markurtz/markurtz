// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// With Dev on, every write that reaches the live site is refused where it is made: the public
// host's uploads and removals, a record written or removed, and Publish. Reading goes on.
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { recordSchema } from "@markurtz/media-contract/records";
import { readRecord, writeRecord } from "../../../src/catalog/records.ts";
import { removeItem } from "../../../src/catalog/remove.ts";
import { followDev, isDev, refuseInDev } from "../../../src/shared/dev.ts";
import { InputError } from "../../../src/shared/job.ts";
import { hostFromEnv } from "../../../src/storage.ts";
import { imageEntry, siteCopy } from "../../helpers/site.ts";

let dev = false;
let putBack = (): void => undefined;

beforeEach(() => {
  dev = false;
  putBack = followDev(() => dev);
  vi.stubEnv("MEDIA_SITE", siteCopy());
  vi.stubEnv("MEDIA_DRIVER", "");
});

afterEach(() => {
  putBack();
  vi.unstubAllEnvs();
});

const PROJECT = "lab/projects/coffee-table";
const RECORD = recordSchema.parse({
  kind: "project",
  next: 2,
  files: [imageEntry(1, { alt: "A table", creator: "Mark Kurtz", license: "CC BY-NC 4.0" })],
  runs: [],
});

describe("Dev's guard", { tags: ["smoke"] }, () => {
  test("follows the switch it is given, and puts back the one before", () => {
    expect(isDev()).toBe(false);
    expect(() => refuseInDev("publishing")).not.toThrow();
    dev = true;
    expect(isDev()).toBe(true);
    expect(() => refuseInDev("publishing")).toThrow(InputError);
    expect(() => refuseInDev("publishing")).toThrow(
      "Dev is on, and publishing would change the live site, which has no dev copy. Switch Dev off to do it.",
    );
    const inner = followDev(() => false);
    expect(isDev()).toBe(false);
    inner();
    expect(isDev()).toBe(true);
  });

  test("the public host takes no upload or removal with Dev on, and is read as before", async () => {
    const dir = mkdtempSync(join(tmpdir(), "media-dev-"));
    const host = hostFromEnv({}, dir);
    await host.put("home/01/a.webp", new Uint8Array([1]), "image/webp");
    dev = true;
    await expect(host.put("home/01/b.webp", new Uint8Array([1]), "image/webp")).rejects.toThrow(
      "Dev is on, and uploading home/01/b.webp would change the live site",
    );
    await expect(host.delete("home/01/a.webp")).rejects.toThrow(
      "Dev is on, and removing home/01/a.webp would change the live site",
    );
    expect(await host.has("home/01/a.webp")).toBe(true);
    expect(await host.has("home/01/b.webp")).toBe(false);
    expect(existsSync(join(dir, "home/01/a.webp"))).toBe(true);
  });

  test("no record is written or removed with Dev on", async () => {
    writeRecord(PROJECT, RECORD);
    dev = true;
    expect(() => writeRecord(PROJECT, { ...RECORD, next: 3 })).toThrow(
      `Dev is on, and writing ${PROJECT}'s record would change the live site`,
    );
    expect(readRecord(PROJECT)?.next).toBe(2);
    await expect(removeItem(PROJECT, { confirm: [PROJECT] })).rejects.toThrow(
      `Dev is on, and removing ${PROJECT} and its record would change the live site`,
    );
    expect(readRecord(PROJECT)?.next).toBe(2);
    // Its preview is only a look, so it goes on.
    expect((await removeItem(PROJECT, { dryRun: true })).removed).toBe(false);
  });
});

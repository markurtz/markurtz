// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A setting still under its old name stops a command, rather than being passed over.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { oldNames } from "../../../src/shared/old-names.ts";

const SRC = resolve(import.meta.dirname, "../../../src");

describe("settings under their old names", { tags: ["sanity"] }, () => {
  test("names each one set, an empty one too, with its new name", () => {
    expect(oldNames({ MEDIA_DRIVER: "r2", MEDIA_LOCAL: "" })).toMatch(
      /Rename them in \.env.*\n {2}MEDIA_DRIVER is now MANAGE_DRIVER\n {2}MEDIA_LOCAL is now MANAGE_LOCAL$/s,
    );
  });

  test("says nothing of the new names, or of the photos' own address", () => {
    expect(
      oldNames({ MANAGE_DRIVER: "r2", PUBLIC_MEDIA_BASE: "x", MEDIA_BASE: "x", MEDIA_CHECK: "1" }),
    ).toBeUndefined();
  });

  test.each(["app/main.ts", "old-data.ts"])(
    "stops %s before it does anything",
    (file) => {
      const ran = spawnSync(process.execPath, [resolve(SRC, file)], {
        encoding: "utf8",
        env: { ...process.env, MEDIA_DRIVER: "r2" },
        timeout: 20_000,
      });
      expect(ran.status).toBe(1);
      expect(ran.stderr).toContain("MEDIA_DRIVER is now MANAGE_DRIVER");
      expect(ran.stdout).toBe("");
    },
    30_000,
  );
});

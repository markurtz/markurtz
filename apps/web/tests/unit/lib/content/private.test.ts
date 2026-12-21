// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// No content file keeps a GPS position or a camera's serial number: a record's place is a town,
// with that town's own pin, never where a photo was taken, and the camera is its make and model.
// Content goes live with no release, so this check runs on every content change, at smoke.
// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, test } from "vitest";
import { tempDir } from "@markurtz/testing/fs";

/** A key that holds a GPS position or a serial number, in YAML, JSON or front matter. */
const PRIVATE_KEY =
  /(?:^|[\s{,])["']?(gps\w*|lat(?:itude)?|lon(?:gitude)?|lng|\w*serial\w*)["']?\s*:/im;

/** The files under a folder that hold text. */
const textFiles = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(ya?ml|json|mdx?)$/.test(e.name))
    .map((e) => join(e.parentPath, e.name));

/** Each file with a private key, and the key. */
const privateKeys = (dir: string): string[] =>
  textFiles(dir).flatMap((file) => {
    const found = PRIVATE_KEY.exec(readFileSync(file, "utf8"));
    return found ? [`${relative(dir, file)}: ${found[1]}`] : [];
  });

describe("content keeps no GPS position or serial number", { tags: ["smoke"] }, () => {
  test("no content file has one", () => {
    expect(privateKeys("src/content")).toEqual([]);
  });

  test("the check finds each kind, in any of the content's formats", () => {
    const dir = tempDir({
      "a.yaml": "files:\n  - n: 1\n    GPSLatitude: 51.5\n",
      "b.json": '{ "serialNumber": "123" }\n',
      "c.md": "---\ntitle: A\nlon: -0.12\n---\n",
      "d.yaml": "- LensSerialNumber: 9\n",
      "media/ok.yaml": "place:\n  town: London\n  pin: [51.5, -0.12]\nlens: RF 24-105\n",
      "e.txt": "gps: not content\n",
    });
    expect(privateKeys(dir).toSorted()).toEqual([
      "a.yaml: GPSLatitude",
      "b.json: serialNumber",
      "c.md: lon",
      "d.yaml: LensSerialNumber",
    ]);
  });
});

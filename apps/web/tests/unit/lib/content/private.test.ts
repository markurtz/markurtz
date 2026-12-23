// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// No content file keeps a GPS position or a camera's serial number: a record's place is a town,
// with that town's own pin, never where a photo was taken, and the camera is its make and model.
// Content goes live with no release, so this check runs on every content change, at smoke.
// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { tempDir } from "@markurtz/testing/fs";

/**
 * A key that holds a GPS position or a serial number, at any depth of a YAML or JSON file or a
 * Markdown file's front matter. Words may name one freely: a page's words, and a post's prose
 * and code.
 */
const PRIVATE_KEY = /^(?:gps\w*|lat(?:itude)?|lon(?:gitude)?|lng|\w*serial\w*)$/i;

/** The first private key in parsed data. */
const privateKeyIn = (value: unknown): string | undefined => {
  if (Array.isArray(value)) return value.map(privateKeyIn).find(Boolean);
  if (value === null || typeof value !== "object") return undefined;
  for (const [key, v] of Object.entries(value)) {
    if (PRIVATE_KEY.test(key)) return key;
    const found = privateKeyIn(v);
    if (found) return found;
  }
  return undefined;
};

/** The files under a folder that hold text. */
const textFiles = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(ya?ml|json|mdx?)$/.test(e.name))
    .map((e) => join(e.parentPath, e.name));

/** The data a file holds: all of a YAML or JSON file, and a Markdown file's front matter only. */
const dataOf = (file: string): string => {
  const text = readFileSync(file, "utf8");
  if (!/\.mdx?$/.test(file)) return text;
  return /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1] ?? "";
};

/** Each file with a private key, and the key. */
const privateKeys = (dir: string): string[] =>
  textFiles(dir).flatMap((file) => {
    const found = privateKeyIn(parse(dataOf(file)));
    return found ? [`${relative(dir, file)}: ${found}`] : [];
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
      "posts/p/index.mdx":
        "---\ntitle: P\n---\n\nThe serial: port, at lat: 0.\n```yaml\ngps: 1\n```\n",
      "posts/q.md": "No front matter.\nserial: 1\n",
      "words/page.yaml": "summary: 'Set it like the serial: 9600 baud, at lat: 0'\n",
    });
    expect(privateKeys(dir).toSorted()).toEqual([
      "a.yaml: GPSLatitude",
      "b.json: serialNumber",
      "c.md: lon",
      "d.yaml: LensSerialNumber",
    ]);
  });
});

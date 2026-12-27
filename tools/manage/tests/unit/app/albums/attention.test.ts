// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The needs-attention counts kept beside the local settings: they outlast a restart, Dev's apart.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { attentionOf } from "../../../../src/app/albums/attention.ts";
import { tempFolder } from "../../../helpers/temp.ts";

let dir: string;
let local: string;
let file: string;

beforeEach(() => {
  dir = tempFolder("attention-");
  local = join(dir, "inner", "settings.yaml");
  file = join(dir, "inner", "attention.json");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("the needs-attention counts", { tags: ["sanity"] }, () => {
  test("are kept on disk as they change, and read back after a restart, Dev's apart", () => {
    const counts = attentionOf(local);
    expect([...counts.of(false)]).toEqual([]);
    counts.set(false, "studio/albums/antarctica", 3);
    counts.set(true, "studio/albums/antarctica", 1);
    counts.set(false, "studio/albums/iceland", 0);
    const written = readFileSync(file, "utf8");
    // The same count again writes nothing.
    rmSync(file);
    counts.set(false, "studio/albums/iceland", 0);
    expect(() => readFileSync(file, "utf8")).toThrow(/ENOENT/);
    writeFileSync(file, written);
    const again = attentionOf(local);
    expect([...again.of(false)]).toEqual([
      ["studio/albums/antarctica", 3],
      ["studio/albums/iceland", 0],
    ]);
    expect([...again.of(true)]).toEqual([["studio/albums/antarctica", 1]]);
  });

  test("a file changed by hand starts the counts again, keeping what still reads", () => {
    const counts = attentionOf(local);
    counts.set(false, "studio/albums/a", 1);
    writeFileSync(file, "{ not json");
    expect([...attentionOf(local).of(false)]).toEqual([]);
    writeFileSync(
      file,
      JSON.stringify({ prod: { "studio/albums/a": 2, b: -1, c: "many", d: 1.5 }, dev: "none" }),
    );
    const read = attentionOf(local);
    expect([...read.of(false)]).toEqual([["studio/albums/a", 2]]);
    expect([...read.of(true)]).toEqual([]);
    writeFileSync(file, "null");
    expect([...attentionOf(local).of(false)]).toEqual([]);
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The needs-attention counts kept beside the local settings: they outlast a restart, Dev's apart.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { attentionFile, attentionOf } from "../../../../src/app/albums/attention.ts";

let dir: string;
let local: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "attention-"));
  local = join(dir, "inner", "settings.yaml");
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
    const written = readFileSync(attentionFile(local), "utf8");
    // The same count again writes nothing.
    rmSync(attentionFile(local));
    counts.set(false, "studio/albums/iceland", 0);
    expect(() => readFileSync(attentionFile(local), "utf8")).toThrow(/ENOENT/);
    writeFileSync(attentionFile(local), written);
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
    writeFileSync(attentionFile(local), "{ not json");
    expect([...attentionOf(local).of(false)]).toEqual([]);
    writeFileSync(
      attentionFile(local),
      JSON.stringify({ prod: { "studio/albums/a": 2, b: -1, c: "many", d: 1.5 }, dev: "none" }),
    );
    const read = attentionOf(local);
    expect([...read.of(false)]).toEqual([["studio/albums/a", 2]]);
    expect([...read.of(true)]).toEqual([]);
    writeFileSync(attentionFile(local), "null");
    expect([...attentionOf(local).of(false)]).toEqual([]);
  });
});

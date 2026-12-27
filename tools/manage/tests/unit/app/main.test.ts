// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// How `manage` is started: what it refuses before anything starts. A launch that starts is the
// browser tests' (tests/e2e).
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";

const MAIN = resolve(import.meta.dirname, "../../../src/app/main.ts");

/** What starting the app with these flags prints, and how it ends. */
const started = (...flags: string[]): Promise<{ code: number; said: string }> =>
  new Promise((done) => {
    execFile(process.execPath, [MAIN, ...flags], (error, out, err) =>
      done({ code: Number(error?.code ?? 0), said: `${out}${err}` }),
    );
  });

describe("starting the app", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("refuses a flag it doesn't know, and a port that isn't one", async () => {
    const [sync, word, high] = await Promise.all([
      started("--sync"),
      started("--port", "web"),
      started("--port", "70000"),
    ]);
    expect(sync.code).toBe(1);
    expect(sync.said).toContain("Unknown option '--sync'");
    expect(word.code).toBe(1);
    expect(word.said).toContain('--port takes a port number, not "web"');
    expect(high.said).toContain('--port takes a port number, not "70000"');
  });
});

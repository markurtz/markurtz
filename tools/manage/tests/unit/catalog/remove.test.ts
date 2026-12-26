// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Taking a whole item away: nothing of it stays on this machine for a new item of the same
// address to take up.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  journalFile,
  journalFileEntry,
  logRun,
  readRecord,
  runLogFile,
} from "../../../src/catalog/records.ts";
import { removeItem } from "../../../src/catalog/remove.ts";
import { readTicked } from "../../../src/sync/ticked.ts";
import { imageEntry, putRecord, siteCopy } from "../../helpers/site.ts";
import { tick } from "../../helpers/sync.ts";

const PAPER = "professional/research/a-paper";
let site = "";

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MANAGE_SITE", site);
  vi.stubEnv("MANAGE_LOCAL", join(site, "local", "settings.yaml"));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("removing an item", { tags: ["sanity"] }, () => {
  test("its journal, run log and ticked list go with it, so a new item starts with none", async () => {
    putRecord(site, PAPER, { kind: "paper" });
    // A sync that stopped left a file in its journal; its runs and ticks are on this machine.
    journalFileEntry(PAPER, imageEntry(1) as Parameters<typeof journalFileEntry>[1]);
    logRun(PAPER, { at: "2026-01-01T00:00:00Z", command: "sync" });
    tick(PAPER, ["/f/a.pdf"]);
    expect(readRecord(PAPER)?.files).toHaveLength(1);
    expect((await removeItem(PAPER, { confirm: [PAPER] })).removed).toBe(true);
    expect(existsSync(journalFile(PAPER))).toBe(false);
    expect(existsSync(runLogFile(PAPER))).toBe(false);
    expect(readTicked(PAPER).ticked).toEqual([]);
    // A new item at the address has no file it never sent.
    putRecord(site, PAPER, { kind: "paper" });
    expect(readRecord(PAPER)?.files).toEqual([]);
  });
});

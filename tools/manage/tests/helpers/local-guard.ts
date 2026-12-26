// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What the tool keeps on this machine beside its settings (sync journals, run logs, ticked
// lists) goes to a folder of each test's own, never to tools/manage/.local: a test that names its
// own settings file (MANAGE_LOCAL) keeps them beside it instead.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";

/** A scratch folder and the settings file in it. */
const scratch = (): { dir: string; file: string } => {
  const dir = mkdtempSync(join(tmpdir(), "manage-local-"));
  return { dir, file: join(dir, "settings.yaml") };
};

/** Puts the settings file's name back as it was. */
const restore = (was: string | undefined): void => {
  if (was === undefined) delete process.env["MANAGE_LOCAL"];
  else process.env["MANAGE_LOCAL"] = was;
};

// The file's own: what its set-up code (a beforeAll) reads and writes, never the real folder.
let shared: { dir: string; file: string; was: string | undefined } | undefined;
// A test's own, and the name the test found when it started.
let own: { dir: string; was: string | undefined } | undefined;

beforeAll(() => {
  const was = process.env["MANAGE_LOCAL"];
  if (was !== undefined) return;
  shared = { ...scratch(), was };
  process.env["MANAGE_LOCAL"] = shared.file;
});

afterAll(() => {
  if (shared === undefined) return;
  restore(shared.was);
  rmSync(shared.dir, { recursive: true, force: true });
  shared = undefined;
});

beforeEach(() => {
  const was = process.env["MANAGE_LOCAL"];
  if (was !== undefined && was !== shared?.file) return;
  const made = scratch();
  own = { dir: made.dir, was };
  process.env["MANAGE_LOCAL"] = made.file;
});

// Whatever the test left there, the name goes back to what the test found.
afterEach(() => {
  if (own === undefined) return;
  restore(own.was);
  rmSync(own.dir, { recursive: true, force: true });
  own = undefined;
});

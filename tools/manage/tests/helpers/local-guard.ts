// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What the tool keeps on this machine beside its settings (sync journals, run logs, ticked
// lists) goes to a folder of each test's own, never to tools/manage/.local: a test that names its
// own settings file (MEDIA_LOCAL) keeps them beside it instead.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach } from "vitest";

let own: string | undefined;

beforeEach(() => {
  if (process.env["MEDIA_LOCAL"] !== undefined) return;
  own = mkdtempSync(join(tmpdir(), "manage-local-"));
  process.env["MEDIA_LOCAL"] = join(own, "settings.yaml");
});

afterEach(() => {
  if (own === undefined) return;
  if (process.env["MEDIA_LOCAL"] === join(own, "settings.yaml")) delete process.env["MEDIA_LOCAL"];
  rmSync(own, { recursive: true, force: true });
  own = undefined;
});

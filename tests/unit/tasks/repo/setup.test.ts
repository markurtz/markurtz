// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
// repo:setup --lock writes the tool lockfile only. The workflows keep SHA pins that Renovate
// updates, and gh-actions-lock would rewrite each pin to a tag, so it never runs here.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readIn } from "../../../helpers/fs";
import { runTask } from "../../../helpers/shell";

describe("repo:setup --lock", { tags: ["sanity"] }, () => {
  test("locks the tools, and leaves the workflows' pins alone", () => {
    const run = runTask(
      ".config/mise/tasks/repo/setup",
      { mise: {}, "gh-actions-lock": {} },
      { env: { usage_lock: "true" } },
    );
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "mise.log")).toBe("lock\n");
    expect(existsSync(join(run.dir, "gh-actions-lock.log"))).toBe(false);
  });
});

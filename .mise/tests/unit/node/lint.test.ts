// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// node:lint picks its files itself, in a real git repo with oxlint faked: a folder never brings
// in a file marked skip-checks, --changed holds with paths too, and a failing linter fails it.
import { describe, expect, test } from "vitest";
import { writeIn } from "@markurtz/testing/fs";
import { nodeTaskRepo as repo } from "../../helpers/node-task";

describe("node:lint", { tags: ["sanity"] }, () => {
  test("a folder brings in its scripts but not one marked skip-checks, nor a stylesheet", () => {
    const { run } = repo();
    const lint = run("lint", { usage_paths: "'src'" });
    expect(lint.code).toBe(0);
    expect(lint.ran).toBe("-c .config/oxlintrc.json --deny-warnings src/a.ts src/b.ts\n");
  });

  test("--changed holds with a path, and nothing picked runs no linter", () => {
    const { dir, run } = repo();
    expect(run("lint", { usage_changed: "true", usage_paths: "'src'" })).toMatchObject({
      code: 0,
      ran: "",
    });
    writeIn(dir, "src/a.ts", "export const a = 2;\n");
    writeIn(dir, "other.ts", "export const c = 1;\n");
    expect(run("lint", { usage_changed: "true", usage_paths: "'src'" }).ran).toBe(
      "-c .config/oxlintrc.json --deny-warnings src/a.ts\n",
    );
  });

  test("a failing linter fails the task", () => {
    const { dir, run } = repo();
    writeIn(dir, "bin/oxlint", "#!/bin/bash\nexit 1\n");
    expect(run("lint").code).toBe(1);
  });
});

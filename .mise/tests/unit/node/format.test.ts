// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// node:format picks its files itself, in a real git repo with oxfmt faked: a folder never brings
// in a file marked skip-checks, --changed holds with paths too, --check only reports, and with
// nothing of its types to do it runs no formatter.
import { describe, expect, test } from "vitest";
import { writeIn } from "@markurtz/testing/fs";
import { nodeTaskRepo as repo } from "../../helpers/node-task";

describe("node:format", { tags: ["sanity"] }, () => {
  test("a folder brings in its files but not one marked skip-checks", () => {
    const { run } = repo();
    const format = run("format", { usage_paths: "'src'" });
    expect(format.code).toBe(0);
    expect(format.out).toContain("-- node: oxfmt");
    expect(format.ran).toBe(
      "exec oxfmt -c .config/oxfmtrc.json --write src/a.ts src/b.ts src/site.css\n",
    );
  });

  test("with no paths it formats every file of its types, and --check only reports", () => {
    const { run } = repo();
    expect(run("format", { usage_check: "true" }).ran).toBe(
      "exec oxfmt -c .config/oxfmtrc.json --check src/a.ts src/b.ts src/site.css\n",
    );
  });

  test("--changed holds with a path: only the changed file under it", () => {
    const { dir, run } = repo();
    writeIn(dir, "src/b.ts", "export const b = 3;\n");
    writeIn(dir, "src/art/vendored.js", "var y\n");
    writeIn(dir, "other.ts", "export const c = 1;\n");
    expect(run("format", { usage_changed: "true", usage_paths: "'src'" }).ran).toBe(
      "exec oxfmt -c .config/oxfmtrc.json --write src/b.ts\n",
    );
  });

  test("runs no formatter when nothing of its types is picked", () => {
    const { run } = repo();
    expect(run("format", { usage_changed: "true" })).toMatchObject({ code: 0, ran: "" });
    expect(run("format", { usage_paths: "'src/art' 'README.md'" })).toMatchObject({
      code: 0,
      ran: "",
    });
  });
});

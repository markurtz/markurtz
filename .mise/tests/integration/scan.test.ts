// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The license scan over the packages that are really installed: it asks pnpm for each workspace
// package's runtime dependencies, so it needs node_modules and is no unit test.
// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { main } from "../../tasks/node/scan";
import { captureConsole } from "@markurtz/testing/console";

describe("the license scan on this repo", { tags: ["regression", "on_main"] }, () => {
  test("every workspace package's real runtime dependencies pass", () => {
    // The root has no runtime dependencies, so each package with some from outside the
    // workspace is scanned by name, as its own scan task does, and each must have had packages
    // to check. A package that needs only its neighbors brings nothing of its own.
    const named = execFileSync("git", ["ls-files", "*/package.json"], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean)
      .map(
        (f) =>
          JSON.parse(readFileSync(f, "utf8")) as {
            name: string;
            dependencies?: Record<string, string>;
          },
      )
      .filter((pkg) =>
        Object.values(pkg.dependencies ?? {}).some((range) => !range.startsWith("workspace:")),
      )
      .map((pkg) => pkg.name);
    expect(named).toEqual(expect.arrayContaining(["@markurtz/web", "@markurtz/api"]));
    for (const name of named) {
      const printed = captureConsole();
      expect({ name, code: main({ usage_filter: name }) }).toEqual({ name, code: 0 });
      expect(`${name} ${printed.log.at(-1)}`).toMatch(/checked [1-9]\d* runtime packages/);
    }
  });
});

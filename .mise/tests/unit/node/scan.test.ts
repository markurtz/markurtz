// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The license scan: a runtime dependency passes when its SPDX
// expression holds with only the allowed licenses true, or when it is a listed exception.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { ALLOWED, filterOf, main, problems, satisfies } from "../../../tasks/node/scan";
import { captureConsole } from "@markurtz/testing/console";

const allowed = fc.constantFrom("MIT", "Apache-2.0", "ISC", "BSD-3-Clause");
const refused = fc.constantFrom("GPL-3.0-only", "AGPL-3.0", "SSPL-1.0", "Proprietary");

const ok = (x: string): boolean => ALLOWED.has(x.toLowerCase());

describe("satisfies", { tags: ["sanity"] }, () => {
  test.each([
    ["MIT", true],
    ["mit", true],
    ["(MIT OR GPL-3.0)", true],
    ["MIT AND BSD-3-Clause", true],
    ["MIT AND GPL-3.0", false],
    ["Apache-2.0 WITH LLVM-exception", true],
    ["GPL-2.0 WITH Classpath-exception-2.0", false],
    ["(MIT", false],
    ["MIT)", false],
    ["MIT OR", false],
    ["", false],
    ["Apache-2.0 WITH", false],
  ])("%j is %s", (expression, want) => {
    expect(satisfies(expression)).toBe(want);
  });

  test("OR holds when either side is allowed, AND only when both are (fast-check)", () => {
    const id = fc.oneof(allowed, refused);
    fc.assert(
      fc.property(id, id, (a, b) => {
        expect(satisfies(`${a} OR ${b}`)).toBe(ok(a) || ok(b));
        expect(satisfies(`(${a} AND ${b})`)).toBe(ok(a) && ok(b));
      }),
    );
  });
});

describe("problems", { tags: ["sanity"] }, () => {
  test("names each package outside the allowlist, and lets a listed exception through", () => {
    expect(
      problems({
        MIT: [{ name: "a", versions: ["1.0.0"] }],
        "GPL-3.0": [{ name: "b", versions: ["2.0.0", "2.1.0"] }, { name: "c" }],
        "LGPL-3.0-or-later": [{ name: "@img/sharp-libvips-darwin-arm64", versions: ["1.0.0"] }],
      }),
    ).toEqual({
      checked: 4,
      messages: [
        'node:scan: b@2.0.0,2.1.0 uses "GPL-3.0", which is not on the allowlist',
        'node:scan: c@ uses "GPL-3.0", which is not on the allowlist',
      ],
    });
  });
});

describe("filterOf", { tags: ["sanity"] }, () => {
  test("limits the scan to one package when --filter names it", () => {
    expect(filterOf({ usage_filter: "@markurtz/api..." })).toEqual([
      "--filter",
      "@markurtz/api...",
    ]);
    expect(filterOf({ usage_filter: "" })).toEqual([]);
    expect(filterOf({})).toEqual([]);
  });
});

describe("main", { tags: ["regression"] }, () => {
  test("passes clean packages and counts them", () => {
    const printed = captureConsole();
    expect(main({}, () => JSON.stringify({ MIT: [{ name: "a" }] }))).toBe(0);
    expect(printed.log).toEqual(["-- node: checked 1 runtime packages (0 outside the allowlist)"]);
  });

  test("names the project it runs for", () => {
    const printed = captureConsole();
    expect(main({ TASK_BLOCK: "web" }, () => "")).toBe(0);
    expect(printed.log).toEqual(["-- web: checked 0 runtime packages (0 outside the allowlist)"]);
  });

  test("fails on a disallowed license, with a CI annotation in CI", () => {
    const printed = captureConsole();
    expect(main({ CI: "true" }, () => JSON.stringify({ "GPL-3.0": [{ name: "b" }] }))).toBe(1);
    expect(printed.error).toEqual([expect.stringMatching(/^error: node:scan: b@/)]);
    expect(printed.log[0]).toMatch(/^::error::node:scan: b@/);
  });

  test("skips when mise only asks for the usage, and reads no packages as none", () => {
    captureConsole();
    expect(main({ usage_settings: "true" }, () => "not json")).toBe(0);
    // Output that is no JSON fails with a line, not a stack trace.
    const printed = captureConsole();
    expect(main({}, () => "ERR_PNPM_NO_LOCKFILE")).toBe(1);
    expect(printed.error).toEqual([
      "error: pnpm licenses list printed no JSON, so no license was checked",
    ]);
    // A filter with nothing to check passes, and says so.
    expect(main({ usage_filter: "@markurtz/none" }, () => "")).toBe(0);
    expect(printed.log[0]).toBe(
      "warning: @markurtz/none has no runtime package to check; a wrong name reads the same",
    );
    expect(main({}, () => "")).toBe(0);
  });

  test("every workspace package's real runtime dependencies pass", { tags: ["on_main"] }, () => {
    // The root has no runtime dependencies, so each package with some is scanned by name, as
    // its own scan task does, and each must have had packages to check.
    const named = execFileSync("git", ["ls-files", "*/package.json"], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean)
      .map((f) => JSON.parse(readFileSync(f, "utf8")) as { name: string; dependencies?: object })
      .filter((pkg) => Object.keys(pkg.dependencies ?? {}).length > 0)
      .map((pkg) => pkg.name);
    expect(named).toEqual(expect.arrayContaining(["@markurtz/web", "@markurtz/api"]));
    for (const name of named) {
      const printed = captureConsole();
      expect({ name, code: main({ usage_filter: name }) }).toEqual({ name, code: 0 });
      expect(`${name} ${printed.log.at(-1)}`).toMatch(/checked [1-9]\d* runtime packages/);
    }
  });
});

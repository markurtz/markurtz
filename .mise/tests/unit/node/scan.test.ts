// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The license scan: a runtime dependency passes when its SPDX
// expression holds with only the allowed licenses true, or when it is a listed exception.
import { chmodSync } from "node:fs";
import { delimiter, join } from "node:path";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { main } from "../../../tasks/node/scan";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { readIn, tempDir } from "@markurtz/testing/fs";

const allowed = fc.constantFrom("MIT", "Apache-2.0", "ISC", "BSD-3-Clause");
const refused = fc.constantFrom("GPL-3.0-only", "AGPL-3.0", "SSPL-1.0", "Proprietary");

/** Whether an id is one of the allowed ones above. */
const ok = (x: string): boolean => ["MIT", "Apache-2.0", "ISC", "BSD-3-Clause"].includes(x);

/** The check on a license report: its exit code, and what it said of the refused packages. */
const scan = (report: object): { code: number; refused: string[]; said: string[] } => {
  const printed = captureConsole();
  const code = main({}, () => JSON.stringify(report));
  return { code, refused: printed.error, said: printed.log };
};

/** Whether a license expression passes: a package with it brings no message. */
const satisfies = (expression: string): boolean =>
  scan({ [expression]: [{ name: "a" }] }).code === 0;

describe("a license expression", { tags: ["sanity"] }, () => {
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
    // A bracket or an operator where a name belongs is a broken expression, whatever the
    // other side allows.
    ["MIT OR )", false],
    ["MIT OR OR", false],
    ["MIT OR and", false],
    ["MIT OR WITH", false],
    ["Apache-2.0 WITH OR", false],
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

describe("a refused package", { tags: ["sanity"] }, () => {
  test("names each package outside the allowlist, and lets a listed exception through", () => {
    expect(
      scan({
        MIT: [{ name: "a", versions: ["1.0.0"] }],
        "GPL-3.0": [{ name: "b", versions: ["2.0.0", "2.1.0"] }, { name: "c" }],
        "LGPL-3.0-or-later": [{ name: "@img/sharp-libvips-darwin-arm64", versions: ["1.0.0"] }],
      }),
    ).toEqual({
      code: 1,
      refused: [
        'error: node:scan: b@2.0.0,2.1.0 uses "GPL-3.0", which is not on the allowlist',
        'error: node:scan: c@ uses "GPL-3.0", which is not on the allowlist',
      ],
      said: ["-- node: checked 4 runtime packages (2 outside the allowlist)"],
    });
  });
});

describe("main", { tags: ["regression"] }, () => {
  test("passes clean packages and counts them", () => {
    const printed = captureConsole();
    expect(main({}, () => JSON.stringify({ MIT: [{ name: "a" }] }))).toBe(0);
    expect(printed.log).toEqual(["-- node: checked 1 runtime packages (0 outside the allowlist)"]);
  });

  test("asks pnpm for the runtime packages' licenses as JSON, of the package named", () => {
    const dir = tempDir({
      pnpm: `#!/bin/sh\necho "$*" > "$(dirname "$0")/asked"\necho '{"MIT":[{"name":"a"}]}'\n`,
    });
    chmodSync(join(dir, "pnpm"), 0o755);
    withEnv({ PATH: `${dir}${delimiter}${process.env["PATH"] ?? ""}` });
    const printed = captureConsole();
    expect(main({ ...process.env, usage_filter: "@markurtz/api" })).toBe(0);
    expect(readIn(dir, "asked")).toBe("--filter @markurtz/api licenses list --prod --json\n");
    expect(printed.log.at(-1)).toMatch(/checked 1 runtime packages/);
    // With no package named, or an empty name, the root package's own are asked for.
    expect(main({ ...process.env, usage_filter: "" })).toBe(0);
    expect(readIn(dir, "asked")).toBe("licenses list --prod --json\n");
    const { usage_filter: _, ...unnamed } = process.env;
    expect(main(unnamed)).toBe(0);
    expect(readIn(dir, "asked")).toBe("licenses list --prod --json\n");
  });

  test("names the project it runs for", () => {
    const printed = captureConsole();
    expect(main({ TASK_BLOCK: "web" }, () => "")).toBe(0);
    expect(printed.log).toEqual(["-- web: checked 0 runtime packages (0 outside the allowlist)"]);
    // A refused license names it too, so a scan of several projects says which brought it in.
    expect(main({ TASK_BLOCK: "web" }, () => JSON.stringify({ "GPL-3.0": [{ name: "b" }] }))).toBe(
      1,
    );
    expect(printed.error).toEqual([
      'error: web:scan: b@ uses "GPL-3.0", which is not on the allowlist',
    ]);
  });

  test("fails on a disallowed license, with a CI annotation in CI", () => {
    const printed = captureConsole();
    expect(main({ CI: "true" }, () => JSON.stringify({ "GPL-3.0": [{ name: "b" }] }))).toBe(1);
    expect(printed.error).toEqual([expect.stringMatching(/^error: node:scan: b@/)]);
    expect(printed.log[0]).toMatch(/^::error::node:scan: b@/);
  });

  test("skips a settings-only scan, and reads no packages as none", () => {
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
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The workflow scripts are JavaScript with JSDoc types, and the repo's type check (`mise run
// lint`, tsc over the root tsconfig.json) reads them: a script left out of it, or one that
// switches the check off, would be checked by nothing.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const SCRIPTS = ".github/scripts";

describe("the workflow scripts' types", { tags: ["smoke"] }, () => {
  test("the root type check includes every script, with JavaScript checked", () => {
    const config = readFileSync("tsconfig.json", "utf8");
    expect(config).toMatch(/^\s*"checkJs": true,$/m);
    expect(config).toMatch(/^\s*"\.github\/scripts\/\*\.mjs",$/m);
    // The pattern takes the folder's own files: a script in a folder below would be missed.
    const entries = readdirSync(SCRIPTS, { withFileTypes: true });
    expect(entries.filter((entry) => !entry.isFile() || !entry.name.endsWith(".mjs"))).toEqual([]);
  });

  test("no script switches its own check off", () => {
    const off = /@ts-nocheck|@ts-ignore|@ts-expect-error/;
    const scripts = readdirSync(SCRIPTS).filter((name) => name.endsWith(".mjs"));
    expect(scripts.length).toBeGreaterThan(10);
    expect(scripts.filter((name) => off.test(readFileSync(`${SCRIPTS}/${name}`, "utf8")))).toEqual(
      [],
    );
  });
});

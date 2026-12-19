// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every `vars.*` and `secrets.*` a workflow or action reads is listed in
// .github/SECRETS.md, so setting up the repo never misses one. The built-in GITHUB_TOKEN needs
// no entry.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { actions, workflows } from "../helpers/workflows";

const SECRETS = ".github/SECRETS.md";
const BUILT_IN = new Set(["GITHUB_TOKEN"]);

/** Every vars.X and secrets.X in a text. */
const readsOf = (text: string): string[] =>
  [...text.matchAll(/\b(?:vars|secrets)\.([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1] ?? "");

/** The names SECRETS.md's table lists. */
const documented = (text: string): Set<string> =>
  new Set([...text.matchAll(/^\| `([A-Z0-9_]+)` \|/gm)].map((m) => m[1] ?? ""));

describe("every variable and secret is documented", { tags: ["smoke"] }, () => {
  test("SECRETS.md lists each one the workflows read", () => {
    const listed = documented(readFileSync(SECRETS, "utf8"));
    const missing = [...workflows(), ...actions()].flatMap((f) =>
      [...new Set(readsOf(f.text))]
        .filter((name) => !BUILT_IN.has(name) && !listed.has(name))
        .map((name) => `${f.file}: ${name} is not in ${SECRETS}`),
    );
    expect(missing).toEqual([]);
  });
});

describe("readsOf and documented", { tags: ["sanity"] }, () => {
  test("finds variables and secrets in expressions", () => {
    expect(readsOf("x: ${{ vars.SITE_URL }} ${{ secrets.TOKEN }} ${{ github.token }}")).toEqual([
      "SITE_URL",
      "TOKEN",
    ]);
  });

  test("reads the names from the table's first column", () => {
    expect(documented("| Name | Kind |\n| `SITE_URL` | variable |\n")).toEqual(
      new Set(["SITE_URL"]),
    );
  });
});

describe("secrets: inherit passes on nothing but environment secrets", { tags: ["smoke"] }, () => {
  test("every secret lives in an environment, none in the repository", () => {
    // The `secrets: inherit` calls (each with a zizmor ignore) rely on this: a repository secret
    // would reach every workflow they call.
    const rows = [
      ...readFileSync(SECRETS, "utf8").matchAll(/^\| `([A-Z0-9_]+)` \| (\w+) \| ([^|]+) \|/gm),
    ];
    const secrets = rows.filter((m) => m[2] === "secret");
    expect(secrets.length).toBeGreaterThan(0);
    expect(
      secrets.filter((m) => !(m[3] ?? "").trim().startsWith("environment")).map((m) => m[1]),
    ).toEqual([]);
  });
});

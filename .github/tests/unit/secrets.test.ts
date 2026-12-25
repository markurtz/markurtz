// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every `vars.*` and `secrets.*` a workflow or action reads is listed in
// .github/SECRETS.md, so setting up the repo never misses one. The built-in GITHUB_TOKEN needs
// no entry. Each row's "Used by" names exactly the workflows that read it, so a row never goes
// stale and a workflow that starts reading a name is said.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { actions, uncommented, workflows } from "../helpers/workflows";

const SECRETS = ".github/SECRETS.md";
const BUILT_IN = new Set(["GITHUB_TOKEN"]);

/** Every vars.X and secrets.X a text reads; one named in a comment is no read. */
const readsOf = (text: string): string[] =>
  [...uncommented(text).matchAll(/\b(?:vars|secrets)\.([A-Za-z_][A-Za-z0-9_]*)/g)].map(
    (m) => m[1] ?? "",
  );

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

/** Each row's name with the workflow files its "Used by" cell names. */
const usedBy = (text: string): Map<string, string[]> =>
  new Map(
    [...text.matchAll(/^\| `([A-Z0-9_]+)` \|(?:[^|]*\|){3}([^|]*)\|/gm)].map((m) => [
      m[1] ?? "",
      [...(m[2] ?? "").matchAll(/\b([\w-]+\.yml)\b/g)].map((w) => w[1] ?? "").toSorted(),
    ]),
  );

describe("each row says which workflows read it", { tags: ["smoke"] }, () => {
  test("Used by names the workflows that read the name, all of them and no other", () => {
    const readers = new Map<string, Set<string>>();
    for (const f of workflows())
      for (const name of readsOf(f.text))
        readers.set(name, (readers.get(name) ?? new Set()).add(f.file.split("/").pop() ?? ""));
    const wrong = [...usedBy(readFileSync(SECRETS, "utf8"))].flatMap(([name, said]) => {
      const read = [...(readers.get(name) ?? [])].toSorted();
      if (!read.length) return [`${name}: no workflow reads it; remove its row`];
      return said.join(" ") === read.join(" ")
        ? []
        : [`${name}: Used by says ${said.join(", ") || "none"}; read by ${read.join(", ")}`];
    });
    expect(wrong).toEqual([]);
  });

  test("usedBy reads the fifth column's workflow files", () => {
    const row = "| `A_B` | variable | repository | no | workers.yml, main.yml: what for | how |\n";
    expect(usedBy(row)).toEqual(new Map([["A_B", ["main.yml", "workers.yml"]]]));
    expect(usedBy("| `C` | secret | environment `x` | no | nothing named | how |\n")).toEqual(
      new Map([["C", []]]),
    );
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

/** The NAME=value lines of an env file. */
const lines = (file: string): [string, string][] =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => /^[A-Z0-9_]+=/.test(line))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]);

describe("act's stand-ins for the variables", { tags: ["smoke"] }, () => {
  test("each is a documented variable, and an address keeps its trailing slash", () => {
    const vars = lines(".config/act/vars.env");
    const listed = documented(readFileSync(SECRETS, "utf8"));
    expect(vars.length).toBeGreaterThan(0);
    expect(vars.filter(([name]) => !listed.has(name)).map(([name]) => name)).toEqual([]);
    expect(
      vars.filter(([, value]) => value.startsWith("https://") && !value.endsWith("/")),
    ).toEqual([]);
  });

  test("no job act runs reads a secret, so none is listed and none of their switches is set", () => {
    expect(lines(".config/act/secrets.env")).toEqual([]);
    const set = new Set(lines(".config/act/vars.env").map(([name]) => name));
    expect(["SITE_WORKERS", "CLIENT_WORKERS", "INFRA"].filter((name) => set.has(name))).toEqual([]);
  });
});

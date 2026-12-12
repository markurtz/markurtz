// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Which folders may use which: what ships (src/, apps/, packages/) never imports a tool, a package
// never imports an app or the site, and a tool imports only packages. Tests may reach further.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";

/** Each workspace package's folder by name. */
const PACKAGES = new Map(
  execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "*/package.json"],
    {
      encoding: "utf8",
    },
  )
    .split("\n")
    .filter((f) => /^(apps|packages|tools)\//.test(f))
    .map((f) => [(JSON.parse(readFileSync(f, "utf8")) as { name: string }).name, dirname(f)]),
);

const SOURCES = execFileSync(
  "git",
  [
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
    "src",
    "apps/*/src",
    "packages/*/src",
    "tools/*/src",
  ],
  { encoding: "utf8" },
)
  .split("\n")
  .filter((f) => /\.([cm]?[jt]s|astro)$/.test(f));

/** The areas a folder's code may import from, besides its own. */
const MAY_USE: Readonly<Record<string, readonly string[]>> = {
  src: ["src", "packages"],
  apps: ["packages"],
  packages: ["packages"],
  tools: ["packages"],
};

/** The repo path an import names, or nothing for an npm or built-in module. */
const target = (file: string, spec: string): string | undefined => {
  if (spec.startsWith(".")) return join(dirname(file), spec);
  const name = spec.split("/").slice(0, 2).join("/");
  return PACKAGES.get(name);
};

/** A source's own folder: `apps/api`, or `src`. */
const homeOf = (file: string): string =>
  file.startsWith("src/") ? "src" : file.split("/").slice(0, 2).join("/");

/** The imports in a file that its folder may not make. */
const badImports = (file: string, text: string): string[] =>
  [...text.matchAll(/(?:from\s+|import\s*\(?\s*)["']([^"']+)["']/g)].flatMap(([, spec]) => {
    const to = target(file, spec as string);
    if (to === undefined || to === homeOf(file) || to.startsWith(`${homeOf(file)}/`)) return [];
    const area = to.split("/")[0] as string;
    const from = file.split("/")[0] as string;
    return MAY_USE[from]?.includes(area) ? [] : [spec as string];
  });

describe("imports between folders", { tags: ["sanity"] }, () => {
  test("the rule catches a tool in shipped code, and a tool that reaches into the site", () => {
    expect(badImports("src/lib/a.ts", 'import x from "@markurtz/media";')).toEqual([
      "@markurtz/media",
    ]);
    expect(badImports("tools/media/src/a.ts", 'import x from "../../../src/lib/b.ts";')).toEqual([
      "../../../src/lib/b.ts",
    ]);
    expect(
      badImports("apps/api/src/a.ts", 'import x from "@markurtz/media-contract/token";'),
    ).toEqual([]);
  });

  test("every source file keeps to it", () => {
    const bad = SOURCES.flatMap((f) =>
      badImports(f, readFileSync(f, "utf8")).map((spec) => `${f}: ${spec}`),
    );
    expect(bad).toEqual([]);
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Which folders may use which: what ships (apps/, packages/) never imports a tool, a package never
// imports an app, and a tool imports only packages, never the site. The one exception: the Site
// manager runs the client Worker's own code (apps/api, its fetch handler alone) to show a client
// gallery on the dev site as a client sees it. Tests may reach further.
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
    "apps/*/src",
    "packages/*/src",
    "tools/*/src",
  ],
  { encoding: "utf8" },
)
  .split("\n")
  .filter((f) => /\.([cm]?[jt]sx?|astro)$/.test(f));

/** The areas a folder's code may import from, besides its own. */
const MAY_USE: Readonly<Record<string, readonly string[]>> = {
  apps: ["packages"],
  packages: ["packages"],
  tools: ["packages"],
};

/** Single imports allowed across the rule, by the importing folder: each named for its reason. */
const EXCEPTIONS: Readonly<Record<string, readonly string[]>> = {
  "tools/manage": ["@markurtz/api"],
};

/** The repo path an import names, or nothing for an npm or built-in module. */
const target = (file: string, spec: string): string | undefined => {
  if (spec.startsWith(".")) return join(dirname(file), spec);
  const name = spec.split("/").slice(0, 2).join("/");
  return PACKAGES.get(name);
};

/** A source's own folder: `apps/api`. */
const homeOf = (file: string): string => file.split("/").slice(0, 2).join("/");

/** The imports in a file that its folder may not make. */
const badImports = (file: string, text: string): string[] =>
  [...text.matchAll(/(?:from\s+|import\s*\(?\s*)["']([^"']+)["']/g)].flatMap(([, spec]) => {
    const to = target(file, spec as string);
    if (to === undefined || to === homeOf(file) || to.startsWith(`${homeOf(file)}/`)) return [];
    if (EXCEPTIONS[homeOf(file)]?.includes(spec as string)) return [];
    const area = to.split("/")[0] as string;
    const from = file.split("/")[0] as string;
    return MAY_USE[from]?.includes(area) ? [] : [spec as string];
  });

describe("imports between folders", { tags: ["sanity"] }, () => {
  test("the rule catches a tool in shipped code, and a tool that reaches into the site", () => {
    expect(badImports("apps/web/src/lib/a.ts", 'import x from "@markurtz/manage";')).toEqual([
      "@markurtz/manage",
    ]);
    expect(
      badImports("tools/manage/src/page/a.tsx", 'import x from "../../../../apps/web/src/b.svg";'),
    ).toEqual(["../../../../apps/web/src/b.svg"]);
    expect(
      badImports("apps/api/src/a.ts", 'import x from "@markurtz/media-contract/token";'),
    ).toEqual([]);
    // The Site manager may run the client Worker, and nothing else of apps/; no other tool may.
    expect(badImports("tools/manage/src/a.ts", 'await import("@markurtz/api")')).toEqual([]);
    expect(badImports("tools/manage/src/a.ts", 'import x from "@markurtz/api/src/links";')).toEqual(
      ["@markurtz/api/src/links"],
    );
    expect(badImports("tools/other/src/a.ts", 'await import("@markurtz/api")')).toEqual([
      "@markurtz/api",
    ]);
  });

  test("every source file keeps to it", () => {
    const bad = SOURCES.flatMap((f) =>
      badImports(f, readFileSync(f, "utf8")).map((spec) => `${f}: ${spec}`),
    );
    expect(bad).toEqual([]);
  });

  test("what the site's code imports, and its search, are its runtime dependencies", () => {
    // The license scan reads runtime dependencies only, so a package the site is built from, or
    // one whose files reach visitors (the search), has to be listed there.
    const { dependencies } = JSON.parse(readFileSync("apps/web/package.json", "utf8")) as {
      dependencies: Record<string, string>;
    };
    const used = SOURCES.filter((f) => f.startsWith("apps/web/src/")).flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(/(?:from\s+|import\s*\(?\s*)["']([^"']+)["']/g)]
        .map(([, spec]) => spec as string)
        .filter(
          (spec) => /^(@[a-z\d-]+\/)?[a-z\d][\w.-]*(\/|$)/.test(spec) && !/^[a-z]+:/.test(spec),
        )
        .map((spec) =>
          spec
            .split("/")
            .slice(0, spec.startsWith("@") ? 2 : 1)
            .join("/"),
        ),
    );
    const missing = [...new Set([...used, "pagefind"])].filter((name) => !(name in dependencies));
    expect(missing).toEqual([]);
  });
});

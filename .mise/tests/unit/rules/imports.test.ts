// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Which folders may use which: what ships (apps/, packages/) never imports a tool, a package never
// imports an app, and a tool imports only packages, never the site. The one exception: the Site
// manager runs the client Worker's own code (apps/api, its fetch handler alone) to show a client
// gallery on the dev site as a client sees it. Tests may reach further. And what a Site manager
// file exports is what its other files use: a test never has an inner part of its own to call.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import { trackedFiles } from "../../helpers/tracked";

/** Each workspace package's folder by name. */
const PACKAGES = new Map(
  trackedFiles("*/package.json")
    .filter((f) => /^(apps|packages|tools)\/[^/]+\/package\.json$/.test(f))
    .map((f) => [(JSON.parse(readFileSync(f, "utf8")) as { name: string }).name, dirname(f)]),
);

const SOURCES = trackedFiles("apps/*/src/*", "packages/*/src/*", "tools/*/src/*").filter((f) =>
  /\.([cm]?[jt]sx?|astro)$/.test(f),
);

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
const target = (
  file: string,
  spec: string,
  packages: ReadonlyMap<string, string>,
): string | undefined => {
  if (spec.startsWith(".")) return join(dirname(file), spec);
  // A scoped package's name is its first two parts, any other's its first.
  const name = spec
    .split("/")
    .slice(0, spec.startsWith("@") ? 2 : 1)
    .join("/");
  return packages.get(name);
};

/** A source's own folder: `apps/api`. */
const homeOf = (file: string): string => file.split("/").slice(0, 2).join("/");

/** The imports in a file that its folder may not make. */
const badImports = (
  file: string,
  text: string,
  packages: ReadonlyMap<string, string> = PACKAGES,
): string[] =>
  [...text.matchAll(/(?:from\s+|import\s*\(?\s*)["']([^"']+)["']/g)].flatMap(([, spec]) => {
    const to = target(file, spec as string, packages);
    if (to === undefined || to === homeOf(file) || to.startsWith(`${homeOf(file)}/`)) return [];
    if (EXCEPTIONS[homeOf(file)]?.includes(spec as string)) return [];
    const area = to.split("/")[0] as string;
    const from = file.split("/")[0] as string;
    // The rule is between apps/, packages/ and tools/: the repo's own shared files (a policy
    // reader in .mise/lib/, a root config) are no project's.
    if (!(area in MAY_USE)) return [];
    return MAY_USE[from]?.includes(area) ? [] : [spec as string];
  });

/** Exported values used where no import statement shows it, each named for its reason. */
const USED_ELSEWHERE: Readonly<Record<string, string>> = {
  "tools/manage/src/nightly-link.ts nightlyLink": "a command's own work, run by its file",
  "tools/manage/src/old-data.ts oldData": "a command's own work, run by its file",
  "tools/manage/src/meta/timeline.ts readTrack": "called by the text of a worker",
  "tools/manage/src/site/panel/hold.ts holdReloads": "imported by a script the page is given",
};

/**
 * The values some source files export that none of them imports, by file and name: such a value is
 * an inner part, exported for a test or for nothing.
 */
const unusedExports = (sources: ReadonlyMap<string, string>): string[] => {
  const used = new Set(
    [...sources].flatMap(([file, text]) =>
      [
        ...text.matchAll(/(?:import|export)\s+[^;{"']*\{([^}]*)\}\s+from\s+["'](\.[^"']+)["']/g),
      ].flatMap(([, names, spec]) =>
        (names as string)
          .split(",")
          .map((n) => n.trim().replace(/^type\s+/, ""))
          .map((n) => `${join(dirname(file), spec as string)} ${n.split(/\s+as\s+/)[0]}`),
      ),
    ),
  );
  return [...sources].flatMap(([file, text]) =>
    [...text.matchAll(/^export (?:async )?(?:const|let|function\*?|class|enum) (\w+)/gm)]
      .map(([, name]) => `${file} ${name}`)
      .filter((key) => !used.has(key)),
  );
};

describe("what a file exports", { tags: ["sanity"] }, () => {
  test("the rule catches a value no other source file imports", () => {
    const sources = new Map([
      ["a/x.ts", "export const used = 1;\nexport const inner = 2;\nexport type T = 3;"],
      ["a/y.ts", 'import { type T, used as u } from "./x.ts";\nexport async function idle() {}'],
    ]);
    expect(unusedExports(sources)).toEqual(["a/x.ts inner", "a/y.ts idle"]);
  });

  test("the Site manager exports only what its own code uses, so its tests go through that", () => {
    const files = SOURCES.filter((f) => f.startsWith("tools/manage/src/"));
    expect(files.length).toBeGreaterThan(0);
    const unused = unusedExports(new Map(files.map((f) => [f, readFileSync(f, "utf8")])));
    // An export named here that is imported after all, or gone, comes off the list.
    expect(unused.toSorted()).toEqual(Object.keys(USED_ELSEWHERE).toSorted());
  });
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

  test("a file of the repo's own, outside every project, may be imported", () => {
    expect(
      badImports("packages/testing/src/a.ts", 'import x from "../../../.mise/lib/helper.ts";'),
    ).toEqual([]);
  });

  test("a package without a scope is found by its first part", () => {
    const packages = new Map([["plain", "tools/plain"]]);
    expect(badImports("apps/web/src/a.ts", 'import x from "plain/lib/y";', packages)).toEqual([
      "plain/lib/y",
    ]);
    expect(badImports("apps/web/src/a.ts", 'import x from "plainer";', packages)).toEqual([]);
  });

  test("every source file keeps to it", () => {
    for (const area of ["apps/", "packages/", "tools/"])
      expect(SOURCES.some((f) => f.startsWith(area))).toBe(true);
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

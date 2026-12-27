// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every path pattern in .github/filters.yml matches at least one tracked
// file. A pattern that matches nothing never marks its block changed, so that block's jobs
// silently stop running on pull requests. The site's block also covers every workspace package and
// every config file its tasks read, and the PR labels come from the same list, one label per
// block, each made by the repo's settings.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { matchesGlob } from "node:path";
import { describe, expect, test } from "vitest";
import { parse as parseToml } from "smol-toml";
import { parse } from "yaml";
import { syncLabels } from "../../scripts/pr-report.mjs";
import { fakeScript } from "../helpers/github-script";
import { jobSteps } from "../helpers/workflows";

const FILTERS = ".github/filters.yml";

/** Each block's patterns, with the `!` of an exclusion kept. */
const patternsOf = (text: string): [string, string][] =>
  Object.entries((parse(text) ?? {}) as Record<string, unknown>).flatMap(([block, list]) =>
    (Array.isArray(list) ? list : []).map((p) => [block, String(p)] as [string, string]),
  );

/** The patterns that match none of the files. Exclusions are left out: they may match nothing. */
const unmatched = (patterns: [string, string][], files: readonly string[]): string[] =>
  patterns
    .filter(([, p]) => !p.startsWith("!") && !files.some((f) => matchesGlob(f, p)))
    .map(([block, p]) => `${block}: ${p} matches no file`);

describe("change filters match files", { tags: ["smoke"] }, () => {
  test("every pattern in filters.yml matches a tracked file", () => {
    const files = execFileSync("git", ["ls-files"], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean);
    expect(unmatched(patternsOf(readFileSync(FILTERS, "utf8")), files)).toEqual([]);
  });
});

describe("unmatched", { tags: ["sanity"] }, () => {
  test("a pattern with a match passes; one with none fails; an exclusion is skipped", () => {
    const patterns = patternsOf("web:\n  - 'src/**'\n  - 'apps/**'\n  - '!src/x/**'\n");
    expect(unmatched(patterns, ["src/a.ts"])).toEqual(["web: apps/** matches no file"]);
  });
});

describe("the site block's paths", { tags: ["smoke"] }, () => {
  const filters = patternsOf(readFileSync(FILTERS, "utf8"));
  const web = filters.filter(([block]) => block === "web").map(([, p]) => p);
  const covered = (file: string): boolean => web.some((p) => matchesGlob(file, p));

  test("cover every workspace package and the config files the site's tasks read", () => {
    const packages = execFileSync("git", ["ls-files", "packages/*/package.json"], {
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean);
    expect(packages.length).toBeGreaterThan(0);
    expect(packages.filter((f) => !covered(f))).toEqual([]);
    expect(
      [".config/coverage.toml", "apps/web/lighthouserc.json", "apps/web/vitest.config.ts"].filter(
        (f) => !covered(f),
      ),
    ).toEqual([]);
  });

  test("a block that covers a package covers each workspace package it depends on", () => {
    const manifests = execFileSync("git", ["ls-files", "package.json", "*/package.json"], {
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean)
      .map((file) => {
        const manifest = JSON.parse(readFileSync(file, "utf8")) as {
          name: string;
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        const local = Object.entries({ ...manifest.dependencies, ...manifest.devDependencies })
          .filter(([, version]) => version.startsWith("workspace:"))
          .map(([name]) => name);
        return { file, name: manifest.name, local };
      });
    const blocks = [...new Set(filters.map(([block]) => block))].filter((b) => b !== "all");
    // Each block's patterns once; a package a block covers brings its own dependencies under
    // the rule too, so one a dependency needs is covered however far down it sits.
    const checked = blocks.flatMap((block) => {
      const own = filters.filter(([b]) => b === block).map(([, p]) => p);
      const covers = (file: string): boolean => own.some((p) => matchesGlob(file, p));
      // The root's manifest is the workspace's own, which the node toolchain watches.
      return manifests
        .filter((m) => m.file !== "package.json" && covers(m.file))
        .flatMap((m) =>
          m.local.map((name) => ({
            block,
            from: m.name,
            name,
            covered: covers(manifests.find((other) => other.name === name)?.file ?? name),
          })),
        );
    });
    for (const block of ["web", "api", "tests", "manage"])
      expect(checked.some((c) => c.block === block)).toBe(true);
    expect(
      checked
        .filter((c) => !c.covered)
        .map((c) => `${c.block}: ${c.from} depends on ${c.name}, which no path covers`),
    ).toEqual([]);
  });
});

describe("the block labels", { tags: ["smoke"] }, () => {
  const text = readFileSync(FILTERS, "utf8");
  const blocks = Object.keys((parse(text) ?? {}) as object).filter(
    (block) => block !== "all" && block !== "repo",
  );

  test("every block filter has a label the settings create, and no block label is left over", () => {
    const settings = parseToml(readFileSync(".github/settings.toml", "utf8")) as {
      labels: { name: string }[];
    };
    const made = settings.labels.map((label) => label.name).filter((n) => n.startsWith("block:"));
    expect(made.toSorted()).toEqual(blocks.map((b) => `block:${b}`).toSorted());
  });

  test("the report script reads the list as YAML does, and labels each block from its own paths", async () => {
    const patterns = parse(text) as Record<string, string[]>;
    const lists: Record<string, unknown[]> = {};
    const { api } = fakeScript({ lists });
    /** The labels a PR that changes one file gets. */
    const labels = async (filename: string): Promise<string[]> => {
      lists["pulls.listFiles"] = [{ filename }];
      return (await syncLabels(api, { number: 4, filters: text })).added;
    };
    const files = execFileSync("git", ["ls-files"], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean);
    // Every tracked file gets the labels Node's own glob gives it; dot folders, which Node's
    // glob leaves out of `**`, are checked apart.
    const node = (file: string): string[] =>
      blocks
        .filter((b) => (patterns[b] ?? []).some((p) => matchesGlob(file, p)))
        .map((b) => `block:${b}`);
    const plain = files.filter((file) => !/(^|\/)\./.test(file));
    expect(plain.length).toBeGreaterThan(500);
    const given = await Promise.all(plain.map(async (f) => (await labels(f)).join()));
    expect(plain.filter((f, i) => given[i] !== node(f).join())).toEqual([]);
    expect(await labels("apps/web/.mise/config.toml")).toContain("block:web");
    expect(await labels("README.md")).toEqual([]);
  });

  test("no workflow labels by another list", () => {
    expect(existsSync(".github/labeler.yml")).toBe(false);
    expect(jobSteps().filter((s) => s.uses?.startsWith("actions/labeler@"))).toEqual([]);
  });
});

describe("the content filters", { tags: ["smoke"] }, () => {
  test("every workflow's content pattern names content.mjs's folders, and they exist", async () => {
    const { CONTENT_PATHS, isContent } = await import("../../scripts/content.mjs");
    const names = CONTENT_PATHS.map((p: string) => p.slice("apps/web/src/".length));
    const pattern = `apps/web/src/${names.length === 1 ? names[0] : `{${names.join(",")}}`}/**`;
    // The lists a paths-filter step holds itself, as YAML; the block list is a file of its own.
    const inline = jobSteps()
      .filter((s) => s.uses?.startsWith("dorny/paths-filter@"))
      .filter((s) => String(s.with["filters"]).includes("\n"));
    expect(inline.map((s) => s.file).toSorted()).toEqual([
      ".github/workflows/ci.yml",
      ".github/workflows/pr.yml",
    ]);
    for (const step of inline) {
      const found = patternsOf(String(step.with["filters"]))
        .map(([, p]) => p.replace(/^!/, ""))
        .filter((p) => p.startsWith("apps/web/src/") && !isContent(p.replace(/\*\*$/, "x")));
      expect(found).toEqual([]);
      expect(patternsOf(String(step.with["filters"])).map(([, p]) => p)).toContain(pattern);
    }
    const files = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n");
    for (const dir of CONTENT_PATHS)
      expect(files.some((f) => f.startsWith(`${dir}/`) && isContent(f))).toBe(true);
    const matched = files.filter((f) => matchesGlob(f, pattern));
    expect(matched.length).toBeGreaterThan(0);
    expect(matched.every(isContent)).toBe(true);
  });
});

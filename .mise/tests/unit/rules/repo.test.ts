// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Rules over the repo's files, tracked or new: no agent instruction files, nothing
// that invites outside contributions, no citation of the build plans, no React package, no
// catalog version nothing uses, the map
// outlines' own license, what counts as generated or vendored, the dev container's ports,
// the Sunday link check covers the site's own address, and a coverage bar for every project.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { parse } from "smol-toml";
import { describe, expect, test } from "vitest";
import { parse as parseYaml } from "yaml";
import { projectsOf, readPolicy, REPO } from "@markurtz/testing/coverage";
import { trackedFiles } from "../../helpers/tracked";

const TRACKED = trackedFiles();

/** The files of `files` for which git reads `attribute` as true from .gitattributes. */
const marked = (attribute: string, files: readonly string[]): string[] =>
  execFileSync("git", ["check-attr", "-z", "--stdin", attribute], {
    encoding: "utf8",
    input: files.join("\0"),
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\0")
    .reduce<string[]>((found, value, at, all) => {
      if (at % 3 === 2 && value === "true") found.push(all[at - 2] as string);
      return found;
    }, []);

describe("the repo's files", { tags: ["smoke"] }, () => {
  test("no agent instruction file is tracked", () => {
    const agentFiles =
      /(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$|(^|\/)\.(claude|cursor|codex|gemini)\/|\.cursorrules$|copilot-instructions\.md$/i;
    expect(TRACKED.filter((f) => agentFiles.test(f))).toEqual([]);
  });

  test("no file invites outside contributions", () => {
    expect(TRACKED.filter((f) => /(^|\/)CONTRIBUTING(\.md)?$/i.test(f))).toEqual([]);
    const invites =
      /contributions (are )?welcome|pull requests (are )?welcome|feel free to (open|send) a (pr|pull request)/i;
    const docs = TRACKED.filter((f) => f.endsWith(".md") && !f.startsWith("tests/"));
    expect(docs.filter((f) => invites.test(readFileSync(f, "utf8")))).toEqual([]);
  });

  test("no content record holds a path on someone's machine", () => {
    // A media run records its command; a temp or home folder in it says nothing to a reader and
    // names the machine it ran on.
    const local = new RegExp(["/var/fold", "ers/|/private/var/|/tmp/|/Users/|/home/"].join(""));
    const records = TRACKED.filter(
      (f) => f.startsWith("apps/web/src/content/") && !f.endsWith(".md"),
    );
    expect(records.filter((f) => local.test(readFileSync(f, "utf8")))).toEqual([]);
  });

  test("no file cites the build plans, which live outside the repo", () => {
    // A decision id (N or R, a dash and two to four digits), or the plans' repository by name. Binary files and
    // the generated lockfile hold hashes and versions, not prose.
    const cite = new RegExp(String.raw`(?<![A-Za-z0-9-])[NR]-\d{2,4}(?!\d)|markurtz` + "-plans");
    const binary = /\.(png|jpe?g|webp|gif|ico|pdf|woff2?|mp4|zip)$|^pnpm-lock\.yaml$/;
    const cited = TRACKED.filter((f) => !binary.test(f) && cite.test(readFileSync(f, "utf8")));
    expect(cited).toEqual([]);
  });

  test("no React package is a dependency of the site, the API or a shared package", () => {
    // Only the local Site manager (tools/manage) is a React app; what ships to the public stays
    // React-free, and so does every package the site builds on.
    const manifests = TRACKED.filter((f) =>
      /^(package\.json|apps\/[^/]+\/package\.json|packages\/[^/]+\/package\.json)$/.test(f),
    );
    expect(manifests).toContain("apps/web/package.json");
    const react = manifests.flatMap((f) => {
      const pkg = JSON.parse(readFileSync(f, "utf8")) as Record<
        string,
        Record<string, string> | undefined
      >;
      const deps = Object.keys({ ...pkg["dependencies"], ...pkg["devDependencies"] });
      return deps
        .filter((d) => /(^|\/|-)react(-dom)?$|^@astrojs\/react$/.test(d))
        .map((d) => `${f}: ${d}`);
    });
    expect(react).toEqual([]);
  });

  test("the catalog lists only packages something depends on", () => {
    const { catalog } = parseYaml(readFileSync("pnpm-workspace.yaml", "utf8")) as {
      catalog: Record<string, string>;
    };
    const used = new Set(
      TRACKED.filter((f) => /(^|\/)package\.json$/.test(f)).flatMap((f) => {
        const { dependencies, devDependencies } = JSON.parse(readFileSync(f, "utf8")) as Record<
          string,
          Record<string, string> | undefined
        >;
        return Object.entries({ ...dependencies, ...devDependencies })
          .filter(([, version]) => version === "catalog:")
          .map(([name]) => name);
      }),
    );
    expect(used.size).toBeGreaterThan(0);
    expect(Object.keys(catalog).filter((name) => !used.has(name))).toEqual([]);
  });

  test("the map outlines are Natural Earth's, in the public domain, not the project's work", () => {
    const annotations = (
      parse(readFileSync("REUSE.toml", "utf8")) as {
        annotations: {
          path: string[];
          precedence: string;
          "SPDX-License-Identifier": string;
        }[];
      }
    ).annotations;
    const map = annotations.filter((a) => a.path.includes("apps/web/src/assets/map/**"));
    expect(map).toHaveLength(1);
    expect(map[0]).toMatchObject({
      precedence: "override",
      "SPDX-License-Identifier": "LicenseRef-PublicDomain",
    });
    expect(TRACKED).toContain("LICENSES/LicenseRef-PublicDomain.txt");
    expect(TRACKED.filter((f) => f.startsWith("apps/web/src/assets/map/")).length).toBeGreaterThan(
      0,
    );
    const notice = readFileSync("NOTICE", "utf8");
    expect(notice).toContain("Natural Earth");
    // Every license the notice names covers a work it lists.
    expect(notice).not.toMatch(/\bMIT\b/);
  });

  test("only a file a tool writes is marked generated, and each one is", () => {
    // A generated file says so in its first lines; a hand-written one marked generated would
    // collapse in every review.
    const says = /Generated (from|by) \S|Written by `mise run format`/;
    const generated = TRACKED.filter(
      (f) =>
        /\.(ts|css|md)$/.test(f) &&
        !/\.test\.ts$|(^|\/)generate\.ts$/.test(f) &&
        says.test(readFileSync(f, "utf8").split("\n").slice(0, 8).join("\n")),
    );
    const locks = /(^|\/)(pnpm-lock\.yaml|[^/]+\.lock)$|^\.mise\/locks\//;
    expect(generated.length).toBeGreaterThan(1);
    expect(marked("linguist-generated", TRACKED).filter((f) => !locks.test(f))).toEqual(generated);
  });

  test("the map outlines count as another project's data, not this one's code", () => {
    const outlines = TRACKED.filter((f) => /^apps\/web\/src\/assets\/map\/[^/]+\.json$/.test(f));
    expect(outlines.length).toBeGreaterThan(0);
    expect(marked("linguist-vendored", outlines)).toEqual(outlines);
  });

  test("the dev container forwards the ports the servers listen on, each with a name", () => {
    const container = JSON.parse(readFileSync(".devcontainer/devcontainer.json", "utf8")) as {
      forwardPorts?: number[];
      portsAttributes?: Record<string, { label?: string }>;
    };
    // The site's dev server and the Worker's, as `mise run serve` starts them.
    expect(container.forwardPorts).toEqual([4321, 8787]);
    for (const port of container.forwardPorts ?? [])
      expect({ port, label: container.portsAttributes?.[port]?.label }).toEqual({
        port,
        label: expect.stringMatching(/\S/),
      });
  });

  test("the link check excludes nothing on the site's own address", () => {
    const config = readFileSync(".config/lychee.toml", "utf8");
    const excludes = [
      ...(/^exclude = \[([\s\S]*?)^\]/m.exec(config)?.[1] ?? "").matchAll(/"([^"]+)"/g),
    ].map((m) => new RegExp((m[1] as string).replaceAll("\\\\", "\\")));
    expect(excludes.length).toBeGreaterThan(0);
    expect(
      excludes.filter(
        (r) => r.test("https://markurtz.com/") || r.test("https://markurtz.com/about/"),
      ),
    ).toEqual([]);
  });
});

describe("the coverage bars", { tags: ["sanity"] }, () => {
  test("the repo's file names every project with tests, and no other", () => {
    // A project's Vitest config reads its own section, so one with no section can't start, and
    // a section for a folder that is gone would be a bar nobody meets.
    const configs = trackedFiles("vitest.config.ts", "*/vitest.config.ts").map((file) =>
      dirname(file) === "." ? REPO : dirname(file),
    );
    const named = projectsOf(readFileSync(".config/coverage.toml", "utf8"));
    expect(named.toSorted()).toEqual(configs.toSorted());
    for (const project of named)
      expect(Object.keys(readPolicy(project).thresholds).toSorted()).toEqual([
        "branches",
        "functions",
        "lines",
        "statements",
      ]);
  });
});

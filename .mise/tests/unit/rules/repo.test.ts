// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Rules over the repo's tracked files: no agent instruction files, nothing
// that invites outside contributions, no citation of the build plans, no React package, and the
// Sunday link check covers the site's own address.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const TRACKED = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);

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

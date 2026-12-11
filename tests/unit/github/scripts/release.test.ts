// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The release script's steps, each run in a temp git repo: the next version from the commits,
// the CHANGELOG section a release writes, its notes, a backport from a release branch, the held
// guard, and the command line that release.yml calls.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import {
  backport,
  commits,
  held,
  heldFacts,
  lastTag,
  main,
  next,
  notes,
  prepare,
  section,
  splitChangelog,
} from "../../../../.github/scripts/release.mjs";
import { captureConsole } from "../../../helpers/console";
import { withEnv } from "../../../helpers/env";
import { readIn, tempRepo, writeIn } from "../../../helpers/fs";

/** A CHANGELOG with an [Unreleased] section and its link. */
const CHANGELOG = (unreleased = "", released = "", links = ""): string =>
  `# Changelog\n\nIntro.\n\n## [Unreleased]\n${unreleased}\n${released}[Unreleased]: https://github.com/o/r/compare/v0.1.0...HEAD\n${links}`;

const PACKAGE = `${JSON.stringify({ name: "x", version: "0.0.0" }, null, 2)}\n`;

/** Runs git in the current folder, as a test author. */
const git = (...args: string[]): string =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.test",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { encoding: "utf8" },
  ).trim();

/** Commits whatever is there, with a message. */
const commit = (message: string): void => {
  git("add", "-A");
  git("commit", "-q", "--allow-empty", "-m", message);
};

/** A temp repo with a CHANGELOG and package.json, committed once. */
const repo = (files: Record<string, string> = {}): string => {
  const dir = tempRepo({ "CHANGELOG.md": CHANGELOG(), "package.json": PACKAGE, ...files });
  commit("chore: start");
  return dir;
};

describe("lastTag and commits", { tags: ["sanity"] }, () => {
  test("no tag before the first release, then the newest v* tag", () => {
    repo();
    expect(lastTag()).toBe("");
    git("tag", "v0.1.0");
    git("tag", "other");
    expect(lastTag()).toBe("v0.1.0");
  });

  test("reads each Conventional Commit's type, breaking flag and subject, and skips releases", () => {
    repo();
    git("tag", "v0.1.0");
    commit("feat(web): a list");
    commit("fix!: a crash");
    commit("chore: tidy\n\nBREAKING CHANGE: drops x");
    commit("release: v0.2.0");
    commit("not conventional");
    expect(commits("v0.1.0")).toEqual([
      { type: "", breaking: false, subject: "not conventional" },
      { type: "chore", breaking: true, subject: "tidy" },
      { type: "fix", breaking: true, subject: "a crash" },
      { type: "feat", breaking: false, subject: "a list" },
    ]);
    expect(commits("").map((c) => c.subject)).toContain("start");
  });
});

describe("next", { tags: ["sanity"] }, () => {
  test("a forced version wins, and must be a version", () => {
    repo();
    expect(next(["--version", "1.0.0-rc.1"])).toBe("1.0.0-rc.1");
    expect(() => next(["--version", "one"])).toThrow("--version one is not X.Y.Z or X.Y.Z-pre");
  });

  test.each([
    [["fix: a"], [], "0.1.1"],
    [["feat: a"], [], "0.2.0"],
    [["feat!: a"], [], "0.2.0"],
    [["feat!: a"], ["--patch-only"], "0.1.1"],
    [["perf: a"], [], "0.1.1"],
    [["docs: a", "chore: b"], [], ""],
  ])("after v0.1.0, %j with %j gives %j", (messages, args, version) => {
    repo();
    git("tag", "v0.1.0");
    for (const m of messages) commit(m);
    expect(next(args)).toBe(version);
  });

  test("a breaking change from 1.0 bumps major; the first release counts from 0.0.0", () => {
    repo();
    expect(next([])).toBe("");
    commit("feat: first");
    expect(next([])).toBe("0.1.0");
    git("tag", "v1.2.3");
    commit("fix!: break");
    expect(next([])).toBe("2.0.0");
  });

  test("--version with nothing after it is ignored", () => {
    repo();
    git("tag", "v0.1.0");
    commit("fix: a");
    expect(next(["--version"])).toBe("0.1.1");
  });
});

describe("splitChangelog and section", { tags: ["sanity"] }, () => {
  test("split around [Unreleased], with or without released sections and links", () => {
    expect(splitChangelog("# C\n## [Unreleased]\n- a\n## [0.1.0] - d\n- b\n")).toEqual({
      head: "# C\n",
      body: "- a\n",
      tail: "## [0.1.0] - d\n- b\n",
    });
    expect(splitChangelog("## [Unreleased]\n- a\n")).toEqual({ head: "", body: "- a\n", tail: "" });
    expect(() => splitChangelog("# C\n")).toThrow("CHANGELOG.md has no ## [Unreleased] section");
  });

  test("a version's section ends at the next section or the links", () => {
    const text =
      "## [Unreleased]\n\n## [0.2.0] - d\n\n- two\n\n## [0.1.0] - d\n\n- one\n\n[0.1.0]: u\n";
    expect(section(text, "0.2.0")).toEqual({ header: "## [0.2.0] - d", body: "- two" });
    expect(section(text, "0.1.0").body).toBe("- one");
    expect(section("## [0.3.0] - d\n- three", "0.3.0").body).toBe("- three");
    expect(() => section(text, "9.9.9")).toThrow("CHANGELOG.md has no ## [9.9.9] section");
  });
});

describe("held facts", { tags: ["sanity"] }, () => {
  test("finds guesses, missing facts and held flags under content/ and src/, with lines", () => {
    repo({
      "content/a.yaml": "title: A\nyear: ⟦2019⟧\ntbd:\n  - year\nguessed: true\n",
      "src/b.ts": 'const s = "[confirm: when]";\n',
      "docs/c.md": "⟦not scanned⟧\n",
    });
    expect(heldFacts()).toEqual([
      "content/a.yaml:2: ⟦2019⟧",
      "content/a.yaml:3: tbd:",
      "content/a.yaml:5: guessed: true",
      "src/b.ts:1: [confirm: when]",
    ]);
    expect(() => held()).toThrow("4 held facts remain; fill or remove each before a release:\n");
  });

  test("skips templates, READMEs, ignored lines and files, binary files and files gone from disk", () => {
    repo({
      "content/_example/a.mdx": "⟦a⟧\n",
      "content/README.md": "| `⟦text⟧` | a guess |\n",
      "src/marks.ts": "const wrap = (v) => `⟦${v}⟧`; // held-guard: ignore\n",
      "src/held.ts": "// held-guard: ignore-file\nconst re = /⟦([^⟧]*)⟧/;\n",
      "src/bin.dat": "⟦x⟧\0",
      "src/gone.ts": "⟦x⟧\n",
    });
    execFileSync("rm", ["src/gone.ts"]);
    expect(heldFacts()).toEqual([]);
    expect(() => held()).not.toThrow();
  });

  test("passes on this repo's own tree, so the release job can open its pull request", () => {
    expect(heldFacts()).toEqual([]);
  });
});

describe("prepare", { tags: ["sanity"] }, () => {
  test("moves [Unreleased] under the version, links it to the last tag, and sets package.json", () => {
    const dir = repo({ "CHANGELOG.md": CHANGELOG("\n### Added\n\n- a list\n") });
    git("tag", "v0.1.0");
    withEnv({ GITHUB_REPOSITORY: "o/r" });
    prepare("0.2.0");
    const text = readIn(dir, "CHANGELOG.md");
    expect(text).toMatch(
      /## \[Unreleased\]\n\n## \[0\.2\.0\] - \d{4}-\d{2}-\d{2}\n\n### Added\n\n- a list\n\n/,
    );
    expect(text).toContain(
      "[Unreleased]: https://github.com/o/r/compare/v0.2.0...HEAD\n[0.2.0]: https://github.com/o/r/compare/v0.1.0...v0.2.0\n",
    );
    expect(JSON.parse(readIn(dir, "package.json"))).toEqual({ name: "x", version: "0.2.0" });
  });

  test("an empty [Unreleased] is written from the commits, breaking changes marked", () => {
    const dir = repo();
    withEnv({ GITHUB_REPOSITORY: undefined });
    commit("feat: a list");
    commit("fix!: a crash");
    commit("refactor: tidy");
    commit("docs: words");
    prepare("0.1.0");
    const text = readIn(dir, "CHANGELOG.md");
    expect(text).toContain(
      "### Added\n\n- a list\n\n### Changed\n\n- tidy\n\n### Fixed\n\n- **Breaking:** a crash\n\n",
    );
    expect(text).toContain("[0.1.0]: https://github.com/markurtz/markurtz/releases/tag/v0.1.0");
  });

  test("a breaking commit of another type is listed under Changed", () => {
    const dir = repo();
    commit("chore!: drop x");
    prepare("1.0.0");
    expect(readIn(dir, "CHANGELOG.md")).toContain("### Changed\n\n- **Breaking:** drop x\n");
  });

  test("needs a version, and stops while a held fact remains", () => {
    repo({ "content/a.yaml": "year: ⟦2019⟧\n" });
    expect(() => prepare(undefined)).toThrow("prepare needs a version, such as 1.2.3");
    expect(() => prepare("1.0.0")).toThrow("content/a.yaml:1: ⟦2019⟧");
  });
});

describe("notes and backport", { tags: ["sanity"] }, () => {
  test("notes prints a version's section", () => {
    repo({ "CHANGELOG.md": CHANGELOG("", "## [0.1.0] - 2026-01-01\n\n- one\n\n") });
    expect(notes("0.1.0")).toBe("- one");
  });

  test("backport copies a version's section and its link from another branch", () => {
    const dir = repo();
    git("checkout", "-qb", "release/v0.1");
    writeIn(
      dir,
      "CHANGELOG.md",
      CHANGELOG(
        "",
        "## [0.1.1] - 2026-01-02\n\n- Fixed a thing.\n\n",
        "[0x1x1]: https://example.test/decoy\n[0.1.1]: https://github.com/o/r/compare/v0.1.0...v0.1.1\n",
      ),
    );
    commit("release: v0.1.1");
    git("checkout", "-q", "-");
    backport("0.1.1", "release/v0.1");
    const text = readIn(dir, "CHANGELOG.md");
    expect(text).toContain("## [Unreleased]\n\n## [0.1.1] - 2026-01-02\n\n- Fixed a thing.\n\n");
    expect(text).toContain(
      "[Unreleased]: https://github.com/o/r/compare/v0.1.0...HEAD\n[0.1.1]: https://github.com/o/r/compare/v0.1.0...v0.1.1\n",
    );
    expect(text).not.toContain("decoy");
  });

  test("backport without a link line copies just the section", () => {
    const dir = repo();
    git("checkout", "-qb", "release/v0.1");
    writeIn(dir, "CHANGELOG.md", CHANGELOG("", "## [0.1.1] - 2026-01-02\n\n- Fixed.\n\n"));
    commit("release: v0.1.1");
    git("checkout", "-q", "-");
    backport("0.1.1", "release/v0.1");
    expect(readIn(dir, "CHANGELOG.md")).not.toContain("[0.1.1]:");
  });
});

describe("the command line", { tags: ["sanity"] }, () => {
  test("next, notes and held print their answers", () => {
    repo({ "CHANGELOG.md": CHANGELOG("", "## [0.1.0] - 2026-01-01\n\n- one\n\n") });
    commit("feat: a");
    const printed = captureConsole();
    main(["next"]);
    main(["notes", "0.1.0"]);
    main(["held"]);
    expect(printed.log).toEqual(["0.1.0", "- one", "No held facts remain."]);
  });

  test("prepare and backport write the CHANGELOG", () => {
    const dir = repo();
    commit("feat: a");
    main(["prepare", "0.1.0"]);
    expect(readIn(dir, "package.json")).toContain('"version": "0.1.0"');
    git("checkout", "-qb", "release/v0.1");
    writeIn(dir, "CHANGELOG.md", CHANGELOG("", "## [0.1.1] - d\n\n- b\n\n"));
    commit("release: v0.1.1");
    git("checkout", "-q", "-");
    main(["backport", "0.1.1", "release/v0.1"]);
    expect(readIn(dir, "CHANGELOG.md")).toContain("## [0.1.1] - d");
  });

  test("held fails with the list, and an unknown command shows the usage", () => {
    repo({ "src/a.ts": "⟦x⟧\n" });
    const printed = captureConsole();
    const before = process.exitCode;
    main(["held"]);
    expect(process.exitCode).toBe(1);
    main(["publish"]);
    expect(process.exitCode).toBe(2);
    process.exitCode = before;
    expect(printed.error[0]).toContain("src/a.ts:1: ⟦x⟧");
    expect(printed.error[1]).toMatch(/^usage: node \.github\/scripts\/release\.mjs next/);
  });
  test("runs its command line when node runs it as a script", async () => {
    const before = process.argv;
    process.argv = [
      process.execPath,
      resolve(".github/scripts/release.mjs"),
      "next",
      "--version",
      "9.9.9",
    ];
    onTestFinished(() => {
      process.argv = before;
    });
    const printed = captureConsole();
    vi.resetModules();
    await import("../../../../.github/scripts/release.mjs");
    expect(printed.log).toEqual(["9.9.9"]);
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The release script's steps, each run in a temp git repo: the next version from the commits,
// the CHANGELOG section a release writes, its notes, a backport from a release branch, the held
// guard, the pull request, publish and CHANGELOG steps against a local origin and a fake gh,
// and the command line that release.yml calls.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { describe, expect, test } from "vitest";
import { heldIn, main } from "../../../scripts/release.mjs";
import { main as checkChangelog } from "../../../../.mise/tasks/repo/lib/changelog";
import { asCommand } from "../../helpers/script";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { commitAll, gitIn, inDir, readIn, tempDir, tempRepo, writeIn } from "@markurtz/testing/fs";

/** A CHANGELOG with an [Unreleased] section and its link. */
const CHANGELOG = (unreleased = "", released = "", links = ""): string =>
  `# Changelog\n\nIntro.\n\n## [Unreleased]\n${unreleased}\n${released}[Unreleased]: https://github.com/o/r/compare/v0.1.0...HEAD\n${links}`;

const PACKAGE = `${JSON.stringify({ name: "x", version: "0.0.0" }, null, 2)}\n`;

/** Runs git in the current folder. */
const git = (...args: string[]): string => gitIn(process.cwd(), ...args);

/** Commits whatever is there, with a message. */
const commit = (message: string): void => void commitAll(process.cwd(), message);

/** A temp repo with a CHANGELOG and package.json, committed once. */
const repo = (files: Record<string, string> = {}): string => {
  const dir = tempRepo({ "CHANGELOG.md": CHANGELOG(), "package.json": PACKAGE, ...files });
  commit("chore: start");
  return dir;
};

/** What a command prints through the command line, as one text. A command that fails throws. */
const run = (...argv: string[]): string => {
  const printed = captureConsole();
  main(argv);
  return printed.log.join("\n");
};
const next = (args: string[] = []): string => run("next", ...args);
const notes = (version: string): string => run("notes", version);
const prepare = (version?: string): void =>
  main(version === undefined ? ["prepare"] : ["prepare", version]);
const backport = (version: string, ref: string): void => main(["backport", version, ref]);
/** Runs `open-release` and gives the version it wrote to the step's outputs, or "" with none. */
const openRelease = (base: string, forced = ""): string => {
  const file = process.env["GITHUB_OUTPUT"] ?? join(tempDir(), "output.txt");
  withEnv({ GITHUB_OUTPUT: file });
  main(["open-release", base, forced]);
  return existsSync(file) ? (/version=(.*)\n$/.exec(readFileSync(file, "utf8"))?.[1] ?? "") : "";
};
const publish = (version?: string, sha?: string): void =>
  main([
    "publish",
    ...(version === undefined ? [] : [version]),
    ...(sha === undefined ? [] : [sha]),
  ]);
const syncBack = (version: string, ref: string): void => main(["sync-back", version, ref]);

/** Whether `version` may be forced when `last` is the last release: only a later one may. */
const comesAfter = (version: string, last: string): boolean => {
  repo();
  git("tag", `v${last}`);
  try {
    return next(["--version", version]) === version;
  } catch (error) {
    if (!/does not come after|is already tagged/.test(String(error))) throw error;
    return false;
  }
};

/** What `held` answers: nothing when no held fact remains, or its message with the list. */
const heldMessage = (args: string[] = []): string => {
  const printed = captureConsole();
  const before = process.exitCode;
  main(["held", ...args]);
  const failed = process.exitCode === 1;
  process.exitCode = before;
  return failed ? printed.error.join("\n") : "";
};
/** The held facts `held` lists, one `<file>:<line>: <mark>` each. */
const heldFacts = ({ content = false } = {}): string[] =>
  heldMessage(content ? ["--content"] : [])
    .split("\n")
    .slice(1);
/** `held` as a call that throws its message, for the tests that expect the failure. */
const held = (options: { content?: boolean } = {}): void => {
  const message = heldMessage(options.content ? ["--content"] : []);
  if (message) throw new Error(message);
};

/** Whether `may-release` lets the actor through, with these owners in CODEOWNERS. */
const mayRelease = (actor: string, owners: string): boolean => {
  inDir(tempDir({ ".github/CODEOWNERS": owners }));
  captureConsole();
  const before = process.exitCode;
  main(["may-release", actor]);
  const allowed = process.exitCode !== 1;
  process.exitCode = before;
  return allowed;
};

describe("the last release and the commits since", { tags: ["sanity"] }, () => {
  test("no tag before the first release, then the newest v* tag", () => {
    repo();
    commit("fix: a");
    expect(next()).toBe("0.0.1");
    git("tag", "v0.1.0");
    git("tag", "other");
    commit("fix: b");
    expect(next()).toBe("0.1.1");
  });

  test("outside a git repository there is no last tag, and git says why nothing is next", () => {
    inDir(tempDir());
    withEnv({ GIT_CEILING_DIRECTORIES: "/" });
    expect(() => next(["--version", "1.0.0"])).toThrow("git tag --list v1.0.0");
  });

  test("the highest version HEAD holds: a release before its pre-release on the same commit", () => {
    repo();
    git("tag", "v0.3.0-rc.1");
    git("tag", "v0.3.0");
    commit("fix: a");
    expect(next()).toBe("0.3.1");
    git("tag", "v0.3.1-rc.1");
    commit("feat: b");
    expect(next()).toBe("0.3.1");
    // A newer tag on another branch is not HEAD's.
    git("checkout", "-q", "-b", "side", "v0.3.0");
    commit("feat: c");
    expect(next()).toBe("0.4.0");
  });

  test("only a version is a release: a tag such as vnext sorts first and is not one", () => {
    repo();
    git("tag", "vnext");
    git("tag", "v1.2");
    commit("fix: a");
    expect(next()).toBe("0.0.1");
    git("tag", "v0.3.0-rc.1");
    commit("fix: b");
    expect(next()).toBe("0.3.0");
  });

  test("only a BREAKING CHANGE footer breaks: not the words in a description or a code block", () => {
    repo();
    git("tag", "v1.0.0");
    const after = (body: string): string => {
      git("reset", "-q", "--hard", "v1.0.0");
      commit(`fix: a\n\n${body}`);
      return next();
    };
    const [BREAKS, FIXES] = ["2.0.0", "1.0.1"];
    expect(after("Body.\n\nBREAKING CHANGE: drops x")).toBe(BREAKS);
    expect(after("BREAKING-CHANGE: drops x\n\nCo-authored-by: A <a@b.c>")).toBe(BREAKS);
    expect(after("Body.\n\nRefs: #1\nBREAKING CHANGE: drops x\nand more")).toBe(BREAKS);
    const prose =
      "## Description\n\nBREAKING CHANGE: is how a footer is written.\n\n## Checklist\n\n- [x] done";
    expect(after(prose)).toBe(FIXES);
    expect(after("Body.\n\n```\nBREAKING CHANGE: sample\n```")).toBe(FIXES);
    expect(after("```\nx\n```\n\nBREAKING CHANGE: real")).toBe(BREAKS);
    expect(after("")).toBe(FIXES);
  });

  test("reads each Conventional Commit's type, breaking flag and subject, and skips releases", () => {
    const dir = repo();
    git("tag", "v1.0.0");
    commit("release: v1.1.0");
    commit("not conventional");
    expect(next()).toBe("");
    commit("fix(web): a crash");
    expect(next()).toBe("1.0.1");
    commit("feat(web): a list");
    expect(next()).toBe("1.1.0");
    commit("fix!: a break");
    expect(next()).toBe("2.0.0");
    prepare("2.0.0");
    const log = readIn(dir, "CHANGELOG.md");
    for (const subject of ["a crash", "a list", "a break"]) expect(log).toContain(subject);
    expect(log).not.toContain("v1.1.0");
    expect(log).not.toContain("not conventional");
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
    [["content: a", "content!: b", "content(web): c\n\nBREAKING CHANGE: d"], [], ""],
    [["content!: a", "fix: b"], [], "0.1.1"],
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

  test("a forced version must come after the last release here, and not be tagged already", () => {
    repo();
    git("tag", "v0.5.0");
    commit("fix: a");
    expect(() => next(["--version", "0.4.0"])).toThrow(
      "--version 0.4.0 does not come after v0.5.0, the last release here",
    );
    expect(() => next(["--version", "0.5.0"])).toThrow(
      "--version 0.5.0 does not come after v0.5.0, the last release here",
    );
    expect(() => next(["--version", "0.5.0-rc.1"])).toThrow("does not come after v0.5.0");
    expect(next(["--version", "0.5.1"])).toBe("0.5.1");
    // A release branch cut before a newer release: the newer tag is not behind it, but exists.
    git("checkout", "-qb", "release/v0.5");
    git("checkout", "-q", "-");
    commit("feat: b");
    git("tag", "v0.6.0");
    git("checkout", "-q", "release/v0.5");
    expect(next(["--version", "0.5.1"])).toBe("0.5.1");
    expect(() => next(["--version", "0.6.0"])).toThrow(
      "--version 0.6.0 is already tagged (v0.6.0)",
    );
  });

  test.each([
    ["0.5.1", "0.5.0", 1],
    ["0.5.0", "0.5.0", 0],
    ["0.5.9", "0.10.0", -1],
    ["1.0.0-rc.1", "1.0.0", -1],
    ["1.0.0-rc.10", "1.0.0-rc.9", 1],
    ["1.0.0-rc.1", "1.0.0-rc", 1],
    ["1.0.0-1", "1.0.0-rc", -1],
    ["1.0.0-beta", "1.0.0-alpha", 1],
  ])(
    "%s against %s compares with the sign of %i: only a later version may be forced",
    (a, b, sign) => {
      expect(comesAfter(a, b)).toBe(sign > 0);
      expect(comesAfter(b, a)).toBe(sign < 0);
    },
  );

  test("--version with nothing after it is ignored", () => {
    repo();
    git("tag", "v0.1.0");
    commit("fix: a");
    expect(next(["--version"])).toBe("0.1.1");
  });
});

describe("the changelog's sections", { tags: ["sanity"] }, () => {
  test("prepare splits around [Unreleased], with or without released sections and links", () => {
    const written = (changelog: string): string => {
      const dir = repo({ "CHANGELOG.md": changelog });
      prepare("0.2.0");
      return readIn(dir, "CHANGELOG.md").replace(/\d{4}-\d\d-\d\d/, "DATE");
    };
    const links =
      "[Unreleased]: https://github.com/markurtz/markurtz/compare/v0.2.0...HEAD\n[0.2.0]: https://github.com/markurtz/markurtz/releases/tag/v0.2.0\n";
    withEnv({ GITHUB_REPOSITORY: undefined });
    expect(written("# C\n## [Unreleased]\n- a\n## [0.1.0] - d\n- b\n")).toBe(
      `# C\n## [Unreleased]\n\n## [0.2.0] - DATE\n\n- a\n\n${links}## [0.1.0] - d\n- b\n`,
    );
    expect(written("## [Unreleased]\n- a\n")).toBe(
      `## [Unreleased]\n\n## [0.2.0] - DATE\n\n- a\n\n${links}`,
    );
    // A heading on the file's last line, with no newline after it, is read whole.
    expect(written("# Changelog\n\n## [Unreleased]")).toBe(
      `# Changelog\n\n## [Unreleased]\n\n## [0.2.0] - DATE\n\n${links}`,
    );
    repo({ "CHANGELOG.md": "# C\n" });
    expect(() => prepare("0.2.0")).toThrow("CHANGELOG.md has no ## [Unreleased] section");
  });

  test("a version's section ends at the next section or the links", () => {
    const text =
      "## [Unreleased]\n\n## [0.2.0] - d\n\n- two\n\n## [0.1.0] - d\n\n- one\n\n[0.1.0]: u\n";
    repo({ "CHANGELOG.md": text });
    expect(notes("0.2.0")).toBe("- two");
    expect(notes("0.1.0")).toBe("- one");
    expect(() => notes("9.9.9")).toThrow("CHANGELOG.md has no ## [9.9.9] section");
    repo({ "CHANGELOG.md": "## [0.3.0] - d\n- three" });
    expect(notes("0.3.0")).toBe("- three");
  });
});

describe("held facts", { tags: ["sanity"] }, () => {
  test("finds guesses, missing facts and held flags in src/'s code, with lines", () => {
    repo({
      "apps/web/src/content/a.yaml": "title: A\nyear: ⟦2019⟧\ntbd:\n  - year\nguessed: true\n",
      "apps/web/src/b.ts": 'const s = "[confirm: when]";\n',
      "apps/web/src/lib/c.ts": "// ⟦a guess⟧\n",
      "docs/c.md": "⟦not scanned⟧\n",
    });
    expect(heldFacts()).toEqual([
      "apps/web/src/b.ts:1: [confirm: when]",
      "apps/web/src/lib/c.ts:1: ⟦a guess⟧",
    ]);
    expect(() => held()).toThrow("2 held facts remain; fill or remove each before a release:\n");
  });

  test("with content, finds the content's instead: the deploy refuses those, not a release", () => {
    repo({
      "apps/web/src/content/a.yaml": "title: A\nyear: ⟦2019⟧\ntbd:\n  - year\nguessed: true\n",
      "apps/web/src/content/notes.txt": "[confirm: who]\n",
      "apps/web/src/b.ts": 'const s = "[confirm: when]";\n',
    });
    expect(heldFacts({ content: true })).toEqual([
      "apps/web/src/content/a.yaml:2: ⟦2019⟧",
      "apps/web/src/content/a.yaml:3: tbd:",
      "apps/web/src/content/a.yaml:5: guessed: true",
      "apps/web/src/content/notes.txt:1: [confirm: who]",
    ]);
    expect(() => held({ content: true })).toThrow(
      "4 held facts remain; fill or remove each before content goes live:\n",
    );
  });

  test("heldIn reads the files it is given from another root", () => {
    const dir = tempDir({
      "apps/web/src/content/a.md": "x\n⟦y⟧\n",
      "apps/web/src/content/_t.md": "⟦t⟧\n",
    });
    expect(
      heldIn(["apps/web/src/content/a.md", "apps/web/src/content/_t.md", "missing.md"], dir),
    ).toEqual(["apps/web/src/content/a.md:2: ⟦y⟧"]);
  });

  test("skips templates, READMEs, ignored lines and files, binary files and files gone from disk", () => {
    repo({
      "apps/web/src/content/blog/posts/_example/body.md": "⟦a⟧\n",
      "apps/web/src/content/README.md": "| `⟦text⟧` | a guess |\n",
      "apps/web/src/marks.ts": "const wrap = (v) => `⟦${v}⟧`; // held-guard: ignore\n",
      "apps/web/src/held.ts": "// held-guard: ignore-file\nconst re = /⟦([^⟧]*)⟧/;\n",
      "apps/web/src/bin.dat": "⟦x⟧\0",
      "apps/web/src/gone.ts": "⟦x⟧\n",
    });
    execFileSync("rm", ["apps/web/src/gone.ts"]);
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

  test.each([
    ["feat", "Added", "0.2.0"],
    ["fix", "Fixed", "0.1.1"],
    ["perf", "Changed", "0.1.1"],
    ["refactor", "Changed", "0.1.1"],
    ["revert", "Changed", "0.1.1"],
  ])("a %s commit is filed under %s, and makes a release", (type, heading, version) => {
    const dir = repo();
    git("tag", "v0.1.0");
    commit(`${type}: a thing`);
    expect(next()).toBe(version);
    prepare(version);
    expect(readIn(dir, "CHANGELOG.md")).toContain(`### ${heading}\n\n- a thing\n\n`);
  });

  test("with nothing to note, the version's section is empty and the file stays well formed", () => {
    const dir = repo();
    git("tag", "v0.1.0");
    commit("docs: words");
    withEnv({ GITHUB_REPOSITORY: "o/r" });
    prepare("0.1.1");
    const text = readIn(dir, "CHANGELOG.md");
    expect(text).toMatch(/## \[Unreleased\]\n\n## \[0\.1\.1\] - \d{4}-\d{2}-\d{2}\n\n(## |\[)/);
    expect(text).not.toContain("\n\n\n");
    expect(checkChangelog(join(dir, "CHANGELOG.md"))).toBe(0);
  });

  test("a CHANGELOG without its [Unreleased] link gets it back, and the version's link", () => {
    const dir = repo({ "CHANGELOG.md": "# Changelog\n\n## [Unreleased]\n\n### Added\n\n- a list" });
    git("tag", "v0.1.0");
    withEnv({ GITHUB_REPOSITORY: "o/r" });
    prepare("0.2.0");
    expect(readIn(dir, "CHANGELOG.md")).toMatch(
      /^# Changelog\n\n## \[Unreleased\]\n\n## \[0\.2\.0\] - [\d-]+\n\n### Added\n\n- a list\n\n\[Unreleased\]: https:\/\/github\.com\/o\/r\/compare\/v0\.2\.0\.\.\.HEAD\n\[0\.2\.0\]: https:\/\/github\.com\/o\/r\/compare\/v0\.1\.0\.\.\.v0\.2\.0\n$/,
    );
  });

  test("a heading on the file's last line, with no newline after it, is read whole", () => {
    repo({ "CHANGELOG.md": "## [Unreleased]\n\n## [0.1.0] - 2026-01-01" });
    expect(notes("0.1.0")).toBe("");
  });

  test("a breaking commit of another type is listed under Changed", () => {
    const dir = repo();
    commit("chore!: drop x");
    prepare("1.0.0");
    expect(readIn(dir, "CHANGELOG.md")).toContain("### Changed\n\n- **Breaking:** drop x\n");
  });

  test("needs a version, and stops while a held fact remains in code, not in content", () => {
    repo({ "apps/web/src/lib/a.ts": "// ⟦2019⟧\n" });
    expect(() => prepare(undefined)).toThrow("prepare needs a version, such as 1.2.3");
    expect(() => prepare("1.0.0")).toThrow("apps/web/src/lib/a.ts:1: ⟦2019⟧");
    git("rm", "-q", "apps/web/src/lib/a.ts");
    writeIn(".", "apps/web/src/content/a.yaml", "year: ⟦2019⟧\n");
    commit("content: a guess");
    expect(() => prepare("1.0.0")).not.toThrow();
  });

  test("content commits are listed under Content, oldest first, and never under the others", () => {
    const dir = repo();
    commit("content: add the Antarctica album");
    commit("feat: a list");
    commit("content!: fix a typo");
    prepare("0.1.0");
    const text = readIn(dir, "CHANGELOG.md");
    expect(text).toContain(
      "### Added\n\n- a list\n\n### Content\n\n- add the Antarctica album\n- fix a typo\n\n",
    );
    expect(text).not.toContain("Breaking");
  });

  test("a hand-written [Unreleased] gets the Content list below it, unless it has its own", () => {
    const dir = repo({ "CHANGELOG.md": CHANGELOG("\n### Added\n\n- by hand\n") });
    commit("content: a new talk");
    commit("feat: x");
    prepare("0.2.0");
    expect(readIn(dir, "CHANGELOG.md")).toContain(
      "### Added\n\n- by hand\n\n### Content\n\n- a new talk\n\n",
    );
    const own = repo({
      "CHANGELOG.md": CHANGELOG("\n### Added\n\n- by hand\n\n### Content\n\n- mine\n"),
    });
    commit("content: a new talk");
    prepare("0.2.0");
    expect(readIn(own, "CHANGELOG.md")).not.toContain("- a new talk");
  });

  test("no content commits, no Content section", () => {
    const dir = repo();
    commit("feat: x");
    prepare("0.2.0");
    expect(readIn(dir, "CHANGELOG.md")).not.toContain("### Content");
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

  /** Main after 0.6.0 shipped, and the release branch that then shipped a patch of 0.5. */
  const patched = (): string => {
    const dir = repo({
      "CHANGELOG.md": CHANGELOG(
        "\n- Waiting.\n",
        "## [0.6.0] - 2026-02-01\n\n- Six.\n\n## [0.5.0] - 2026-01-01\n\n- Five.\n\n## [0.4.0] - 2025-12-01\n\n- Four.\n\n",
        "[0.6.0]: https://github.com/o/r/compare/v0.5.0...v0.6.0\n[0.5.0]: https://github.com/o/r/compare/v0.4.0...v0.5.0\n[0.4.0]: https://github.com/o/r/releases/tag/v0.4.0\n",
      ),
    });
    git("checkout", "-qb", "release/v0.5");
    writeIn(
      dir,
      "CHANGELOG.md",
      CHANGELOG(
        "",
        "## [0.5.1] - 2026-02-10\n\n- Patched.\n\n## [0.5.0] - 2026-01-01\n\n- Five.\n\n",
        "[0.5.1]: https://github.com/o/r/compare/v0.5.0...v0.5.1\n[0.5.0]: https://github.com/o/r/compare/v0.4.0...v0.5.0\n",
      ),
    );
    commit("release: v0.5.1");
    git("checkout", "-q", "-");
    return dir;
  };
  const PATCHED = CHANGELOG(
    "\n- Waiting.\n",
    "## [0.6.0] - 2026-02-01\n\n- Six.\n\n## [0.5.1] - 2026-02-10\n\n- Patched.\n\n## [0.5.0] - 2026-01-01\n\n- Five.\n\n## [0.4.0] - 2025-12-01\n\n- Four.\n\n",
    "[0.6.0]: https://github.com/o/r/compare/v0.5.0...v0.6.0\n[0.5.1]: https://github.com/o/r/compare/v0.5.0...v0.5.1\n[0.5.0]: https://github.com/o/r/compare/v0.4.0...v0.5.0\n[0.4.0]: https://github.com/o/r/releases/tag/v0.4.0\n",
  );

  test("a patch on an older line lands below the newer release, and the CHANGELOG check passes", () => {
    const dir = patched();
    backport("0.5.1", "release/v0.5");
    expect(readIn(dir, "CHANGELOG.md")).toBe(PATCHED);
    expect(checkChangelog(join(dir, "CHANGELOG.md"))).toBe(0);
  });

  test("a backport run again, or over an older copy of the section, writes it once", () => {
    const dir = patched();
    backport("0.5.1", "release/v0.5");
    backport("0.5.1", "release/v0.5");
    expect(readIn(dir, "CHANGELOG.md")).toBe(PATCHED);
    writeIn(
      dir,
      "CHANGELOG.md",
      PATCHED.replace("- Patched.", "- An older wording.\n- Two lines."),
    );
    backport("0.5.1", "release/v0.5");
    expect(readIn(dir, "CHANGELOG.md")).toBe(PATCHED);
  });

  test("the oldest release of all goes below every other, above the links", () => {
    const dir = repo({
      "CHANGELOG.md": CHANGELOG("", "## [0.6.0] - 2026-02-01\n\n- Six.\n\n", "[0.6.0]: six\n"),
    });
    git("checkout", "-qb", "release/v0.5");
    writeIn(
      dir,
      "CHANGELOG.md",
      CHANGELOG("", "## [0.5.1] - 2026-02-10\n\n- Patched.\n\n", "[0.5.1]: five-one\n"),
    );
    commit("release: v0.5.1");
    git("checkout", "-q", "-");
    backport("0.5.1", "release/v0.5");
    expect(readIn(dir, "CHANGELOG.md")).toBe(
      CHANGELOG(
        "",
        "## [0.6.0] - 2026-02-01\n\n- Six.\n\n## [0.5.1] - 2026-02-10\n\n- Patched.\n\n",
        "[0.6.0]: six\n[0.5.1]: five-one\n",
      ),
    );
  });

  test("a CHANGELOG with no links at all takes the section, and a rerun writes it once", () => {
    const bare = "# Changelog\n\n## [Unreleased]\n\n";
    const dir = repo({ "CHANGELOG.md": bare });
    git("checkout", "-qb", "release/v0.1");
    writeIn(dir, "CHANGELOG.md", `${bare}## [0.1.1] - 2026-01-02\n\n- Fixed.\n`);
    commit("release: v0.1.1");
    git("checkout", "-q", "-");
    backport("0.1.1", "release/v0.1");
    const once = readIn(dir, "CHANGELOG.md");
    expect(once.match(/^## \[0\.1\.1\]/gm)).toHaveLength(1);
    expect(once).toContain("- Fixed.");
    // The section is the file's last, with no links after it to end it.
    writeIn(dir, "CHANGELOG.md", once.replace("- Fixed.", "- An older wording."));
    backport("0.1.1", "release/v0.1");
    expect(readIn(dir, "CHANGELOG.md")).toBe(once);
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
    repo({ "apps/web/src/a.ts": "⟦x⟧\n" });
    const printed = captureConsole();
    const before = process.exitCode;
    main(["held"]);
    expect(process.exitCode).toBe(1);
    main(["unknown"]);
    expect(process.exitCode).toBe(2);
    process.exitCode = before;
    expect(printed.error[0]).toContain("apps/web/src/a.ts:1: ⟦x⟧");
    expect(printed.error[1]).toMatch(/^usage: node \.github\/scripts\/release\.mjs next/);
  });
  test("runs its command line when node runs it as a script", async () => {
    const { log } = await asCommand("release.mjs", ["next", "--version", "9.9.9"]);
    expect(log).toEqual(["9.9.9"]);
  });
});

/** The calls a fake `gh` saw, one argument list each. */
const ghCalls = (dir: string): string[][] =>
  readIn(dir, "gh.log")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as string[]);

/**
 * A repo with an origin (a bare repo beside it, holding main) and a fake `gh` on the PATH that
 * logs its arguments and answers from `replies`: the first key that starts the joined arguments
 * wins; a reply of null exits 1.
 */
const releaseRepo = (
  replies: Record<string, string | null> = {},
  files: Record<string, string> = {},
): string => {
  const dir = repo(files);
  const bare = tempDir();
  execFileSync("git", ["init", "-q", "--bare", bare]);
  git("branch", "-M", "main");
  git("remote", "add", "origin", bare);
  git("push", "-q", "origin", "main");
  git("fetch", "-q", "origin");
  writeIn(
    dir,
    "bin/gh",
    [
      "#!/usr/bin/env node",
      'const fs = require("node:fs");',
      "const args = process.argv.slice(2);",
      `fs.appendFileSync(${JSON.stringify(join(dir, "gh.log"))}, JSON.stringify(args) + "\\n");`,
      `const replies = ${JSON.stringify(replies)};`,
      'const key = Object.keys(replies).find((k) => args.join(" ").startsWith(k));',
      "if (key !== undefined && replies[key] === null) process.exit(1);",
      'process.stdout.write(key === undefined ? "" : replies[key]);',
    ].join("\n"),
  );
  chmodSync(join(dir, "bin/gh"), 0o755);
  writeIn(dir, "gh.log", "");
  writeIn(dir, ".git/info/exclude", "bin/\ngh.log\nsummary.md\noutput.txt\n");
  withEnv({
    PATH: `${join(dir, "bin")}${delimiter}${process.env["PATH"] ?? ""}`,
    GH_TOKEN: "token-value",
    DRY_RUN: undefined,
    GITHUB_STEP_SUMMARY: join(dir, "summary.md"),
    GITHUB_OUTPUT: undefined,
    RUNNER_TEMP: dir,
    GIT_CONFIG_GLOBAL: join(dir, "bin/gh.log.none"),
  });
  return dir;
};

/** A branch's tip on origin, or "" when it has none. */
const remoteRef = (ref: string): string => git("ls-remote", "origin", ref).split(/\s/)[0] ?? "";

describe("who may release", { tags: ["sanity"] }, () => {
  test("only an exact owner of CHANGELOG.md may release, by its last CODEOWNERS line", () => {
    const owners = "* @all\n/CHANGELOG.md @old\n/CHANGELOG.md @alice @Bob # owners\n";
    expect(mayRelease("alice", owners)).toBe(true);
    expect(mayRelease("bob", owners)).toBe(true);
    expect(mayRelease("alice-ops", owners)).toBe(false);
    expect(mayRelease("ali", owners)).toBe(false);
    expect(mayRelease("old", owners)).toBe(false);
    expect(mayRelease("", owners)).toBe(false);
    expect(mayRelease("all", "* @all\n")).toBe(false);
    // A team is a name, not its members: its people are listed beside it.
    const team = "/CHANGELOG.md @org/release-managers\n";
    expect(mayRelease("alice", team)).toBe(false);
    expect(mayRelease("alice", "/CHANGELOG.md @org/release-managers @alice\n")).toBe(true);
  });
});

describe("next after a pre-release", { tags: ["sanity"] }, () => {
  test("releases the version the pre-release previewed", () => {
    repo();
    git("tag", "v0.3.0-rc.1");
    commit("fix: a");
    expect(next([])).toBe("0.3.0");
    commit("feat: b");
    expect(next([])).toBe("0.3.0");
  });
});

describe("openRelease", { tags: ["sanity"] }, () => {
  test("pushes the release branch, opens the PR and starts both required checks", () => {
    const dir = releaseRepo({ "pr create": "https://github.com/o/r/pull/7\n" });
    withEnv({ GITHUB_OUTPUT: join(dir, "output.txt") });
    commit("feat: a list");
    expect(openRelease("main")).toBe("0.1.0");
    expect(remoteRef("refs/heads/release-pr/main")).toBe(git("rev-parse", "HEAD"));
    expect(git("log", "-1", "--format=%s%n%an")).toBe("release: v0.1.0\ngithub-actions[bot]");
    // Every ref the script moved carries the bot's identity, so git never guessed one from the
    // host name (a lookup that stalls behind the runner's firewall).
    const moved = git("reflog", "--format=%gs %ge", "-n", "3").split("\n");
    expect(moved).toEqual([
      "commit: release: v0.1.0 41898282+github-actions[bot]@users.noreply.github.com",
      expect.stringMatching(
        /^checkout: moving from main to release-pr\/main 41898282\+github-actions/,
      ),
      expect.stringMatching(/ test@/i),
    ]);
    const calls = ghCalls(dir);
    expect(calls[1]?.slice(0, 7)).toEqual([
      "pr",
      "create",
      "--head",
      "release-pr/main",
      "--base",
      "main",
      "--title",
    ]);
    expect(calls[1]?.[9]).toContain("### Added\n\n- a list");
    expect(calls.slice(2)).toEqual([
      ["workflow", "run", "pr.yml", "--ref", "release-pr/main"],
      ["workflow", "run", "pr-hygiene.yml", "--ref", "release-pr/main", "-f", "pr=7"],
    ]);
    expect(readIn(dir, "summary.md")).toBe("- release PR #7: v0.1.0\n");
    expect(readIn(dir, "output.txt")).toBe("version=0.1.0\n");
  });

  test("edits the open PR, keeps its forced version from a CRLF body", () => {
    const dir = releaseRepo({
      "pr list": JSON.stringify({ number: 4, body: "x\r\n<!-- release-version: 2.0.0 -->\r\n" }),
    });
    commit("feat: a");
    expect(openRelease("main")).toBe("2.0.0");
    expect(ghCalls(dir)[1]?.slice(0, 5)).toEqual(["pr", "edit", "4", "--title", "release: v2.0.0"]);
    expect(ghCalls(dir)[1]?.[6]).toContain("<!-- release-version: 2.0.0 -->");
  });

  test("keeps a forced pre-release version from a body with plain line endings", () => {
    releaseRepo({
      "pr list": JSON.stringify({
        number: 4,
        body: "Notes\n\n<!-- release-version: 1.0.0-rc.1 -->\n",
      }),
    });
    commit("feat: a");
    expect(openRelease("main")).toBe("1.0.0-rc.1");
  });

  test("a release branch only takes patches", () => {
    releaseRepo();
    git("tag", "v2.0.0");
    commit("feat: c");
    expect(openRelease("release/v2.0")).toBe("2.0.1");
  });

  test("closes the open PR when there is nothing to release", () => {
    const dir = releaseRepo({ "pr list": JSON.stringify({ number: 4, body: "" }) });
    git("tag", "v0.1.0");
    commit("docs: words");
    const printed = captureConsole();
    expect(openRelease("main")).toBe("");
    expect(printed.log).toEqual(["Nothing to release since the last tag."]);
    expect(ghCalls(dir)[1]).toEqual([
      "pr",
      "close",
      "4",
      "--delete-branch",
      "--comment",
      "Nothing to release.",
    ]);
    expect(openRelease("main", "")).toBe("");
  });

  test("a dry run prints the PR and every write, and changes nothing outside", () => {
    const dir = releaseRepo();
    withEnv({ DRY_RUN: "true" });
    commit("fix: a crash");
    const printed = captureConsole();
    expect(openRelease("main")).toBe("0.0.1");
    expect(remoteRef("refs/heads/release-pr/main")).toBe("");
    expect(ghCalls(dir)).toEqual([
      [
        "pr",
        "list",
        "--head",
        "release-pr/main",
        "--base",
        "main",
        "--state",
        "open",
        "--json",
        "number,body",
        "--jq",
        "first // {}",
      ],
    ]);
    expect(printed.log[0]).toBe(
      "dry run, would run: git push --force origin HEAD:refs/heads/release-pr/main",
    );
    expect(printed.log[1]).toMatch(
      /^dry run, the release PR:\nrelease: v0\.0\.1\n\nMerging this releases v0\.0\.1/,
    );
    expect(printed.log.slice(2).map((l) => l.split(" ").slice(0, 7).join(" "))).toEqual([
      "dry run, would run: gh pr create",
      "dry run, would run: gh workflow run",
      "dry run, would run: gh workflow run",
    ]);
    expect(printed.log.at(-1)).toContain("-f pr=new");
  });

  test("notes longer than a pull request's description can hold are cut at a whole line, and say so", () => {
    releaseRepo();
    withEnv({ DRY_RUN: "true" });
    const lines = Array.from({ length: 900 }, (_, i) => `- change ${i}${" word".repeat(15)}`);
    writeIn(process.cwd(), "CHANGELOG.md", CHANGELOG(`\n### Fixed\n\n${lines.join("\n")}\n`));
    commit("fix: many things");
    const printed = captureConsole();
    expect(openRelease("main")).toBe("0.0.1");
    const body = (printed.log[1] as string).split("\n\n").slice(1).join("\n\n");
    // GitHub refuses a description over 65,536 characters.
    expect(body.length).toBeLessThan(65_536);
    expect(body.length).toBeGreaterThan(55_000);
    const kept = body.split("\n").filter((l) => l.startsWith("- change "));
    expect(kept.every((l) => lines.includes(l))).toBe(true);
    expect(kept.length).toBeLessThan(lines.length);
    expect(body).toMatch(
      /\n\nThese notes are cut here, .*CHANGELOG\.md in this pull request's files/,
    );
    // The CHANGELOG the PR carries has them whole.
    expect(readIn(process.cwd(), "CHANGELOG.md")).toContain(lines.at(-1) as string);
  });

  test("a dry run with nothing to release leaves the open PR open, and says what it would close", () => {
    const dir = releaseRepo({ "pr list": JSON.stringify({ number: 4, body: "" }) });
    withEnv({ DRY_RUN: "true" });
    git("tag", "v0.1.0");
    commit("docs: words");
    const printed = captureConsole();
    expect(openRelease("main")).toBe("");
    expect(ghCalls(dir).map((call) => call.slice(0, 2))).toEqual([["pr", "list"]]);
    expect(printed.log).toContain(
      "dry run, would run: gh pr close 4 --delete-branch --comment Nothing to release.",
    );
  });
});

describe("publish", { tags: ["sanity"] }, () => {
  test("tags the commit and creates the release, a pre-release marked", () => {
    const dir = releaseRepo(
      { "release view": null },
      { "CHANGELOG.md": CHANGELOG("", "## [1.0.0-rc.1] - d\n\n- one\n\n") },
    );
    const sha = git("rev-parse", "HEAD");
    publish("1.0.0-rc.1", sha);
    expect(remoteRef("refs/tags/v1.0.0-rc.1")).toBe(sha);
    expect(ghCalls(dir)[1]).toEqual([
      "release",
      "create",
      "v1.0.0-rc.1",
      "--verify-tag",
      "--title",
      "v1.0.0-rc.1",
      "--notes-file",
      join(dir, "notes-v1.0.0-rc.1.md"),
      "--prerelease",
    ]);
    expect(readIn(dir, "notes-v1.0.0-rc.1.md")).toBe("- one\n");
    expect(readIn(dir, "summary.md")).toBe("- released v1.0.0-rc.1\n");
  });

  test("a rerun keeps the tag and the release; a tag on another commit fails", () => {
    const dir = releaseRepo({}, { "CHANGELOG.md": CHANGELOG("", "## [1.0.0] - d\n\n- one\n\n") });
    const sha = git("rev-parse", "HEAD");
    git("push", "-q", "origin", `${sha}:refs/tags/v1.0.0`);
    const printed = captureConsole();
    publish("1.0.0", sha);
    expect(printed.log).toEqual([
      `v1.0.0 already tags ${sha}.`,
      "The v1.0.0 release already exists.",
    ]);
    expect(ghCalls(dir)).toEqual([["release", "view", "v1.0.0", "--json", "tagName"]]);
    commit("fix: later");
    expect(() => publish("1.0.0", git("rev-parse", "HEAD"))).toThrow(
      `v1.0.0 already tags ${sha}, not`,
    );
    expect(() => publish("one", sha)).toThrow("publish needs a version and a commit");
    expect(() => publish("1.0.0", "")).toThrow("publish needs a version and a commit");
  });

  test("a rerun keeps an annotated tag, which has an object of its own, on the same commit", () => {
    releaseRepo({}, { "CHANGELOG.md": CHANGELOG("", "## [1.0.0] - d\n\n- one\n\n") });
    const sha = git("rev-parse", "HEAD");
    git("tag", "-a", "v1.0.0", "-m", "the release");
    git("push", "-q", "origin", "refs/tags/v1.0.0");
    expect(remoteRef("refs/tags/v1.0.0")).not.toBe(sha);
    const printed = captureConsole();
    publish("1.0.0", sha);
    expect(printed.log[0]).toBe(`v1.0.0 already tags ${sha}.`);
  });

  test("a dry run prints the tag and notes, and pushes nothing", () => {
    releaseRepo(
      { "release view": null },
      { "CHANGELOG.md": CHANGELOG("", "## [1.0.0] - d\n\n- one\n\n") },
    );
    withEnv({ DRY_RUN: "true", RUNNER_TEMP: undefined });
    const sha = git("rev-parse", "HEAD");
    const printed = captureConsole();
    publish("1.0.0", sha);
    expect(remoteRef("refs/tags/v1.0.0")).toBe("");
    expect(printed.log[0]).toBe(`dry run, would run: git push origin ${sha}:refs/tags/v1.0.0`);
    expect(printed.log[1]).toBe(`dry run, the release v1.0.0 at ${sha}:\n\n- one`);
    expect(printed.log[2]).toMatch(/^dry run, would run: gh release create v1\.0\.0 --verify-tag/);
  });
});

/** A repo whose origin has a release branch that shipped 0.1.1. */
const shipped = (replies: Record<string, string | null>): string => {
  const dir = releaseRepo(replies);
  git("checkout", "-qb", "release/v0.1");
  writeIn(dir, "CHANGELOG.md", CHANGELOG("", "## [0.1.1] - 2026-01-02\n\n- Fixed.\n\n"));
  commit("release: v0.1.1");
  git("push", "-q", "origin", "release/v0.1");
  git("fetch", "-q", "origin");
  return dir;
};

describe("syncBack", { tags: ["sanity"] }, () => {
  test("opens the PR to main with a title the hygiene check accepts, and starts both checks", () => {
    const dir = shipped({ "pr create": "https://github.com/o/r/pull/9\n" });
    syncBack("0.1.1", "release/v0.1");
    expect(remoteRef("refs/heads/release-sync/v0.1.1")).toBe(git("rev-parse", "HEAD"));
    expect(readIn(dir, "CHANGELOG.md")).toContain(
      "## [Unreleased]\n\n## [0.1.1] - 2026-01-02\n\n- Fixed.\n",
    );
    const calls = ghCalls(dir);
    expect(calls[1]?.slice(0, 8)).toEqual([
      "pr",
      "create",
      "--head",
      "release-sync/v0.1.1",
      "--base",
      "main",
      "--title",
      "docs(release): add v0.1.1 to the CHANGELOG",
    ]);
    expect(calls.slice(2)).toEqual([
      ["workflow", "run", "pr.yml", "--ref", "release-sync/v0.1.1"],
      ["workflow", "run", "pr-hygiene.yml", "--ref", "release-sync/v0.1.1", "-f", "pr=9"],
    ]);
  });

  test("a rerun after the pull request merged carries nothing, and opens no second one", () => {
    const printed = captureConsole();
    const dir = shipped({ "pr create": "https://github.com/o/r/pull/9\n" });
    // Main as the merged pull request left it.
    git("switch", "-q", "main");
    backport("0.1.1", "origin/release/v0.1");
    const merged = readIn(dir, "CHANGELOG.md");
    commit("docs(release): add v0.1.1 to the CHANGELOG");
    git("push", "-q", "origin", "main");
    git("fetch", "-q", "origin");
    syncBack("0.1.1", "release/v0.1");
    expect(readIn(dir, "CHANGELOG.md")).toBe(merged);
    expect(merged.match(/^## \[0\.1\.1\]/gm)).toHaveLength(1);
    expect(printed.log).toContain("main's CHANGELOG.md already has v0.1.1: nothing to carry back.");
    expect(ghCalls(dir)).toEqual([]);
    expect(remoteRef("refs/heads/release-sync/v0.1.1")).toBe("");
  });

  test("a dry run pushes no branch and opens no pull request", () => {
    const dir = shipped({});
    withEnv({ DRY_RUN: "true" });
    const printed = captureConsole();
    syncBack("0.1.1", "release/v0.1");
    expect(remoteRef("refs/heads/release-sync/v0.1.1")).toBe("");
    expect(ghCalls(dir).map((call) => call.slice(0, 2))).toEqual([["pr", "list"]]);
    expect(printed.log.filter((line) => line.startsWith("dry run, would run: ")).length).toBe(4);
    expect(printed.log.join("\n")).toContain("gh pr create --head release-sync/v0.1.1");
  });

  test("a rerun edits the open PR instead of failing", () => {
    const dir = shipped({ "pr list": JSON.stringify({ number: 3 }) });
    syncBack("0.1.1", "release/v0.1");
    expect(ghCalls(dir)[1]?.slice(0, 3)).toEqual(["pr", "edit", "3"]);
  });
});

describe("the release commands on the command line", { tags: ["sanity"] }, () => {
  test("open-release, publish, sync-back and may-release run their steps", () => {
    const dir = releaseRepo({
      "pr create": "https://github.com/o/r/pull/2\n",
      "release view": null,
    });
    commit("feat: a");
    main(["open-release", "main"]);
    main(["publish", "0.1.0", git("rev-parse", "HEAD")]);
    expect(remoteRef("refs/tags/v0.1.0")).not.toBe("");
    git("checkout", "-q", "main");
    git("checkout", "-qb", "release/v0.1");
    writeIn(dir, "CHANGELOG.md", CHANGELOG("", "## [0.1.1] - d\n\n- b\n\n"));
    commit("release: v0.1.1");
    git("push", "-q", "origin", "release/v0.1");
    git("fetch", "-q", "origin");
    main(["sync-back", "0.1.1", "release/v0.1"]);
    expect(remoteRef("refs/heads/release-sync/v0.1.1")).not.toBe("");
    writeIn(dir, ".github/CODEOWNERS", "/CHANGELOG.md @alice\n");
    const printed = captureConsole();
    const before = process.exitCode;
    main(["may-release", "alice"]);
    expect(process.exitCode).toBe(before);
    main(["may-release", "alice-ops"]);
    expect(process.exitCode).toBe(1);
    process.exitCode = before;
    expect(printed.error).toEqual([
      "alice-ops does not own CHANGELOG.md in .github/CODEOWNERS, so may not cut or force a release",
    ]);
  });
});

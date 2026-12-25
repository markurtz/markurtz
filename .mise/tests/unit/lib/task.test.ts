// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The shared task helpers under macOS's Bash 3.2: a path that is a mistyped flag or doesn't exist
// stops the task before it checks nothing, and --changed run from a project's folder lists that
// project's own changes, by their path from there, and nothing outside it; the Playwright helpers
// pick a level's browsers, tags and projects.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { tempDir, writeIn } from "@markurtz/testing/fs";

const BASH = existsSync("/bin/bash") ? "/bin/bash" : "bash";
/** A task that sources the helpers, then prints the files it would work on. */
const PROBE = [
  "set -euo pipefail",
  'source "$HELPERS"',
  'if [ -n "${PROBE_ANY:-}" ]; then if any_changed; then echo yes; else echo no; fi; exit 0; fi',
  'if [ -n "${PROBE_PATHS:-}" ]; then echo "$OUTSIDE" ${PATHS[@]+"${PATHS[@]}"}; exit 0; fi',
  'if [ -n "${PROBE_PW:-}" ]; then test_level; playwright_browsers; playwright_install "${BROWSERS[@]}"; playwright_run "${BROWSERS[@]}" phone; exit "$STATUS"; fi',
  'if [ -n "${PROBE_LIST:-}" ]; then if vitest_listed "tag" --project e2e; then echo "listed: $LISTED"; else echo "failed: $LISTED"; fi; exit 0; fi',
  'if [ -n "${PROBE_STEP:-}" ]; then step_files "$PROBE_STEP" "$PROBE_PATTERN" echo ran; echo "helpers: $HELPER_SOURCES"; exit "$STATUS"; fi',
  "select_files '\\.md$'",
  'printf "%s\\n" ${FILES[@]+"${FILES[@]}"}',
].join("\n");

/** A git repo with a project folder, both holding a README.md, everything committed. */
const projectRepo = () => {
  const dir = tempDir({
    "README.md": "root\n",
    "packages/tokens/README.md": "tokens\n",
    "packages/tokens/notes.md": "notes\n",
    "packages/tokens/two words.md": "spaced\n",
    "packages/tokens/skipped.md": "skipped\n",
    "packages/icons/README.md": "icons\n",
    ".gitattributes": "packages/tokens/skipped.md skip-checks\n",
    "probe.sh": PROBE,
  });
  copyFileSync(".mise/lib/task.sh", join(dir, "task.sh"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "start");
  /** Runs the probe from a folder inside the repo, with mise's usage values. */
  const probe = (cwd: string, env: Record<string, string> = {}) => {
    const run = spawnSync(BASH, [join(dir, "probe.sh")], {
      cwd: join(dir, cwd),
      encoding: "utf8",
      env: {
        PATH: process.env["PATH"] ?? "",
        HOME: dir,
        MISE_TASK_NAME: "tokens:lint",
        HELPERS: join(dir, "task.sh"),
        ...env,
      },
    });
    return { code: run.status, out: run.stdout, err: run.stderr };
  };
  return { dir, probe };
};

describe("task.sh step_files", { tags: ["sanity"] }, () => {
  test("runs the step with the files the pattern selects, and nothing when it selects none", () => {
    const { dir, probe } = projectRepo();
    const some = probe("packages/icons", { PROBE_STEP: "markdown", PROBE_PATTERN: "\\.md$" });
    expect(some.out.split("\n").slice(0, 2)).toEqual(["-- tokens: markdown", "ran README.md"]);
    const none = probe(".", { PROBE_STEP: "toml", PROBE_PATTERN: "\\.toml$" });
    expect(none.out).not.toContain("-- tokens: toml");
    expect(none.code).toBe(0);
    writeIn(dir, "bin/tool", "#!/usr/bin/env bash\n");
    const shell = probe(".", { PROBE_STEP: "shell", PROBE_PATTERN: "shell" });
    expect(shell.out).toContain("ran bin/tool probe.sh");
  });

  test("the repo's own scripts, helpers and tests are one pattern", () => {
    const { probe } = projectRepo();
    const pattern = /helpers: (.*)/.exec(
      probe(".", { PROBE_STEP: "x", PROBE_PATTERN: "nothing" }).out,
    )?.[1];
    const own = new RegExp(pattern ?? "nothing");
    expect(
      [
        ".mise/lib/coverage.ts",
        ".github/scripts/deploy.mjs",
        ".mise/tests/unit/a.test.ts",
        // The root's own, which no project's tasks reach.
        "vitest.config.ts",
      ].filter((file) => !own.test(file)),
    ).toEqual([]);
    expect(
      [
        "apps/web/src/a.ts",
        "apps/web/vitest.config.ts",
        ".github/workflows/ci.yml",
        "README.md",
      ].filter((f) => own.test(f)),
    ).toEqual([]);
    for (const task of ["lint", "format"])
      expect(readFileSync(`.mise/tasks/repo/${task}`, "utf8")).toContain("$HELPER_SOURCES");
  });
});

describe("the --block flag's help", { tags: ["smoke"] }, () => {
  test("is one text on every verb, and names no project by hand", () => {
    const helps = [
      ...readFileSync(".mise/config.toml", "utf8").matchAll(
        /flag "--block <name>" help="(Only[^"]+)"/g,
      ),
    ].map((m) => m[1]);
    expect(helps).toHaveLength(8);
    expect(new Set(helps).size).toBe(1);
    expect(helps[0]).not.toMatch(/\b(web|api|tests|manage|infra|tokens)\b/);
  });
});

describe("task.sh paths", { tags: ["sanity"] }, () => {
  test("refuses a path that starts with a dash, as a mistyped flag", () => {
    const { probe } = projectRepo();
    const run = probe(".", { usage_paths: "'--nope'" });
    expect(run.code).toBe(2);
    expect(run.err).toContain("tokens: unknown flag --nope");
  });

  test("refuses a path that doesn't exist", () => {
    const { probe } = projectRepo();
    const run = probe(".", { usage_paths: "'missing.md'" });
    expect(run.code).toBe(2);
    expect(run.err).toContain("tokens: no such file or folder: missing.md");
  });

  test("takes paths that exist", () => {
    const { probe } = projectRepo();
    const run = probe(".", { usage_paths: "'packages/tokens'" });
    expect(run.code).toBe(0);
    expect(run.out).toBe(
      "packages/tokens/README.md\npackages/tokens/notes.md\npackages/tokens/two words.md\n",
    );
  });

  test("a project keeps only the paths inside it: its own folder, or one that holds it, is all of it", () => {
    const { dir, probe } = projectRepo();
    const paths = (...typed: string[]) =>
      probe("packages/tokens", {
        MISE_MONOREPO_ROOT: dir,
        PROBE_PATHS: "1",
        usage_paths: typed.map((p) => `'${join(dir, p)}'`).join(" "),
      }).out.trim();
    expect(paths("packages/tokens")).toBe("false .");
    expect(paths("packages")).toBe("false .");
    expect(paths("packages/tokens/notes.md", "packages/icons")).toBe(
      `false ${join(dir, "packages/tokens/notes.md")}`,
    );
    expect(paths("packages/icons", "README.md")).toBe("true");
  });

  test("a path with a space is one file, and a file marked skip-checks is left out", () => {
    const { probe } = projectRepo();
    expect(probe("packages/tokens").out).toBe("README.md\nnotes.md\ntwo words.md\n");
  });
});

describe("task.sh --changed", { tags: ["sanity"] }, () => {
  test("from a project's folder, lists its own change and not one outside it", () => {
    const { dir, probe } = projectRepo();
    writeIn(dir, "README.md", "root, changed\n");
    writeIn(dir, "packages/tokens/notes.md", "notes, changed\n");
    const run = probe("packages/tokens", { usage_changed: "true" });
    expect(run.code).toBe(0);
    expect(run.out).toBe("notes.md\n");
  });

  test("before the first commit, --changed lists every file: each one is new", () => {
    const { dir, probe } = projectRepo();
    rmSync(join(dir, ".git"), { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: dir });
    execFileSync("git", ["add", "README.md"], { cwd: dir });
    const run = probe(".", { usage_changed: "true" });
    expect(run.err).toBe("");
    expect(run.out.split("\n")).toEqual(
      expect.arrayContaining([
        "README.md",
        "packages/tokens/README.md",
        "packages/icons/README.md",
      ]),
    );
  });

  test("lists a new file not yet added, as the tests' own --changed does", () => {
    const { dir, probe } = projectRepo();
    writeIn(dir, "packages/tokens/new.md", "new\n");
    const run = probe("packages/tokens", { usage_changed: "true" });
    expect(run.out).toBe("new.md\n");
  });

  test("any_changed sees a deleted or new file of any kind, and only in its own folder", () => {
    const { dir, probe } = projectRepo();
    const changed = (cwd: string) =>
      probe(cwd, { usage_changed: "true", PROBE_ANY: "1" }).out.trim();
    expect(changed("packages/tokens")).toBe("no");
    writeIn(dir, "packages/tokens/tsconfig.json", "{}\n");
    expect(changed("packages/tokens")).toBe("yes");
    rmSync(join(dir, "packages/tokens/tsconfig.json"));
    rmSync(join(dir, "packages/tokens/notes.md"));
    expect(changed("packages/tokens")).toBe("yes");
    expect(probe("packages/tokens", { usage_changed: "true" }).out.trim()).toBe("");
    writeIn(dir, "packages/tokens/notes.md", "notes\n");
    writeIn(dir, "README.md", "root, changed\n");
    expect(changed("packages/tokens")).toBe("no");
  });

  test("from the root, lists every change by its path from the root", () => {
    const { dir, probe } = projectRepo();
    writeIn(dir, "README.md", "root, changed\n");
    writeIn(dir, "packages/tokens/notes.md", "notes, changed\n");
    const run = probe(".", { usage_changed: "true" });
    expect(run.code).toBe(0);
    expect(run.out).toBe("README.md\npackages/tokens/notes.md\n");
  });
});

/** Runs the probe's listing with a pnpm that prints the text and exits with the code given. */
const listed = (out: string, code: number) => {
  const { dir, probe } = projectRepo();
  writeIn(
    dir,
    "bin/pnpm",
    `#!/usr/bin/env bash\necho "$*" > "${dir}/pnpm.log"\nprintf '%s' '${out}'\necho broken >&2\nexit ${code}\n`,
  );
  chmodSync(join(dir, "bin/pnpm"), 0o755);
  const run = probe(".", {
    PROBE_LIST: "1",
    PATH: `${join(dir, "bin")}:${process.env["PATH"] ?? ""}`,
  });
  return { ...run, asked: execFileSync("cat", [join(dir, "pnpm.log")], { encoding: "utf8" }) };
};

describe("task.sh vitest_listed", { tags: ["sanity"] }, () => {
  test("lists the level's tests, and an empty list is not a failure", () => {
    const some = listed("a.test.ts > one", 0);
    expect(some.out).toBe("listed: a.test.ts > one\n");
    expect(some.err).toBe("");
    expect(some.asked).toBe("exec vitest list --project e2e --tagsFilter tag\n");
    expect(listed("", 0).out).toBe("listed: \n");
  });

  test("a listing Vitest could not make fails and says why, whatever it printed", () => {
    for (const out of ["", "a.test.ts > one"]) {
      const run = listed(out, 1);
      expect(run.out).toBe("failed: \n");
      expect(run.err).toBe("broken\n");
    }
  });
});

/** Runs the probe's Playwright part with a pnpm that prints what it was asked. */
const playwright = (env: Record<string, string>) => {
  const { dir, probe } = projectRepo();
  writeIn(dir, "bin/pnpm", '#!/usr/bin/env bash\necho "pnpm $*"\n');
  chmodSync(join(dir, "bin/pnpm"), 0o755);
  const run = probe(".", {
    PROBE_PW: "1",
    PATH: `${join(dir, "bin")}:${process.env["PATH"] ?? ""}`,
    ...env,
  });
  return run.out.trim().split("\n");
};

describe("task.sh Playwright helpers", { tags: ["sanity"] }, () => {
  test("a pull request's level runs Chromium, its tags, and the extra project named", () => {
    expect(playwright({ CI: "" })).toEqual([
      "pnpm exec playwright install chromium",
      "-- tokens: e2e (sanity: chromium)",
      "pnpm exec playwright test --pass-with-no-tests --grep @(smoke|sanity|on_pr) --grep-invert @on_(main|nightly|weekly) --project=chromium --project=phone",
    ]);
  });

  test("two level flags stop the task, naming both, instead of the first one winning", () => {
    const { probe } = projectRepo();
    const run = probe(".", { PROBE_PW: "1", usage_smoke: "true", usage_weekly: "true" });
    expect(run.code).toBe(2);
    expect(run.err).toBe("error: one level a run, not --smoke --weekly\n");
    expect(run.out).toBe("");
  });

  test("nightly adds Firefox and WebKit; CI installs their libraries; --changed only what changed", () => {
    expect(playwright({ CI: "true", usage_nightly: "true", usage_changed: "true" })).toEqual([
      "pnpm exec playwright install chromium firefox webkit --with-deps",
      "-- tokens: e2e (nightly: chromium firefox webkit)",
      "pnpm exec playwright test --pass-with-no-tests --grep-invert @on_weekly --project=chromium --project=firefox --project=webkit --project=phone --only-changed",
    ]);
  });
});

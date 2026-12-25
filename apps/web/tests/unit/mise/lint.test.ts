// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The site's own lint step: the color check reads the site and the shared packages, so it runs
// when either is named or changed, and is skipped only when the run is about neither.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { describe, expect, test } from "vitest";
import { repoFile, tempRepo, writeIn } from "@markurtz/testing/fs";

const LINT = "apps/web/.mise/lib/lint.sh";

/** A committed repo with the site, a shared package, another project, and a `node` that logs. */
const repo = (): string => {
  const dir = tempRepo({
    ".mise/lib/task.sh": repoFile(".mise/lib/task.sh"),
    [LINT]: repoFile(LINT),
    "apps/web/src/a.css": "",
    "packages/tokens/src/a.css": "",
    "apps/api/src/a.ts": "",
  });
  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "start"],
    { cwd: dir },
  );
  return dir;
};

let runs = 0;

/** Runs the step from apps/web/ as the lint verb does. Says whether the color check ran. */
const ran = (dir: string, env: Readonly<Record<string, string>>): boolean => {
  runs += 1;
  const bin = join(dir, ".git", `fakes-${runs}`);
  writeIn(bin, "node", `#!/bin/bash\nprintf '%s\\n' "$*" > '${join(bin, "node.log")}'\n`);
  chmodSync(join(bin, "node"), 0o755);
  const run = spawnSync("bash", [".mise/lib/lint.sh"], {
    cwd: join(dir, "apps/web"),
    encoding: "utf8",
    env: {
      PATH: `${bin}${delimiter}${process.env["PATH"]}`,
      HOME: dir,
      MISE_TASK_NAME: "//apps/web:lint",
      MISE_MONOREPO_ROOT: dir,
      ...env,
    },
  });
  expect(`${run.status}${run.stderr}`).toBe("0");
  return existsSync(join(bin, "node.log"));
};

describe("the site's lint step", { tags: ["sanity"] }, () => {
  test("checks colors on a plain run", () => {
    expect(ran(repo(), {})).toBe(true);
  });

  test("checks colors when a shared package is named, and not for another project", () => {
    const dir = repo();
    expect(ran(dir, { usage_paths: join(dir, "apps/api") })).toBe(false);
    expect(ran(dir, { usage_paths: join(dir, "packages/tokens") })).toBe(true);
  });

  test("with --changed, a change in a shared package counts as much as one in the site", () => {
    const dir = repo();
    expect(ran(dir, { usage_changed: "true" })).toBe(false);
    writeIn(dir, "apps/api/src/a.ts", "// changed\n");
    expect(ran(dir, { usage_changed: "true" })).toBe(false);
    writeIn(dir, "packages/tokens/src/a.css", "/* changed */\n");
    expect(ran(dir, { usage_changed: "true" })).toBe(true);
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The site's build task: --target dev builds the dev site, a preview kept out of search; any
// other target is refused rather than ignored.
import { describe, expect, test } from "vitest";
import { readIn } from "@markurtz/testing/fs";
import { runTask } from "@markurtz/testing/shell";

const TASK = "apps/web/.mise/tasks/build";
/** pnpm and node, faked: they log their arguments and pass. */
const PASS = { out: "" } as const;
/** A pnpm that also logs whether the build is a preview. */
const SAYS_PREVIEW = { out: "", logs: ["WEB_PREVIEW"] } as const;

describe("web build task", { tags: ["sanity"] }, () => {
  test("builds the release with no target, and a preview with --target dev", () => {
    const release = runTask(TASK, { pnpm: PASS, node: PASS });
    expect(release.code).toBe(0);
    expect(release.stdout).toBe("-- web: build\n");
    expect(readIn(release.dir, "pnpm.log")).toBe("exec astro build\nexec size-limit\n");
    expect(readIn(release.dir, "node.log")).toBe(".mise/lib/dead-styles.ts dist\n");
    const dev = runTask(TASK, { pnpm: SAYS_PREVIEW, node: PASS }, { env: { usage_target: "dev" } });
    expect(dev.code).toBe(0);
    expect(dev.stdout).toBe("-- web: build (a preview, kept out of search)\n");
    expect(readIn(dev.dir, "pnpm.log")).toBe(
      "exec astro build WEB_PREVIEW=1\nexec size-limit WEB_PREVIEW=1\n",
    );
  });

  test("checks the built styles after the build, and stops before the size budget when they fail", () => {
    const run = runTask(TASK, { pnpm: PASS, node: { code: 1 } });
    expect(run.code).toBe(1);
    expect(readIn(run.dir, "pnpm.log")).toBe("exec astro build\n");
    expect(readIn(run.dir, "node.log")).toBe(".mise/lib/dead-styles.ts dist\n");
  });

  test("refuses a target it doesn't know", () => {
    const run = runTask(TASK, { pnpm: PASS }, { env: { usage_target: "launch" } });
    expect(run.code).toBe(2);
    expect(run.stderr).toBe("web: build: unknown target launch; use dev\n");
  });
});

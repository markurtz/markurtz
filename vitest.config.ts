// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The repo's own Vitest setup, run by `repo:test` from the root: the tests of what GitHub and mise
// read. Every app, tool and package has its own config beside its code, and the tests that join
// the site and the client Worker have theirs in tests/.
//
// - github: .github/tests/unit/, the workflow rules and the .github/scripts tests.
// - mise: .mise/tests/unit/, the task helpers and the whole-repo rules.
// - integration: both integration/ folders, the release script, tasks and generators run as
//   commands.
//
// MSW answers every request and fails a test on any request without a handler. Each test carries
// one intent tag and at most one cadence tag. Coverage thresholds come from .config/coverage.toml.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { readPolicy, REPO } from "@markurtz/testing/coverage";
import { TAGS } from "@markurtz/testing/tags";

const SETUP = ["@markurtz/testing/setup-node"];

export default defineConfig({
  resolve: {
    // The README and content-guide generators read the site's content collections straight from
    // apps/web/src/content/, as the site's own tests do (Astro is not running).
    alias: {
      "astro:content": fileURLToPath(
        new URL("apps/web/tests/helpers/astro-content.ts", import.meta.url),
      ),
    },
  },
  test: {
    globals: true,
    tags: TAGS,
    strictTags: true,
    projects: [
      {
        extends: true,
        test: {
          name: "github",
          environment: "node",
          include: [".github/tests/unit/**/*.test.ts"],
          setupFiles: SETUP,
        },
      },
      {
        extends: true,
        test: {
          name: "mise",
          environment: "node",
          include: [".mise/tests/unit/**/*.test.ts"],
          setupFiles: SETUP,
          // Many of these run a task as a command (bash, git, mise), which takes seconds when the
          // full run loads the machine.
          testTimeout: 30_000,
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          environment: "node",
          include: [
            ".github/tests/integration/**/*.test.ts",
            ".mise/tests/integration/**/*.test.ts",
          ],
          setupFiles: SETUP,
          testTimeout: 60_000,
          hookTimeout: 600_000,
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: [".github/scripts/**", ".mise/lib/**/*.ts", ".mise/tasks/**/*.ts"],
      exclude: ["**/*.d.ts"],
      reporter: ["text", "lcov", "json-summary"],
      reportsDirectory: "coverage/repo",
      thresholds: { ...readPolicy(REPO).thresholds },
    },
  },
});

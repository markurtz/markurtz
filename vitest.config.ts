// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The repo's own Vitest setup, run by `repo:test` from the root: the workflow tests, and the tests
// of the mise tasks and the whole-repo rules. The site's tests have their own config in apps/web/,
// and each app, tool and package has its own beside its code.
//
// - github: tests/unit/github/, the workflow rules and the .github/scripts tests.
// - unit: tests/unit/ but github/, the task helpers and the whole-repo rules.
// - integration: tests/integration/, the tasks, generators and release script run as commands.
//
// MSW answers every request and fails a test on any request without a handler. Each test carries
// one intent tag and at most one cadence tag. Coverage thresholds come from .config/coverage.toml.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { readPolicy } from "./.mise/tasks/lib/coverage.ts";
import { TAGS } from "./tests/helpers/tags.ts";

/** The workflow tests: contract rules and the scripts' tests. */
const GITHUB_TESTS = "tests/unit/github/**/*.test.ts";
const SETUP = ["./tests/helpers/setup-node.ts"];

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
        test: { name: "github", environment: "node", include: [GITHUB_TESTS], setupFiles: SETUP },
      },
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: ["tests/unit/**/*.test.ts"],
          exclude: [GITHUB_TESTS],
          setupFiles: SETUP,
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          environment: "node",
          include: ["tests/integration/**/*.test.ts"],
          setupFiles: SETUP,
          testTimeout: 60_000,
          hookTimeout: 600_000,
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: [".github/scripts/**", ".mise/tasks/**/*.ts"],
      exclude: ["**/*.d.ts"],
      reporter: ["text", "lcov", "json-summary"],
      reportsDirectory: "coverage/repo",
      thresholds: { ...readPolicy().thresholds },
    },
  },
});

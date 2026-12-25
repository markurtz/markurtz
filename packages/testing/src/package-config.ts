// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Vitest config of an app, a package or a tool: a `unit` and an `integration` project over its
 * own tests/, with the repo's tags, setup and coverage policy. Its task runs Vitest in the
 * project's own folder, so the project's paths are from there; the shared files are found from
 * this one.
 *
 * @module
 */

import { relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type ViteUserConfig } from "vitest/config";
import { readPolicy } from "../../../.mise/lib/coverage.ts";
import { TAGS } from "./tags.ts";

/** How long an integration test and its setup may take, in ms. */
const INTEGRATION_TIMEOUT = 60_000;

/** How long an end-to-end test and its setup may take, in ms: they start servers and browsers. */
const E2E_TIMEOUT = 300_000;

/** A shared file, by its path from this folder. */
const shared = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/**
 * The project a run is for: the folder it runs in, from the repo's root (`packages/icons`), as
 * the coverage file names it. Every project's test task runs Vitest in the project's folder.
 */
const project = (): string => relative(shared("../../.."), process.cwd()).split(sep).join("/");

/**
 * @param globalSetup The integration project's global setup files, if any, from the project.
 * @param options e2e adds an `e2e` project over its tests/e2e/, for end-to-end tests in Vitest,
 *   which reach the real network, so they get the live setup without the fake one;
 *   repoRoot starts every test file in the repo's root, for code that works from there; tests
 *   names the tests' folder, for the joined tests, whose project is that folder itself.
 */
export const packageConfig = (
  globalSetup: string[] = [],
  {
    e2e = false,
    repoRoot = false,
    tests = "tests",
  }: { e2e?: boolean; repoRoot?: boolean; tests?: string } = {},
): ViteUserConfig => {
  const rooted = repoRoot ? [shared("./repo-root.ts")] : [];
  const setupFiles = [shared("./setup-node.ts"), ...rooted];
  return defineConfig({
    test: {
      globals: true,
      tags: TAGS,
      strictTags: true,
      projects: [
        {
          extends: true,
          test: {
            name: "unit",
            environment: "node",
            include: [`${tests}/unit/**/*.test.ts`],
            setupFiles,
          },
        },
        {
          extends: true,
          test: {
            name: "integration",
            environment: "node",
            include: [`${tests}/integration/**/*.test.ts`],
            setupFiles,
            globalSetup,
            testTimeout: INTEGRATION_TIMEOUT,
            hookTimeout: INTEGRATION_TIMEOUT,
          },
        },
        ...(e2e
          ? [
              {
                extends: true,
                test: {
                  name: "e2e",
                  environment: "node",
                  include: [`${tests}/e2e/**/*.test.ts`],
                  setupFiles: [shared("./setup-live.ts"), ...rooted],
                  testTimeout: E2E_TIMEOUT,
                  hookTimeout: E2E_TIMEOUT,
                },
              },
            ]
          : []),
      ],
      coverage: {
        provider: "v8",
        include: ["src/**/*.ts", ".mise/lib/**/*.ts"],
        reporter: ["text", "lcov", "json-summary"],
        reportsDirectory: "coverage",
        thresholds: {
          ...readPolicy(project(), shared("../../../.config/coverage.toml")).thresholds,
        },
      },
    },
  });
};

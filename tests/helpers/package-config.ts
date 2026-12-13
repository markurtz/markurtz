// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Vitest config of an app or a tool with its own block: a `unit` and an `integration` project
 * over its own tests/, with the repo's tags, setup and coverage policy. Its task runs Vitest from
 * the repo root, so every path here is from there.
 *
 * @module
 */

import { defineConfig, type ViteUserConfig } from "vitest/config";
import { readPolicy } from "../../.mise/tasks/lib/coverage.ts";
import { TAGS } from "./tags.ts";

/** How long an integration test and its setup may take, in ms. */
const INTEGRATION_TIMEOUT = 60_000;

/**
 * @param dir The package's folder, such as `apps/api`.
 * @param globalSetup The integration project's global setup files, if any.
 * @param options e2e adds an `e2e` project over its tests/e2e/, for end-to-end tests in Vitest.
 */
export const packageConfig = (
  dir: string,
  globalSetup: string[] = [],
  { e2e = false }: { e2e?: boolean } = {},
): ViteUserConfig => {
  const setupFiles = ["./tests/helpers/setup-node.ts"];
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
            include: [`${dir}/tests/unit/**/*.test.ts`],
            setupFiles,
          },
        },
        {
          extends: true,
          test: {
            name: "integration",
            environment: "node",
            include: [`${dir}/tests/integration/**/*.test.ts`],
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
                  include: [`${dir}/tests/e2e/**/*.test.ts`],
                  setupFiles,
                },
              },
            ]
          : []),
      ],
      coverage: {
        provider: "v8",
        include: [`${dir}/src/**/*.ts`],
        reporter: ["text", "lcov", "json-summary"],
        reportsDirectory: `${dir}/coverage`,
        thresholds: { ...readPolicy().thresholds },
      },
    },
  });
};

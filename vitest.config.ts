/// <reference types="vitest/config" />
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The site's Vitest setup (tests/README.md). Three projects, one per kind of run:
//
// - unit: tests/unit/ in jsdom. Astro components render through the container API, so the
//   config comes from Astro's (getViteConfig).
// - browser: tests/unit/**/*.browser.test.ts in Chromium, for the art scripts, which measure SVG
//   geometry that jsdom lacks.
// - integration: tests/integration/ in node, against the built site and the mise helpers run as
//   commands.
//
// MSW answers every request a unit or integration test makes and fails the test on any request
// without a handler, so no test reaches the network. Each test carries one intent tag and at most
// one cadence tag; `web:test` selects by them. Coverage thresholds come from the policy in
// .config/coverage.toml.
import { fileURLToPath } from "node:url";
import { playwright } from "@vitest/browser-playwright";
import { getViteConfig } from "astro/config";
import { readPolicy } from "./.config/mise/tasks/lib/coverage.ts";

const policy = readPolicy();

/** Intent and cadence tags (tests/README.md says when each runs). */
const TAGS = [
  { name: "smoke", description: "Critical paths: every run, the commit hook included" },
  { name: "sanity", description: "Main paths and expected edge cases: every pull request" },
  { name: "regression", description: "Deep cases and bug guards: main and later" },
  { name: "on_pr", description: "Runs on every pull request, whatever its intent" },
  { name: "on_main", description: "Waits for main" },
  { name: "on_nightly", description: "Waits for the nightly run" },
  { name: "on_weekly", description: "Runs only weekly" },
];

const BROWSER_TESTS = "tests/unit/**/*.browser.test.ts";
/**
 * How long the browser project waits for Chromium's page to connect. The page loads its modules
 * from the same Vite server that is transforming every unit test at once, and on a runner with
 * two to four cores, under coverage, that took longer than Vitest's 60-second default.
 */
const BROWSER_CONNECT_TIMEOUT = 300_000;
/**
 * The address local test servers listen on. Behind CI's egress firewall, a browser's connection
 * to "localhost" timed out: the name can resolve to ::1, which the firewall drops.
 */
const LOOPBACK = "127.0.0.1";
/** Chromium's flag that sends "localhost" to LOOPBACK (Vite still names its address localhost). */
const LOCALHOST_RULE = `--host-resolver-rules=MAP localhost ${LOOPBACK}`;
/** The workflow tests, which `repo:test --unit` runs: contract rules and the scripts' tests. */
const GITHUB_TESTS = "tests/unit/github/**/*.test.ts";

export default getViteConfig({
  resolve: {
    // The content collections, read straight from content/ (Astro is not running).
    alias: {
      "astro:content": fileURLToPath(new URL("tests/helpers/astro-content.ts", import.meta.url)),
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
          name: "unit",
          environment: "./tests/helpers/jsdom-ssr.ts",
          include: ["tests/unit/**/*.test.ts", "packages/*/tests/unit/**/*.test.ts"],
          exclude: [BROWSER_TESTS, GITHUB_TESTS],
          setupFiles: ["./tests/helpers/setup.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "github",
          environment: "node",
          include: [GITHUB_TESTS],
          setupFiles: ["./tests/helpers/setup.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "browser",
          include: [BROWSER_TESTS],
          // The browser server listens on an address, not "localhost", which may resolve to ::1.
          api: { host: LOOPBACK },
          setupFiles: ["./tests/helpers/browser-setup.ts"],
          browser: {
            enabled: true,
            headless: true,
            // Chromium resolves "localhost" itself, and may try ::1, which the firewall drops;
            // the rule sends it to the address the server listens on.
            provider: playwright({ launchOptions: { args: [LOCALHOST_RULE] } }),
            instances: [{ browser: "chromium" }],
            screenshotFailures: false,
            connectTimeout: BROWSER_CONNECT_TIMEOUT,
          },
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          environment: "node",
          include: ["tests/integration/**/*.test.ts"],
          setupFiles: ["./tests/helpers/setup.ts"],
          // Builds the launch and dev sites once per run (tests/helpers/site.ts reads them).
          globalSetup: ["./tests/helpers/build-site.ts"],
          testTimeout: 60_000,
          hookTimeout: 600_000,
        },
      },
    ],
    coverage: {
      provider: "v8",
      // All running code: the site, the art scripts, the mise helper libraries and the
      // packages. Astro components can't be measured; each has a render test instead.
      include: ["src/**/*.{ts,js}", ".config/mise/tasks/**/*.ts", "packages/*/src/**/*.ts"],
      exclude: ["**/*.d.ts"],
      reporter: ["text", "lcov", "json-summary"],
      reportsDirectory: "coverage",
      thresholds: { ...policy.thresholds },
    },
  },
});

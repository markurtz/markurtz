/// <reference types="vitest/config" />
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Unit and component tests in jsdom; Astro components render through the container API, so the
// config comes from Astro's (getViteConfig). MSW answers every request a test makes and
// fails the test on any request without a handler, so no test reaches the network.
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { getViteConfig } from "astro/config";

export default getViteConfig({
  plugins: [react()],
  resolve: {
    // The content collections, read straight from content/ (Astro is not running).
    alias: {
      "astro:content": fileURLToPath(new URL("tests/shims/astro-content.ts", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    // The site's tests and the libraries' in packages/.
    include: ["tests/**/*.test.{ts,tsx}", "packages/*/tests/**/*.test.ts"],
    setupFiles: ["./tests/setup.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      reporter: ["text", "lcov", "json-summary"],
      reportsDirectory: "coverage",
      // The ratchet: a run that beats a threshold raises it (rounded down), so coverage
      // never slips. `mise run test --cov` measures; run it with --regression for every test.
      thresholds: {
        autoUpdate: (value: number) => Math.floor(value),
        lines: 71,
        statements: 70,
        functions: 80,
        branches: 63,
      },
    },
  },
});

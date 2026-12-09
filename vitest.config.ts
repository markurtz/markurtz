// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Unit and component tests in jsdom. MSW answers every request a test makes and
// fails the test on any request without a handler, so no test reaches the network.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    include: ["tests/**/*.test.{ts,tsx}"],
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

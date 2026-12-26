// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { packageConfig } from "@markurtz/testing/package-config";
import react from "@vitejs/plugin-react";
import { mergeConfig } from "vitest/config";

// The e2e project drives the app in Chromium (CI too); its client galleries' test runs by hand
// only, against the dev bucket (manage:test --e2e). The app's page is
// React, its tests run in jsdom (each says so), and its components count for coverage too. Every
// test starts on the local media host and client store, whatever .env names: one that needs R2,
// such as the client galleries' test, says so itself. Many unit tests here work in a real git
// repository or write real files, and the suites run side by side: 20 s leaves room for that on
// a busy machine (the integration and e2e projects keep their own, longer limits).
export default mergeConfig(packageConfig([], { e2e: true, repoRoot: true }), {
  plugins: [react()],
  test: {
    env: { MANAGE_DRIVER: "" },
    testTimeout: 20_000,
    hookTimeout: 30_000,
    setupFiles: [
      "tests/helpers/console-guard.ts",
      "tests/helpers/local-guard.ts",
      "tests/helpers/dev-guard.ts",
      "tests/helpers/temp-guard.ts",
      "tests/helpers/waits.ts",
    ],
    coverage: { include: ["src/**/*.tsx"] },
  },
});

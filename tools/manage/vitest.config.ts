// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { packageConfig } from "@markurtz/testing/package-config";
import react from "@vitejs/plugin-react";
import { mergeConfig } from "vitest/config";

// The e2e project drives the app in Chromium (CI too); its client galleries' test runs by hand
// only, against the dev bucket (manage:test --e2e). The app's page is
// React, its tests run in jsdom (each says so), and its components count for coverage too. Every
// test starts on the local media host and client store, whatever .env names: one that needs R2,
// such as the client galleries' test, says so itself.
export default mergeConfig(packageConfig([], { e2e: true, repoRoot: true }), {
  plugins: [react()],
  test: {
    env: { MEDIA_DRIVER: "" },
    setupFiles: ["tests/helpers/console-guard.ts", "tests/helpers/local-guard.ts"],
    coverage: { include: ["src/**/*.tsx"] },
  },
});

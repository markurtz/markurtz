// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The live checks of the domains (infra/tests/e2e), which infra:test --e2e runs nightly. They
// use Playwright's requests only, so no browser is installed.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: !!process.env["CI"],
  retries: 2,
  reporter: process.env["CI"] ? "github" : "list",
});

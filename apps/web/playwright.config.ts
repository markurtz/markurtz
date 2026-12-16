// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Browser tests on the built site (web:build), served by Astro's preview under WEB_BASE_PATH,
// which answers a missing path with 404.html and status 404, as GitHub Pages does.
import { defineConfig, devices } from "@playwright/test";

import { PREVIEW_PORT as port } from "./tests/helpers/e2e";

/** The tests written for a phone-size window, which only the phone project runs. */
const PHONE_ONLY = /phone\.spec\.ts$/;
const base = `/${(process.env["WEB_BASE_PATH"] ?? "").replace(/^\/+|\/+$/g, "")}/`.replace(
  /^\/\/$/,
  "/",
);

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // A CI runner has four cores; Playwright's default (half of them) left two idle while the
  // page checks waited on each page's load and art.
  ...(process.env.CI ? { workers: 4 } : {}),
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://127.0.0.1:${port}${base}`, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, testIgnore: PHONE_ONLY },
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, testIgnore: PHONE_ONLY },
    { name: "webkit", use: { ...devices["Desktop Safari"] }, testIgnore: PHONE_ONLY },
    // Chromium at phone size: the page smoke tests and the phone's own tests (menu, sideways
    // scroll, skip link, keyboard). web:test runs it wherever it runs Chromium.
    {
      name: "chromium-phone",
      use: { ...devices["Pixel 7"] },
      testMatch: /(pages|phone)\.spec\.ts$/,
      grep: /@smoke|@phone/,
    },
  ],
  webServer: [
    {
      // --ignore-lock keeps it in the foreground, where Playwright can stop it: under an AI
      // agent, astro preview otherwise starts in the background and returns at once.
      command: `pnpm exec astro preview --ignore-lock --host 127.0.0.1 --port ${port}`,
      url: `http://127.0.0.1:${port}${base}`,
      reuseExistingServer: !process.env.CI,
    },
    // The dev server starts only for the one test that opens it (tests/helpers/e2e.ts devServer).
  ],
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Browser tests on the built site (web:build), served by Astro's preview under WEB_BASE_PATH,
// which answers a missing path with 404.html and status 404, as GitHub Pages does.
import { defineConfig, devices } from "@playwright/test";

import { DEV_PORT } from "./tests/helpers/e2e";

const port = 4173;
const base = `/${(process.env["WEB_BASE_PATH"] ?? "").replace(/^\/+|\/+$/g, "")}/`.replace(
  /^\/\/$/,
  "/",
);

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://127.0.0.1:${port}${base}`, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: [
    {
      // --ignore-lock keeps it in the foreground, where Playwright can stop it: under an AI
      // agent, astro preview otherwise starts in the background and returns at once.
      command: `pnpm exec astro preview --ignore-lock --host 127.0.0.1 --port ${port}`,
      url: `http://127.0.0.1:${port}${base}`,
      reuseExistingServer: !process.env.CI,
    },
    {
      // The dev server (mise run serve), for the one test that checks it styles its pages.
      command: `pnpm exec astro dev --ignore-lock --host 127.0.0.1 --port ${DEV_PORT}`,
      url: `http://127.0.0.1:${DEV_PORT}/`,
      reuseExistingServer: !process.env.CI,
      env: { WEB_BASE_PATH: "" },
    },
  ],
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Browser tests of the built client pages (web:build) against the client Worker in the Workers
// runtime, which each Playwright worker starts for itself (tests/helpers/e2e.ts). live.spec.ts
// opens the deployed dev site instead. Chromium runs at every level; api:test adds Firefox and
// WebKit from the nightly run, with WebKit at phone size too, since many clients open their link
// on an iPhone.
import { defineConfig, devices } from "@playwright/test";

/** The tests written for a phone-size window, which only the phone projects run. */
const PHONE_ONLY = /phone\.spec\.ts$/;
/** WebKit at phone size also opens the deployed dev site, as a client's iPhone would. */
const IPHONE = /(phone|live)\.spec\.ts$/;

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: !!process.env["CI"],
  retries: process.env["CI"] ? 1 : 0,
  reporter: process.env["CI"] ? [["github"], ["html", { open: "never" }]] : "list",
  use: { trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, testIgnore: PHONE_ONLY },
    { name: "chromium-phone", use: { ...devices["Pixel 7"] }, testMatch: PHONE_ONLY },
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, testIgnore: PHONE_ONLY },
    { name: "webkit", use: { ...devices["Desktop Safari"] }, testIgnore: PHONE_ONLY },
    { name: "webkit-phone", use: { ...devices["iPhone 15"] }, testMatch: IPHONE },
  ],
});

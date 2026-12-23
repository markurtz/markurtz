// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The build's settings follow its environment. Each case imports the module fresh under its own
// variables.
import { describe, expect, test, vi } from "vitest";
import { siteConfig } from "../../../src/site.config";
import { withEnv } from "@markurtz/testing/env";

type Config = typeof import("../../../src/lib/config");

/** The config module as a build with these variables sees it. */
const configWith = async (vars: Record<string, string | undefined>): Promise<Config> => {
  withEnv({
    SITE_URL: undefined,
    PUBLIC_MEDIA_BASE: undefined,
    WEB_PREVIEW: undefined,
    FETCH_METRICS: undefined,
    PUBLIC_CF_ANALYTICS_TOKEN: undefined,
    ...vars,
  });
  vi.resetModules();
  return import("../../../src/lib/config");
};

const TOKEN = "ffffffffffffffffffffffffffffffff";

describe("SITE_URL", { tags: ["sanity"] }, () => {
  test.each([
    [undefined, siteConfig.url],
    ["https://example.test/sub", "https://example.test/sub/"],
    ["https://example.test/sub/", "https://example.test/sub/"],
    ["  ", siteConfig.url],
  ])("%j gives %s, and absolute addresses resolve inside it", async (value, want) => {
    const c = await configWith({ SITE_URL: value });
    expect(c.SITE_URL).toBe(want.endsWith("/") ? want : `${want}/`);
    expect(c.absolute("/blog/")).toBe(`${c.SITE_URL}blog/`);
    expect(c.absolute()).toBe(c.SITE_URL);
    expect(c.ORIGIN).toBe(c.SITE_URL.replace(/\/$/, ""));
  });
});

describe("MEDIA_BASE", { tags: ["sanity"] }, () => {
  test.each([
    [undefined, siteConfig.media],
    ["https://m.example.test", "https://m.example.test/"],
  ])("%j gives the media host", async (value, want) => {
    const c = await configWith({ PUBLIC_MEDIA_BASE: value });
    expect(c.MEDIA_BASE).toBe(want.endsWith("/") ? want : `${want}/`);
  });
});

describe("the kind of build", { tags: ["sanity"] }, () => {
  test.each([
    ["the dev server", {}, false, false],
    ["a preview", { WEB_PREVIEW: "1", PROD: "1", FETCH_METRICS: "1" }, true, false],
    [
      "a preview flag other than 1",
      { WEB_PREVIEW: "0", PROD: "1", FETCH_METRICS: "1" },
      false,
      true,
    ],
    ["a production build without metrics", { PROD: "1" }, false, false],
    ["the deploy build", { PROD: "1", FETCH_METRICS: "1" }, false, true],
  ])("%s: preview %s, deploy %s", async (_name, vars, preview, deploy) => {
    const c = await configWith(vars);
    expect([c.PREVIEW_BUILD, c.DEPLOY_BUILD]).toEqual([preview, deploy]);
  });
});

describe("MEDIA_CHECK", { tags: ["sanity"] }, () => {
  test.each([
    ["the deploy build", { PROD: "1", FETCH_METRICS: "1" }, true],
    ["a build with MEDIA_CHECK=1", { MEDIA_CHECK: "1" }, true],
    ["a build with MEDIA_CHECK other than 1", { MEDIA_CHECK: "yes" }, false],
    ["any other build", { PROD: "1" }, false],
  ])("%s: %s", async (_name, vars, want) => {
    expect((await configWith(vars)).MEDIA_CHECK).toBe(want);
  });
});

describe("DEV_SERVER", { tags: ["sanity"] }, () => {
  test.each([
    ["development", true],
    ["production", false],
    ["test", false],
  ])("mode %s: %s", async (mode, want) => {
    vi.stubEnv("MODE", mode);
    expect((await configWith({})).DEV_SERVER).toBe(want);
    vi.unstubAllEnvs();
  });
});

describe("ANALYTICS_TOKEN", { tags: ["sanity"] }, () => {
  test.each([
    ["no token", {}, ""],
    ["a token on the dev server", { PUBLIC_CF_ANALYTICS_TOKEN: TOKEN }, ""],
    [
      "a token in the dev host's build",
      { PUBLIC_CF_ANALYTICS_TOKEN: TOKEN, PROD: "1", WEB_PREVIEW: "1" },
      "",
    ],
    ["a token at the production root", { PUBLIC_CF_ANALYTICS_TOKEN: TOKEN, PROD: "1" }, TOKEN],
  ])("%s", async (_name, vars, want) => {
    expect((await configWith(vars)).ANALYTICS_TOKEN).toBe(want);
  });

  test("a malformed token stops the build", async () => {
    await expect(configWith({ PUBLIC_CF_ANALYTICS_TOKEN: "not-a-token" })).rejects.toThrow(
      "PUBLIC_CF_ANALYTICS_TOKEN is not a Cloudflare Web Analytics token (32 hex digits)",
    );
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// How the site reads its environment: one reader, the media host and the dev server flag. Each
// case imports the module fresh under its own variables.
import { describe, expect, test, vi } from "vitest";
import { siteConfig } from "../../../src/site.config";
import { withEnv } from "@markurtz/testing/env";

type Env = typeof import("../../../src/lib/env");

/** The module as a build with these variables sees it. */
const envWith = async (vars: Record<string, string | undefined>): Promise<Env> => {
  withEnv({ PUBLIC_MEDIA_BASE: undefined, MODE: undefined, ...vars });
  vi.resetModules();
  return import("../../../src/lib/env");
};

describe("the site's environment", { tags: ["sanity"] }, () => {
  test("a variable is read trimmed, and a blank or missing one is unset", async () => {
    const e = await envWith({ A_SET: " yes ", A_BLANK: "  ", A_MISSING: undefined });
    expect(e.env("A_SET")).toBe("yes");
    expect(e.env("A_BLANK")).toBeUndefined();
    expect(e.env("A_MISSING")).toBeUndefined();
  });

  test.each([
    [undefined, siteConfig.media],
    ["  ", siteConfig.media],
    ["https://m.example.test", "https://m.example.test/"],
    ["https://m.example.test/x/", "https://m.example.test/x/"],
  ])("PUBLIC_MEDIA_BASE %j gives the media host, as a folder", async (value, want) => {
    const e = await envWith({ PUBLIC_MEDIA_BASE: value });
    expect(e.MEDIA_BASE).toBe(e.folder(want));
    expect(e.MEDIA_BASE.endsWith("/")).toBe(true);
  });

  test("a download's address and a photo's come from the same host", async () => {
    await envWith({ PUBLIC_MEDIA_BASE: "https://m.example.test/" });
    const config = await import("../../../src/lib/config");
    const { content } = await import("../../../src/lib/content");
    expect(config.MEDIA_BASE).toBe("https://m.example.test/");
    // A paper's PDF and a talk's slides are downloads on the media host.
    const hrefs = [
      ...content.research.flatMap((p) => p.pdf ?? []),
      ...content.talks.flatMap((k) => k.slides ?? []),
    ].filter((href) => !href.startsWith("/"));
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.filter((href) => !href.startsWith(config.MEDIA_BASE))).toEqual([]);
  });

  test.each([
    ["development", true],
    ["production", false],
    ["test", false],
    [undefined, false],
  ])("mode %j: the dev server is %j", async (mode, dev) => {
    expect((await envWith({ MODE: mode })).DEV_SERVER).toBe(dev);
  });
});

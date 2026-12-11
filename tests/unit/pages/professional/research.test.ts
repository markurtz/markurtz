// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Research (pages map row 5): a hosted paper links to its file on the site, relatively.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";
import { siteConfig } from "../../../../src/site.config";

const FILE = "professional/research.astro";

describe("professional/research.astro", { tags: ["sanity"] }, () => {
  test("a hosted paper links its file relatively", async () => {
    expect((await renderRoute(FILE)).body).toMatch(
      /<a href="(?:\.\.\/)+papers\/bluetooth-occupancy-dynamics-2016\.pdf">/,
    );
  });

  test("lists every paper", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelectorAll(".rail article.rc").length).toBeGreaterThan(5);
  });

  test("its header button opens the Google Scholar profile in a new tab, marked as going elsewhere", async () => {
    const { doc } = await renderRoute(FILE);
    const a = doc.querySelector("header.ph a.btn") as HTMLAnchorElement;
    expect(a.textContent).toContain("Papers on Scholar");
    expect(a.getAttribute("href")).toBe(
      siteConfig.profiles.find((p) => p.name === "Google Scholar")?.url,
    );
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener");
    expect(a.querySelector(".ext")).not.toBeNull();
    expect(doc.querySelector("[data-print]")).toBeNull();
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Professional (pages map row 5): its section cards with counts that follow their number, the
// research count computed, and the roles and schools.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";
import { siteConfig } from "../../../../src/site.config";

const FILE = "professional/index.astro";

describe("professional/index.astro", { tags: ["sanity"] }, () => {
  test("card counts follow their number, and the research count is computed", async () => {
    const { body, doc } = await renderRoute(FILE);
    expect(body).toMatch(/\d+ papers · \d+ patents/);
    expect(body).not.toMatch(/\b1 projects\b|\b1 talks\b/);
    expect(doc.querySelectorAll(".roles .role").length).toBeGreaterThan(4);
  });

  test("its header button opens the LinkedIn profile in a new tab, marked as going elsewhere", async () => {
    const { doc } = await renderRoute(FILE);
    const a = doc.querySelector("header.ph a.btn") as HTMLAnchorElement;
    expect(a.textContent).toContain("Connect on LinkedIn");
    expect(a.getAttribute("href")).toBe(
      siteConfig.profiles.find((p) => p.name === "LinkedIn")?.url,
    );
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener");
    expect(a.querySelector(".ext")).not.toBeNull();
    expect(doc.querySelector("[data-print]")).toBeNull();
  });
});

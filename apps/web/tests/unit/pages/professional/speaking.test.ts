// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Speaking: talk cards show kind and month, name their links, and lead to the event page for a
// talk with no recording.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";
import { siteConfig } from "../../../../src/site.config";

const FILE = "professional/speaking.astro";

describe("professional/speaking.astro", { tags: ["sanity"] }, () => {
  test("a talk card shows its kind and month, and names its link by what it is", async () => {
    const { body } = await renderRoute(FILE);
    expect(body).toMatch(/Webinar · Aug 2026/);
    expect(body).toMatch(/Talk · Mar 2024/);
    expect(body).toMatch(/Webinar · Jun 2023/);
    expect(body).toMatch(/Talk · 2022/);
    expect(body).not.toMatch(/Keynote ·/);
    expect(body).toMatch(/practicalai\/221" rel="noopener">Episode page/);
    expect(body).toMatch(/1744402216627001ABKC" rel="noopener">Session page/);
  });

  test("a talk with no recording leads to its event page; one with both links it under the venue", async () => {
    const { body } = await renderRoute(FILE);
    expect(body).toMatch(
      /<a class="stretch" href="https:\/\/changelog\.com\/practicalai\/221" rel="noopener"/,
    );
    expect(body).toMatch(
      /<p class="talk-event">.*?<a class="btn btn--sm" href="https:\/\/www\.redhat\.com\/en\/events\/webinar\/redhat-ai-day-of-learning/s,
    );
  });

  test("sits under Professional's tabs with its own title, and LinkedIn and GitHub as buttons", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Speaking");
    expect(doc.querySelector(".ph-up")).toBeNull();
    expect(doc.querySelector(".tab-band [aria-current=page]")?.textContent?.trim()).toMatch(
      /^Speaking\d+$/,
    );
    const buttons = [...doc.querySelectorAll("header.ph a.btn")] as HTMLAnchorElement[];
    expect(buttons.map((a) => a.textContent?.trim().split(/\s/)[0])).toEqual([
      "LinkedIn",
      "GitHub",
    ]);
    expect(buttons[1]?.getAttribute("href")).toBe(
      siteConfig.profiles.find((p) => p.name === "GitHub")?.url,
    );
    expect(buttons.some((a) => a.hasAttribute("target"))).toBe(false);
    expect(doc.querySelector("[data-print]")).toBeNull();
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Software: a closed-source project links its own page, says Not
// public, and shows no GitHub mark.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";
import { content, pageCopy } from "../../../../src/lib/content";
import { siteConfig } from "../../../../src/site.config";

const FILE = "professional/software.astro";

describe("professional/software.astro", { tags: ["sanity"] }, () => {
  test("a closed-source project links its own page, says Not public, and shows no GitHub mark", async () => {
    const { body } = await renderRoute(FILE);
    const card =
      /<article class="card row repo repo--closed row--logo" id="shops-by-aisle411"[\s\S]*?<\/article>/.exec(
        body,
      )?.[0] ?? "";
    expect(card).toContain(
      'href="https://www.appbrain.com/app/shops-by-aisle411/com.aisle411.shops"',
    );
    expect(card).toContain("Not public");
    expect(card).toContain("icon-lock");
  });

  test("sits under Professional's tabs with its own title, and LinkedIn and GitHub as buttons", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Software");
    expect(doc.querySelector(".ph-up")).toBeNull();
    expect(doc.querySelector(".tab-band [aria-current=page]")?.textContent?.trim()).toMatch(
      /^Software\d+$/,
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

  test("the Language filter offers every language a project is in, and no other", () => {
    const offered = (pageCopy("software").rows?.["filters"] ?? []).flatMap((row) =>
      row[0] === "lang" ? [row[1]] : [],
    );
    const used = new Set(content.software.flatMap((r) => (r.lang ? [r.lang] : [])));
    expect(offered.toSorted()).toEqual([...used].toSorted());
  });
});

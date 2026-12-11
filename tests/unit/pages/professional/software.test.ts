// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Software (pages map rows 5 and 8): a closed-source project links its own page, says Not
// public, and shows no GitHub mark.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";
import { siteConfig } from "../../../../src/site.config";

const FILE = "professional/software.astro";

describe("professional/software.astro", { tags: ["sanity"] }, () => {
  test("a closed-source project links its own page, says Not public, and shows no GitHub mark", async () => {
    const { body } = await renderRoute(FILE);
    const card =
      /<article class="card repo repo--closed" id="shops-by-aisle411"[\s\S]*?<\/article>/.exec(
        body,
      )?.[0] ?? "";
    expect(card).toContain(
      'href="https://www.appbrain.com/app/shops-by-aisle411/com.aisle411.shops"',
    );
    expect(card).toContain("Not public");
    expect(card).not.toContain("repo-gh");
  });

  test("its header button opens the GitHub profile in a new tab, marked as going elsewhere", async () => {
    const { doc } = await renderRoute(FILE);
    const a = doc.querySelector("header.ph a.btn") as HTMLAnchorElement;
    expect(a.textContent).toContain("Code on GitHub");
    expect(a.getAttribute("href")).toBe(siteConfig.profiles.find((p) => p.name === "GitHub")?.url);
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener");
    expect(a.querySelector(".ext")).not.toBeNull();
    expect(doc.querySelector("[data-print]")).toBeNull();
  });
});

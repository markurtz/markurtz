// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A repository row: the owner (a closed one: its role's organization) and my part on its top line, the mark in a tile; a closed repo says
// Not public, links its own page with an external mark (or nothing, with no page), and shows a lock.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { buildRepo } from "../../helpers/builders";
import { fill } from "../../../src/lib/cards";

const card = async (props: Record<string, unknown>, withId = true): Promise<HTMLElement> =>
  (await mountSample("RepoCard.astro", { repo: buildRepo(props), withId })).querySelector(
    "article",
  ) as HTMLElement;

describe("RepoCard", { tags: ["sanity"] }, () => {
  test("a public repo links GitHub and shows where I built it, my role, language, status and year", async () => {
    const c = await card({});
    expect(c.className).toBe("card row repo row--logo");
    expect(c.id).toBe("a-repo");
    expect(c.querySelector("a.stretch")?.getAttribute("href")).toBe(
      "https://github.com/someone/a-repo",
    );
    // Where I built it is a chip to that role's card; my part follows.
    const chip = c.querySelector("a.chip--role");
    expect(chip?.textContent?.trim()).toBe("Red Hat");
    expect(chip?.getAttribute("href")).toBe("professional/#red-hat");
    expect(c.querySelector(".row-eye")?.textContent?.trim()).toBe("Creator");
    expect(c.querySelector(".dot")?.className).toBe("dot dot--python");
    expect(c.querySelector(".status")?.className).toBe("status status--active");
    expect(c.textContent).toContain(fill("repo.since", { year: 2024 }));
    expect(c.querySelector(".badge, .repo-foot")).toBeNull();
    // The name stands alone on its line; the owner leads the line above it.
    expect(c.querySelector(".row-title a.stretch")?.textContent?.replace(/\s+/g, "")).toBe(
      "someone/a-repo(goestoanothersite)",
    );
    expect(c.querySelector(".row-title .vh")?.textContent).toBe("someone/");
    expect(c.querySelector(".ext")).not.toBeNull();
  });

  test("a project with no language, such as model releases, shows no language and links its page", async () => {
    const c = await card({
      lang: undefined,
      kind: "models",
      url: "https://huggingface.co/someone",
    });
    expect(c.querySelector(".lang")).toBeNull();
    expect(c.querySelector("a.stretch")?.getAttribute("href")).toBe(
      "https://huggingface.co/someone",
    );
  });

  test("a closed repo says Not public, links its page elsewhere, and has no GitHub mark", async () => {
    const c = await card({ closed: true, url: "https://x.test/", lang: "Go Lang" }, false);
    expect(c.className).toBe("card row repo repo--closed row--logo");
    expect(c.hasAttribute("id")).toBe(false);
    expect(c.querySelector("a.stretch")?.getAttribute("href")).toBe("https://x.test/");
    expect(c.querySelector(".row-eye")?.textContent?.trim()).toBe(t("repo.closedBadge"));
    expect(c.querySelector(".ltile--icon .icon-lock")).not.toBeNull();
    expect(c.querySelector(".dot")?.className).toBe("dot dot--go-lang");
    expect(c.querySelector(".ext")).not.toBeNull();
  });

  test("a closed repo with no page of its own is not a link", async () => {
    const c = await card({ closed: true, url: undefined, lang: "C#" });
    expect(c.querySelector("a.stretch")).toBeNull();
    expect(c.querySelector(".ext")).toBeNull();
    expect(c.querySelector(".row-title")?.textContent?.trim()).toBe("a-repo");
    expect(c.querySelector(".row-eye")?.textContent?.trim()).toBe(t("repo.closedBadge"));
    expect(c.querySelector(".dot")?.className).toBe("dot dot--csharp");
  });

  test("a closed project made in a role names the role's organization, not its owner id", async () => {
    const c = await card({ closed: true, owner: "mueller-prost", org: "mueller-prost" });
    expect(c.querySelector("a.chip--role")?.textContent?.trim()).toBe("Mueller Prost");
  });

  test("a project of my own has no chip and names its owner", async () => {
    const c = await card({ org: "personal" });
    expect(c.querySelector(".chip--role")).toBeNull();
    expect(c.querySelector(".row-eye")?.textContent?.trim()).toBe("someone");
    expect(c.querySelector(".row-dot")?.textContent?.trim()).toBe("Creator");
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A repository card: a closed repo says Not public, links its own page with
// an external mark, and shows no GitHub mark.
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
  test("a public repo links GitHub and shows its role, language, status and year", async () => {
    const c = await card({});
    expect(c.className).toBe("card repo");
    expect(c.id).toBe("a-repo");
    expect(c.querySelector("a")?.getAttribute("href")).toBe("https://github.com/someone/a-repo");
    expect(c.querySelector(".badge")?.textContent).toBe("Creator");
    expect(c.querySelector(".dot")?.className).toBe("dot dot--python");
    expect(c.querySelector(".status")?.className).toBe("status status--active");
    expect(c.textContent).toContain(fill("repo.since", { year: 2024 }));
    expect(c.querySelector(".repo-gh")).not.toBeNull();
    // The name stands alone on its line; the owner sits in the foot, beside GitHub's mark.
    expect(c.querySelector(".repo-name a")?.textContent?.replace(/\s+/g, "")).toBe(
      "someone/a-repo(goestoanothersite)",
    );
    expect(c.querySelector(".repo-name .vh")?.textContent).toBe("someone/");
    expect(c.querySelector(".repo-org")?.textContent?.trim()).toBe("someone");
    expect(c.querySelector(".ext")).not.toBeNull();
  });

  test("a closed repo says Not public, links its page elsewhere, and has no GitHub mark", async () => {
    const c = await card({ closed: true, url: "https://x.test/", lang: "Go Lang" }, false);
    expect(c.className).toBe("card repo repo--closed");
    expect(c.hasAttribute("id")).toBe(false);
    expect(c.querySelector("a")?.getAttribute("href")).toBe("https://x.test/");
    expect(c.querySelector(".badge")?.textContent).toBe(t("repo.closedBadge"));
    expect(c.querySelector(".dot")?.className).toBe("dot dot--go-lang");
    expect(c.querySelector(".ext")).not.toBeNull();
    expect(c.querySelector(".repo-gh")).toBeNull();
  });
});

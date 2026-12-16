// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The footer: the pages not in the header, every profile with rel=me, the feed, and the licenses.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { siteConfig } from "../../../src/site.config";

describe("SiteFooter", { tags: ["sanity"] }, () => {
  test("links the other pages, the profiles and the feed, relatively", async () => {
    const f = (await mountSample("SiteFooter.astro", {}, "blog/")).querySelector(
      "footer",
    ) as HTMLElement;
    const pages = [...f.querySelectorAll(".foot-links a")].map((a) => a.textContent);
    expect(pages).not.toContain(t("nav.rss"));
    const soc = [...f.querySelectorAll(".soc a")] as HTMLElement[];
    expect(soc).toHaveLength(siteConfig.profiles.length + 1);
    expect(soc[0]?.getAttribute("rel")).toBe("me noopener");
    expect(soc.at(-1)?.getAttribute("href")).toBe("../blog/feed.xml");
    expect(soc.at(-1)?.hasAttribute("rel")).toBe(false);
    expect(f.querySelector(".foot-base p:last-child a")?.getAttribute("href")).toBe(
      "../colophon/#licenses",
    );
  });

  test("has no contact line: contact buttons live on the pages where they fit", async () => {
    const f = (await mountSample("SiteFooter.astro", {}, "blog/")).querySelector(
      "footer",
    ) as HTMLElement;
    expect(f.textContent).not.toContain(t("contact.linkedin"));
  });
});

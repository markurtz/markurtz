// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The footer: the pages not in the header, every profile with rel=me, the feed, and the licenses.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { siteConfig } from "../../../src/site.config";

/** The footer's license line on a page. */
const licenseLine = async (path: string): Promise<HTMLElement> =>
  (await mountSample("SiteFooter.astro", {}, path)).querySelector(
    ".foot-base p:last-child",
  ) as HTMLElement;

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

  test("writes the line for a page of words", async () => {
    const blog = await licenseLine("blog/");
    expect(blog.textContent?.trim()).toBe(`${t("footer.code")} · ${t("footer.writing")}`);
    expect(blog.querySelector("a")?.hasAttribute("data-licenses")).toBe(true);
  });

  test.each(["studio/clients/", "s/abc/"])(
    "a client gallery's page (%s) adds its photos' terms",
    async (path) => {
      const client = await licenseLine(path);
      expect(client.textContent?.replace(/\s+/g, " ").trim()).toBe(
        `${t("footer.code")} · ${t("footer.writing")} · ${t("footer.client")}`,
      );
      const terms = [...client.querySelectorAll("a")].at(-1);
      expect(terms?.getAttribute("href")).toMatch(/studio\/clients\/terms\/$/);
      expect(terms?.hasAttribute("aria-current")).toBe(false);
    },
  );

  test("on the terms page itself, the terms link marks it as the current page", async () => {
    const terms = [...(await licenseLine("studio/clients/terms/")).querySelectorAll("a")].at(-1);
    expect(terms?.getAttribute("href")).toBe("../../../studio/clients/terms/");
    expect(terms?.getAttribute("aria-current")).toBe("page");
  });

  test("has no contact line: contact buttons live on the pages where they fit", async () => {
    const f = (await mountSample("SiteFooter.astro", {}, "blog/")).querySelector(
      "footer",
    ) as HTMLElement;
    expect(f.textContent).not.toContain(t("contact.touch"));
  });
});

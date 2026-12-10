// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A post card (components map rows 7 and 8): hosted posts say so and give a read time; external
// posts name where they go and mark an archived copy; an archived post has no link.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { buildPost } from "../../support/builders";
import { postLinkText } from "../../../src/lib/cards";
import { fill } from "../../../src/lib/cards";

const entry = async (props: Record<string, unknown>): Promise<HTMLElement> =>
  (await mountSample("PostEntry.astro", { post: buildPost(props) })).querySelector(
    "article",
  ) as HTMLElement;

describe("PostEntry", { tags: ["sanity"] }, () => {
  test("an external post names its source and where its link goes", async () => {
    const c = await entry({});
    expect(c.className).toBe("card rc bc");
    expect(c.querySelector(".badge")?.textContent?.trim()).toBe("A blog");
    expect(c.querySelector("time")?.getAttribute("datetime")).toBe("2024-01-02");
    expect(c.querySelector("a")?.getAttribute("rel")).toBe("noopener");
    expect(c.querySelector(".bc-go")?.textContent?.trim()).toBe(postLinkText(buildPost()));
    expect(c.querySelector(".bc-excerpt")).toBeNull();
  });

  test("a hosted post says Posted here, its read time and Read it, with its cover", async () => {
    const c = await entry({
      hosted: true,
      slug: "a-post",
      source: undefined,
      url: undefined,
      excerpt: "Short.",
      img: "studio/antarctica/01",
    });
    expect(c.className).toBe("card rc bc bc--img");
    expect(c.querySelector(".badge--paper")?.textContent?.trim()).toBe(t("post.here"));
    expect(c.textContent).toContain(fill("post.readTime", { n: 4 }));
    expect(c.querySelector("a")?.hasAttribute("rel")).toBe(false);
    expect(c.querySelector(".bc-go")?.textContent?.trim()).toBe(t("post.read"));
    expect(c.querySelector(".bc-excerpt")?.textContent?.trim()).toBe("Short.");
    expect(c.querySelector(".bc-thumb img")).not.toBeNull();
    expect((await entry({ hosted: true, slug: "b", read: 9 })).textContent).toContain(
      fill("post.readTime", { n: 9 }),
    );
  });

  test("an archived post has no link and an Archived label", async () => {
    const c = await entry({ archived: true, url: undefined });
    expect(c.querySelector("a")).toBeNull();
    expect(c.querySelector(".bc-go .badge")?.textContent).toBe(t("post.archived"));
  });

  test("a link to an archived copy is marked as one; a month-only post shows its month", async () => {
    const c = await entry({
      url: "https://web.archive.org/web/2020/https://x.test/",
      monthOnly: true,
      date: "2020-05-01",
    });
    expect(c.querySelector(".bc-go .badge")?.textContent).toBe(t("post.archived"));
    expect(c.querySelector("time")?.textContent).not.toMatch(/\b1\b/);
  });

  test("a post with no source shows an empty badge", async () => {
    expect(
      (await entry({ source: undefined })).querySelector(".rc-top .badge")?.textContent?.trim(),
    ).toBe("");
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The external link mark: an arrow hidden from screen readers, and words for them. Every link to
// another site carries it, the same way on every card and page.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { renderRoute } from "../../helpers/pages";
import { useTranslations } from "../../../src/i18n/utils";
import { content } from "../../../src/lib/content";
import { paperLinks } from "../../../src/lib/entries";

const t = useTranslations();

/** The outside links under a root that don't say they go to another site. */
const unmarked = (root: ParentNode): string[] =>
  // A file to download is a download, not a visit to another site.
  [...root.querySelectorAll<HTMLAnchorElement>('a[href^="http"]:not([download])')]
    .filter(
      (a) => ![...a.querySelectorAll(".vh")].some((v) => v.textContent === t("a11y.external")),
    )
    .map((a) => a.getAttribute("href") ?? "");

describe("Ext", { tags: ["sanity"] }, () => {
  test("hides the arrow and says where the link goes", async () => {
    const body = await mountSample("Ext.astro");
    expect(body.querySelector(".ext")?.getAttribute("aria-hidden")).toBe("true");
    expect(body.querySelector(".vh")?.textContent).toBe(t("a11y.external"));
  });

  test("quiet, for a card that already shows its arrow, it keeps only the words", async () => {
    const body = await mountSample("Ext.astro", { quiet: true });
    expect(body.querySelector(".ext")).toBeNull();
    expect(body.querySelector(".vh")?.textContent).toBe(t("a11y.external"));
  });
});

describe("every outside link carries the mark", { tags: ["sanity"] }, () => {
  test.each([
    ["a button to another site", "Btn.astro", { href: "https://x.test/", label: "Out" }],
    ["an open-source repo", "RepoCard.astro", { repo: content.software.find((r) => !r.closed) }],
    [
      "a closed-source repo",
      "RepoCard.astro",
      { repo: content.software.find((r) => r.closed && r.url) },
    ],
    [
      "a paper hosted elsewhere",
      "ResearchEntry.astro",
      { paper: content.research.find((p) => paperLinks(p).some((l) => /^https?:/.test(l.url))) },
    ],
    [
      "a post on another site",
      "PostEntry.astro",
      { post: content.posts.find((p) => !p.hosted && !p.archived) },
    ],
    [
      "a talk's event and recording",
      "TalkCard.astro",
      { talk: content.talks.find((k) => k.event) },
    ],
    ["a link among a page's downloads", "DownloadButton.astro", { label: "Kitchen table" }],
  ])("%s", async (_, name, props) => {
    expect(props[Object.keys(props).at(-1) as keyof typeof props]).toBeTruthy();
    const body = await mountSample(name, props);
    expect(body.querySelectorAll('a[href^="http"]:not([download])').length).toBeGreaterThan(0);
    expect(unmarked(body)).toEqual([]);
  });

  test("a button to a page of this site has no mark", async () => {
    expect((await mountSample("Btn.astro")).querySelector(".vh")).toBeNull();
  });

  test.each(["about.astro", "privacy.astro", "accessibility.astro", "colophon.astro"])(
    "the links to other sites on %s",
    async (file) => {
      const main = (await renderRoute(file)).doc.querySelector("main") as HTMLElement;
      // A link in a page's written words reads as part of its sentence, with no mark.
      for (const words of main.querySelectorAll(".prose > :is(p, ul, ol) a")) words.remove();
      expect(main.querySelectorAll('a[href^="http"]').length).toBeGreaterThan(0);
      expect(unmarked(main)).toEqual([]);
    },
  );
});

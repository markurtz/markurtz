// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A paper, patent or report (components map row 7): its badge, venue and citations, a Cite button on
// papers only, and its title linked off-site, to a hosted file, or not at all.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { buildPaper } from "../../helpers/builders";
import { citation, fill } from "../../../src/lib/cards";
import { unmark } from "../../../src/lib/html";

const entry = async (
  props: Record<string, unknown>,
  path = "",
  withId = true,
): Promise<HTMLElement> =>
  (
    await mountSample("ResearchEntry.astro", { paper: buildPaper(props), withId }, path)
  ).querySelector("article") as HTMLElement;

describe("ResearchEntry", { tags: ["sanity"] }, () => {
  test("a paper shows its venue and citations, cites itself, and links off-site", async () => {
    const c = await entry({ cites: 12 });
    expect(c.id).toBe("a-paper");
    expect(c.querySelector(".badge")?.className).toBe("badge badge--paper");
    expect(c.querySelector(".rc-venue")?.textContent?.trim()).toBe("A venue 2024");
    expect(c.querySelector(".rc-cites")?.textContent).toBe(fill("card.citations", { n: 12 }));
    expect(c.querySelector(".rc-cite")?.getAttribute("data-copy")).toBe(
      unmark(citation(buildPaper())),
    );
    expect(c.querySelector(".paper-title a")?.getAttribute("rel")).toBe("noopener");
    expect(c.querySelector(".paper-authors b")?.textContent).toBe("M. Kurtz");
  });

  test("a granted patent has no venue, no citations and no Cite button", async () => {
    const c = await entry({ kind: "Patent", venue: "Granted patent", cites: 3 }, "", false);
    expect(c.hasAttribute("id")).toBe(false);
    expect(c.querySelector(".rc-venue")).toBeNull();
    expect(c.querySelector(".rc-cites")).toBeNull();
    expect(c.querySelector(".rc-cite")).toBeNull();
  });

  test("a report says so; a hosted file links relatively; no link leaves the title plain", async () => {
    const hosted = await entry(
      { kind: "Report", links: [{ label: "PDF", url: "papers/a.pdf" }] },
      "professional/research/",
    );
    expect(hosted.querySelector(".badge")?.textContent?.trim()).toBe(t("research.report"));
    expect(hosted.querySelector(".paper-title a")?.getAttribute("href")).toBe("../../papers/a.pdf");
    expect(hosted.querySelector(".paper-title a")?.hasAttribute("rel")).toBe(false);
    expect((await entry({ links: [] })).querySelector(".paper-title a")).toBeNull();
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A Studio album card (components map row 7): its title on the photo, its count, or Video for an
// album that is a video.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { photos } from "../../helpers/components";
import { photoCount } from "../../../src/lib/studio";
import { stLine as line } from "../../../src/lib/cards";

describe("StudioCard", { tags: ["sanity"] }, () => {
  test("shows its line, its title over the photo and its count", async () => {
    const c = (await mountSample("StudioCard.astro")).querySelector("article") as HTMLElement;
    expect(c.id).toBe(photos.slug);
    expect(c.className).toContain("gc--over");
    expect(c.querySelector(".gc-eye")?.textContent?.trim()).toBe(line(photos));
    expect(c.querySelector(".shot-count")?.textContent).toBe(photoCount(photos));
    expect(c.querySelector("a")?.getAttribute("href")).toBe(`studio/${photos.slug}/`);
  });

  test("an album that is a video says Video, and can leave out its id", async () => {
    const c = (
      await mountSample("StudioCard.astro", {
        work: { ...photos, yt: "aaaaaaaaaaa" },
        withId: false,
        priority: true,
        hover: false,
      })
    ).querySelector("article") as HTMLElement;
    expect(c.querySelector(".shot-count")?.textContent).toBe(t("studio.video"));
    expect(c.hasAttribute("id")).toBe(false);
  });
});

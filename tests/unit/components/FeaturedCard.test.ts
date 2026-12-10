// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A featured Workshop project (components map row 7): its photo or the grid art, its first
// material (held when it is held) and the facts it has.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { buildProject } from "../../support/builders";

describe("FeaturedCard", { tags: ["sanity"] }, () => {
  test("shows the grid art when there is no photo, and links its page", async () => {
    const card = (
      await mountSample("FeaturedCard.astro", {
        project: buildProject({
          img: null,
          materials: "Oak, steel",
          time: "2 days",
          files: undefined,
        }),
      })
    ).querySelector("article") as HTMLElement;
    expect(card.querySelector(".grid-art")?.getAttribute("aria-label")).toBe(t("art.grid"));
    expect([...card.querySelectorAll(".ft2-facts span")].map((s) => s.textContent?.trim())).toEqual(
      ["Oak", "2 days"],
    );
    expect(card.id).not.toBe("");
  });

  test("shows its photo, keeps a held material held, and can leave out its id", async () => {
    const card = (
      await mountSample("FeaturedCard.astro", {
        project: buildProject({ img: "studio/antarctica/01", materials: "⟦Oak, steel⟧" }),
        withId: false,
      })
    ).querySelector("article") as HTMLElement;
    expect(card.querySelector(".ft2-media img")).not.toBeNull();
    expect(card.querySelector(".ft2-facts .tbd")?.textContent).toBe("Oak");
    expect(card.hasAttribute("id")).toBe(false);
  });

  test("a project with no materials lists only its other facts", async () => {
    const card = (
      await mountSample("FeaturedCard.astro", {
        project: buildProject({ materials: undefined, time: undefined, files: "STL" }),
      })
    ).querySelector("article") as HTMLElement;
    expect([...card.querySelectorAll(".ft2-facts span")].map((s) => s.textContent?.trim())).toEqual(
      ["STL"],
    );
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Studio (pages map row 5): an album card for every album.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";
import { useTranslations } from "../../../../src/i18n/utils";

const t = useTranslations();

const FILE = "studio/index.astro";

describe("studio/index.astro", { tags: ["sanity"] }, () => {
  test("shows a card for every album", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelectorAll("article.gc").length).toBeGreaterThan(10);
  });

  test("lists the albums with photos before those still to come, Antarctica leading", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelector("[data-pinned] a")?.getAttribute("href")).toBe(
      "../studio/antarctica/",
    );
    for (const rail of doc.querySelectorAll("section.rail")) {
      const soon = [...rail.querySelectorAll("article.gc")].map((a) =>
        (a.textContent ?? "").includes(t("studio.photosSoon")),
      );
      expect(soon.slice(soon.indexOf(true) < 0 ? soon.length : soon.indexOf(true))).not.toContain(
        false,
      );
    }
    const y2024 = [...doc.querySelectorAll("#y-2024 article.gc a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(y2024[0]).toBe("../studio/antarctica/");
  });
});

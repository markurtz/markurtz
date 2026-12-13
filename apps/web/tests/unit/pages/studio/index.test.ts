// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Studio: an album card for every album.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";

const FILE = "studio/index.astro";

describe("studio/index.astro", { tags: ["sanity"] }, () => {
  test("shows a card for every album", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelectorAll("article.gc").length).toBeGreaterThan(10);
  });

  test("fits each year to its albums' priorities, Antarctica leading 2024", async () => {
    const { doc } = await renderRoute(FILE);
    const y2024 = [...doc.querySelectorAll("#y-2024 article.gc a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(y2024[0]).toBe("../studio/albums/antarctica/");
    // A featured album with photos takes the widest place in its year.
    const widths = [...doc.querySelectorAll("#y-2024 li[data-w]")].map((li) =>
      Number(li.getAttribute("data-w")),
    );
    expect(widths[0]).toBe(Math.max(...widths));
  });
});

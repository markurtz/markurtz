// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Toolkit: the gear cards from src/content/toolkit.yaml.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../helpers/pages";
import { pageCopy } from "../../../src/lib/content";
import { gearUses } from "../../../src/lib/gear";

const FILE = "toolkit.astro";

describe("toolkit.astro", { tags: ["sanity"] }, () => {
  test("lists the gear", async () => {
    expect((await renderRoute(FILE)).doc.querySelectorAll("main li").length).toBeGreaterThan(3);
  });

  test("writes Apple's system as macOS", async () => {
    const text = (await renderRoute(FILE)).doc.querySelector("main")?.textContent ?? "";
    expect(text).toContain("macOS");
    expect(text).not.toMatch(/MacOS/);
  });

  test("is called Toolkit, and Studio's gear section links it while no page-top button does", async () => {
    expect(pageCopy("toolkit").title).toBe("Toolkit");
    expect(pageCopy("studio").sections?.["kit"]?.more).toBe("See my toolkit");
    const { doc } = await renderRoute(FILE);
    // A plain page: its links load pages as usual.
    expect(doc.querySelector('meta[name="astro-view-transitions-enabled"]')).toBeNull();
    for (const list of ["studio", "projects", "recipes", "experiments"])
      expect(pageCopy(list).action).toBeUndefined();
  });

  test("has a hidden line for each page that uses its gear, and marks the gear by who used it", async () => {
    const { doc } = await renderRoute(FILE);
    const lines = [...doc.querySelectorAll<HTMLElement>("[data-tk-for]")];
    expect(lines.map((l) => l.dataset["tkFor"])).toEqual(
      gearUses.map((u) => u.path.replace(/\/$/, "")),
    );
    const album = lines.find((l) => l.dataset["tkFor"] === "studio/albums/antarctica");
    expect(album?.hidden).toBe(true);
    expect(album?.getAttribute("tabindex")).toBe("-1");
    expect(album?.textContent).toMatch(/Showing what I used for .+Back to .+Clear/s);
    expect(album?.querySelector("a")?.getAttribute("href")).toBe("../studio/albums/antarctica/");
    const r8 = [...doc.querySelectorAll<HTMLElement>("[data-used]")].find(
      (li) => li.querySelector("b")?.textContent?.trim() === "EOS R8",
    );
    expect(r8?.dataset["used"]?.split(" ")).toContain("studio/albums/antarctica");
    expect(r8?.querySelector(".tk-used")?.textContent?.trim()).toBe("Used here");
    expect(r8?.closest(".tk-group--past")).not.toBeNull();
    // Each piece has its own address, the one a page's gear chip opens.
    expect(r8?.id).toBe("cameras-eos-r8");
  });
});

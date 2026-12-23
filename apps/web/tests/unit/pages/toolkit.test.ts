// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Toolkit: the gear from src/content/toolkit/page.yaml, in three groups of kinds, every tool a chip.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../helpers/pages";
import { pageCopy } from "../../../src/lib/content";
import { gearUses } from "../../../src/lib/gear";

const FILE = "toolkit.astro";

describe("toolkit.astro", { tags: ["sanity"] }, () => {
  test("lists the gear in three groups, every tool a chip with its own address", async () => {
    const { doc } = await renderRoute(FILE);
    const groups = [...doc.querySelectorAll<HTMLElement>("main .section")].filter((s) =>
      s.querySelector(".tk-kinds"),
    );
    expect(groups.map((g) => g.querySelector("h2")?.textContent?.trim())).toEqual([
      "Photography",
      "Workshop",
      "Computing",
    ]);
    const chips = [...doc.querySelectorAll<HTMLElement>(".tk-chips > li")];
    expect(chips.length).toBeGreaterThan(40);
    for (const li of chips) {
      expect(li.id).not.toBe("");
      expect(li.querySelector(".chip")).not.toBeNull();
    }
    expect(new Set(chips.map((li) => li.id)).size).toBe(chips.length);
    // No folding: nothing to open or close, and no card art.
    expect(doc.querySelector(".tk-toggle, [data-open-all], .tk-art")).toBeNull();
    expect(doc.querySelector(".tl-row .count")?.textContent).toMatch(/^\d+ kinds in 3 groups$/);
    expect([...doc.querySelectorAll(".jump a")].map((a) => a.getAttribute("href"))).toEqual([
      "#photography",
      "#workshop",
      "#computing",
    ]);
  });

  test("a tool's note shows as its chip's second line, readable without a mouse", async () => {
    const { doc } = await renderRoute(FILE);
    const memory = doc.querySelector("#cameras-memory .chip");
    expect(memory?.querySelector(".chip-t small")?.textContent).toMatch(/^SanDisk/);
    expect(doc.querySelector("#cameras-eos-r8 .chip small")).toBeNull();
  });

  test("writes Apple's system as macOS", async () => {
    const text = (await renderRoute(FILE)).doc.querySelector("main")?.textContent ?? "";
    expect(text).toContain("macOS");
    expect(text).not.toMatch(/MacOS/);
  });

  test("is called Toolkit, and Studio's gear section links it while no page-top button does", async () => {
    expect(pageCopy("toolkit").title).toBe("Toolkit");
    expect(pageCopy("studio").parts).toContainEqual(
      expect.objectContaining({ row: "text", more: ["toolkit/#photography", "See my toolkit"] }),
    );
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
      (li) => li.querySelector(".chip")?.textContent?.trim() === "EOS R8",
    );
    expect(r8?.dataset["used"]?.split(" ")).toContain("studio/albums/antarctica");
    expect(r8?.querySelector(".tk-used")?.textContent?.trim()).toBe("Used here");
    expect(r8?.closest(".tk-sub--past")).not.toBeNull();
    // Each piece has its own address, the one a page's gear chip opens.
    expect(r8?.id).toBe("cameras-eos-r8");
  });
});

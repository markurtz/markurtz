// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Download button: a disclosure (it opens without scripts) listing every file with what it is
// and its size, then any links to files kept elsewhere, and Download all, shown by the script, only
// when there are several files. Nothing at all when there is nothing to download.
import { describe, expect, test } from "vitest";
import { componentOf, mountSample, SAMPLES } from "../../helpers/components";
import { renderComponent } from "../../helpers/render";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();

describe("DownloadButton", { tags: ["sanity"] }, () => {
  test("lists each file with what it is and its size, then links, and offers Download all", async () => {
    const box = (await mountSample("DownloadButton.astro")).querySelector(
      "details[data-download]",
    ) as HTMLDetailsElement;
    expect(box.open).toBe(false);
    const summary = box.querySelector("summary") as HTMLElement;
    expect(summary.textContent?.trim()).toBe(t("lab.download"));
    expect(summary.getAttribute("aria-label")).toBe("Download files from Kitchen table");
    const rows = [...box.querySelectorAll(".dl-list a")].map((a) => [
      a.querySelector("b")?.textContent?.trim(),
      a.querySelector("small")?.textContent ?? null,
      a.getAttribute("download"),
    ]);
    expect(rows).toEqual([
      ["The plans", "PDF · 14 pages · 2.4 MB", "plans.pdf"],
      ["top.step", "STEP · 84 KB", "top.step"],
      ["Get the plans (goes to another site)", null, null],
    ]);
    expect(box.querySelectorAll("[data-dl-file]")).toHaveLength(2);
    expect(box.querySelector(".dl-list a:not([data-dl-file])")?.getAttribute("rel")).toBe(
      "noopener",
    );
    const all = box.querySelector("[data-dl-all]") as HTMLElement;
    expect(all.hidden).toBe(true);
    expect(all.textContent?.trim()).toBe(t("lab.downloadAll"));
  });

  test("its sample's HTML is the menu the end-to-end test puts on a project page", async () => {
    // No real project has files yet, so tests/e2e/behaviors.spec.ts shows this one on Kitchen
    // table. Rewrite it with `vitest run -u` when the button changes.
    const html = await renderComponent(
      await componentOf("DownloadButton.astro"),
      SAMPLES["DownloadButton.astro"]?.props,
      "lab/projects/kitchen-table/",
    );
    const header = [
      // REUSE-IgnoreStart
      "<!-- SPDX-License-Identifier: Apache-2.0 -->",
      "<!-- SPDX-FileCopyrightText: Copyright contributors to the markurtz project -->",
      // REUSE-IgnoreEnd
    ];
    await expect([...header, html, ""].join("\n")).toMatchFileSnapshot(
      "../../fixtures/download-menu.snap",
    );
  });

  test("one file has no Download all, and nothing to download shows nothing", async () => {
    const one = await mountSample("DownloadButton.astro", {
      links: [],
      files: [{ href: "https://m.test/a.pdf", name: "a.pdf", kind: "pdf", bytes: 10 }],
    });
    expect(one.querySelector("[data-dl-all]")).toBeNull();
    expect(one.querySelectorAll(".dl-list li")).toHaveLength(1);
    const none = await mountSample("DownloadButton.astro", { files: [], links: [] });
    expect(none.querySelector("[data-download]")).toBeNull();
  });
});

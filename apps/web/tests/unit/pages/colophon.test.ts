// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Colophon: the report form it links, and its color swatches, each a color of the palette.
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { palette } from "@markurtz/tokens";
import { renderRoute } from "../../helpers/pages";

const FILE = "colophon.astro";
const CONTENT = "../../../src/lib/content";

describe("colophon.astro", { tags: ["sanity"] }, () => {
  test("links the one report form", async () => {
    expect((await renderRoute(FILE)).body).toContain("template=bug_report.yml");
  });

  test("every swatch is a palette color, shown by its class and never a style attribute", async () => {
    const { doc } = await renderRoute(FILE);
    const chips = [...doc.querySelectorAll(".colo-swatches .colo-chip")];
    expect(chips.length).toBeGreaterThan(0);
    const names = new Set(Object.keys(palette));
    const unknown = chips.filter(
      (c) => !names.has(/colo-chip--([\w-]+)/.exec(c.className)?.[1] ?? ""),
    );
    expect(unknown).toEqual([]);
    expect(doc.querySelectorAll(".colo-swatches [style]")).toHaveLength(0);
  });

  // Last: it draws the page over other words.
  test("a swatch that is no palette color stops the build, naming it", async () => {
    vi.resetModules();
    vi.doMock(CONTENT, async (real) => {
      const own = await real<typeof import("../../../src/lib/content")>();
      return {
        ...own,
        pageCopy: (name: string) => {
          const copy = own.pageCopy(name);
          const swatches = [["Odd", "#123456"]];
          return name === "colophon" ? { ...copy, rows: { ...copy.rows, swatches } } : copy;
        },
      };
    });
    onTestFinished(() => {
      vi.doUnmock(CONTENT);
      vi.resetModules();
    });
    const pages = await import("../../helpers/pages");
    await expect(pages.renderRoute(FILE)).rejects.toThrow(
      "Colophon swatch #123456 is not a palette color in @markurtz/tokens",
    );
  });
});

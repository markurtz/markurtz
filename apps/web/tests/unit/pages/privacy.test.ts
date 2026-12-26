// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Privacy: its words, and its table's cells, where one written as a link is a link.
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { renderRoute } from "../../helpers/pages";

const FILE = "privacy.astro";
const CONTENT = "../../../src/lib/content";

describe("privacy.astro", { tags: ["sanity"] }, () => {
  test("shows its prose", async () => {
    expect((await renderRoute(FILE)).doc.querySelectorAll("main p").length).toBeGreaterThan(1);
  });

  test("a table with no rows stops the build", async () => {
    vi.resetModules();
    vi.doMock(CONTENT, async (real) => {
      const own = await real<typeof import("../../../src/lib/content")>();
      return {
        ...own,
        pageCopy: (name: string) => {
          const copy = own.pageCopy(name);
          return name === "privacy" ? { ...copy, rows: { ...copy.rows, collected: [] } } : copy;
        },
      };
    });
    onTestFinished(() => {
      vi.doUnmock(CONTENT);
      vi.resetModules();
    });
    const pages = await import("../../helpers/pages");
    await expect(pages.renderRoute(FILE)).rejects.toThrow(
      "Privacy's table needs its head and at least one row of what is collected",
    );
  });

  // Last: it draws the page over other words.
  test("a cell written as a link is one, marked as leaving the site; any other is its words", async () => {
    vi.resetModules();
    vi.doMock(CONTENT, async (real) => {
      const own = await real<typeof import("../../../src/lib/content")>();
      return {
        ...own,
        pageCopy: (name: string) => {
          const copy = own.pageCopy(name);
          const collected = [
            ["Page views", "[Cloudflare](https://www.cloudflare.com/)", "[not a link](x)"],
          ];
          return name === "privacy" ? { ...copy, rows: { ...copy.rows, collected } } : copy;
        },
      };
    });
    onTestFinished(() => {
      vi.doUnmock(CONTENT);
      vi.resetModules();
    });
    const pages = await import("../../helpers/pages");
    const cells = [...(await pages.renderRoute(FILE)).doc.querySelectorAll("tbody td")];
    expect(cells).toHaveLength(3);
    const link = cells[1]?.querySelector("a");
    expect(link?.getAttribute("href")).toBe("https://www.cloudflare.com/");
    expect(link?.getAttribute("rel")).toBe("noopener");
    expect(link?.textContent).toContain("Cloudflare");
    expect(link?.querySelector(".vh")).not.toBeNull();
    expect(cells[0]?.querySelector("a")).toBeNull();
    expect(cells[2]?.querySelector("a")).toBeNull();
    expect(cells[2]?.textContent?.trim()).toBe("[not a link](x)");
  });
});

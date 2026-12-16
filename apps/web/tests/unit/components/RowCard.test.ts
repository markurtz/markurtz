// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The row card base: facts line, title as the link the whole card follows, one line, anything
// more; a mark on the left, a picture on the right, one extra control at the right edge.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

const card = async (
  props: Record<string, unknown> = {},
  slots?: Record<string, string>,
): Promise<HTMLElement> =>
  (await mountSample("RowCard.astro", props, undefined, slots)).querySelector(
    "article",
  ) as HTMLElement;

describe("RowCard", { tags: ["sanity"] }, () => {
  test("fills its slots in order, the title the card's one link, the action at the edge", async () => {
    const c = await card();
    expect(c.className).toBe("card row x");
    expect(c.id).toBe("a-row");
    const body = c.querySelector(".row-body") as HTMLElement;
    expect([...body.children].map((el) => el.className)).toEqual([
      "row-top",
      "row-act",
      "row-title",
      "row-desc",
    ]);
    const a = c.querySelector(".row-title a") as HTMLAnchorElement;
    expect([a.className, a.getAttribute("href"), a.hasAttribute("rel")]).toEqual([
      "stretch",
      "x/",
      false,
    ]);
    expect(c.querySelector(".row-act button")?.textContent).toBe("Cite");
  });

  test("an outside link opens elsewhere, with screen-reader words before the title", async () => {
    const c = await card({ external: true, titleLead: "owner/" });
    const a = c.querySelector(".row-title a") as HTMLAnchorElement;
    expect(a.getAttribute("rel")).toBe("noopener");
    expect(a.querySelector(".vh")?.textContent).toBe("owner/");
    expect(a.querySelector(".ext")).not.toBeNull();
  });

  test("without a link the title is plain; a logo and a picture mark the card's shape", async () => {
    const c = await card(
      { href: undefined, id: undefined },
      { logo: '<span class="ltile"></span>', aside: "<img alt='' src='x.png'>" },
    );
    expect(c.hasAttribute("id")).toBe(false);
    expect(c.className).toBe("card row x row--logo row--aside");
    expect(c.querySelector(".row-title a")).toBeNull();
    expect(c.querySelector(".row-title")?.textContent?.trim()).toBe("A row");
    expect(c.querySelector(".row-top, .row-act")).toBeNull();
    expect(c.querySelector(".row-aside img")).not.toBeNull();
  });
});

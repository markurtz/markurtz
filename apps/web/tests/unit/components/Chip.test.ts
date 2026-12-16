// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The chip: a link or a plain fact, leading with an icon or a logo tile, in a small or a card size.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

const chip = async (
  props: Record<string, unknown> = {},
  words = "GuideLLM",
): Promise<HTMLElement> =>
  (await mountSample("Chip.astro", props, undefined, { default: words })).querySelector(
    ".chip",
  ) as HTMLElement;

describe("Chip", { tags: ["sanity"] }, () => {
  test("a chip that points somewhere is a link, led by its logo in a round tile", async () => {
    const c = await chip();
    expect(c.tagName).toBe("A");
    expect(c.className).toBe("chip chip--link chip--lead");
    expect(c.getAttribute("href")).toBe("software/#guidellm");
    expect(c.getAttribute("title")).toBe("GuideLLM");
    expect(c.hasAttribute("rel")).toBe(false);
    expect(c.querySelector(".chip-pic")).not.toBeNull();
    expect(c.querySelector(".chip-n")?.textContent?.trim()).toBe("GuideLLM");
  });

  test("a plain fact is no link and has no tile, just its icon", async () => {
    const c = await chip({ href: undefined, logo: undefined, label: undefined, icon: "pin" });
    expect(c.tagName).toBe("SPAN");
    expect(c.className).toBe("chip chip--fact");
    expect(c.querySelector(".chip-pic")).toBeNull();
    expect(c.querySelector("svg")).not.toBeNull();
    expect(c.hasAttribute("title")).toBe(false);
  });

  test("an icon can sit in the round tile when there's no logo", async () => {
    const c = await chip({ logo: undefined, pic: "book" });
    expect(c.className).toBe("chip chip--link chip--lead");
    expect(c.querySelector("span.chip-pic svg")).not.toBeNull();
  });

  test("the card size adds a second line, and an outside link says it leaves", async () => {
    const c = await chip({ href: "https://github.com/x", external: true, sub: "Code" }, "GitHub");
    expect(c.className).toBe("chip chip--link chip--lead chip--card");
    expect(c.getAttribute("rel")).toBe("noopener");
    expect(c.querySelector(".chip-t .chip-n")?.textContent?.trim()).toBe("GitHub");
    expect(c.querySelector(".chip-t small")?.textContent).toBe("Code");
    expect(c.lastElementChild?.className).toBe("vh");
  });

  test("a link can say more in its rel, and a plain fact never has one", async () => {
    const c = await chip({ href: "https://x.com/m", external: true, rel: "me noopener" });
    expect(c.getAttribute("rel")).toBe("me noopener");
    const f = await chip({ href: undefined, rel: "me" });
    expect(f.hasAttribute("rel")).toBe(false);
  });

  test("extra classes are kept", async () => {
    expect((await chip({ cls: "x" })).classList.contains("x")).toBe(true);
  });
});

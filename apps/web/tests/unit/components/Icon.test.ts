// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The icon component as a page renders it: a hidden drawing, or one that's announced by its label.
import Icon from "@markurtz/icons/Icon.astro";
import { icon } from "@markurtz/icons";
import { SPRITE_FILE } from "@markurtz/icons/sprite-file";
import { describe, expect, test } from "vitest";
import { renderComponent } from "../../helpers/render";

/** The component's SVG, parsed. */
const svgOf = async (props: Record<string, unknown>): Promise<SVGSVGElement> => {
  const html = await renderComponent(Icon, props);
  const doc = new DOMParser().parseFromString(html, "text/html");
  return doc.querySelector("svg") as SVGSVGElement;
};

describe("Icon", { tags: ["sanity"] }, () => {
  test("with no label it's hidden from screen readers and can't take focus", async () => {
    const svg = await svgOf({ name: "camera" });
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("role")).toBeNull();
    expect(svg.getAttribute("focusable")).toBe("false");
    expect(svg.classList.contains("icon-camera")).toBe(true);
  });

  test("with a label it's an image named by it, the label escaped", async () => {
    const svg = await svgOf({ name: "pin", label: 'Where "it" was' });
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toBe('Where "it" was');
    expect(svg.getAttribute("aria-hidden")).toBeNull();
  });

  test("a small icon draws its glyph from the sprite, an alias the glyph it names", async () => {
    const svg = await svgOf({ name: "studio" });
    expect(svg.innerHTML).toBe(`<use href="/${SPRITE_FILE}#camera"></use>`);
    expect(svg.classList.contains("icon-studio")).toBe(true);
  });

  test("a larger size is drawn inline, at its own detail", async () => {
    const lg = await renderComponent(Icon, { name: "camera", size: "lg" });
    expect(lg).toBe(icon("camera", "", "lg"));
    expect(lg).not.toBe(await renderComponent(Icon, { name: "camera" }));
  });
});

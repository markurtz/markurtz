// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The icon library's gallery page (development only), rendered the way the dev server renders it:
// every icon once, at its three sizes, under its category, with its other names and tags.
import { CATEGORIES, ICONS, glyph } from "@markurtz/icons";
import { describe, expect, test, vi } from "vitest";
import Gallery from "../../../../../packages/icons/src/astro/Gallery.astro";
import { renderComponent } from "../../helpers/render";

/** The page, parsed. */
const page = async (): Promise<Document> =>
  new DOMParser().parseFromString(await renderComponent(Gallery), "text/html");

/** The names of the icons the page in the test's document shows. */
const shown = (): (string | null)[] =>
  [...document.querySelectorAll("li:not([hidden]) code")].map((c) => c.textContent);

describe("the icon gallery", { tags: ["sanity"] }, () => {
  test("shows every icon once, by name, and counts them", async () => {
    const doc = await page();
    const names = [...doc.querySelectorAll("li code")].map((c) => c.textContent);
    expect(names).toEqual(ICONS.map((i) => i.name));
    expect(doc.title).toBe(`Icons · ${ICONS.length} glyphs`);
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex");
  });

  test("has a section for each category that holds an icon, in the set's order", async () => {
    const doc = await page();
    const used = CATEGORIES.filter((c) => ICONS.some((i) => i.category === c));
    expect([...doc.querySelectorAll("section > h2")].map((h) => h.textContent)).toEqual(used);
    for (const section of doc.querySelectorAll("section")) {
      const category = section.querySelector("h2")?.textContent;
      expect([...section.querySelectorAll("li code")].map((c) => c.textContent)).toEqual(
        ICONS.filter((i) => i.category === category).map((i) => i.name),
      );
    }
  });

  test("draws each icon at its three detail levels, hidden from screen readers", async () => {
    const doc = await page();
    for (const item of doc.querySelectorAll("li")) {
      const name = ICONS.find((i) => i.name === item.querySelector("code")?.textContent)?.name;
      const drawn = [...item.querySelectorAll(".sizes > span")];
      expect(drawn.map((s) => s.className.split(" ")[0])).toEqual(["sm", "md", "lg"]);
      for (const span of drawn) {
        const svg = span.querySelector("svg");
        expect(svg?.getAttribute("aria-hidden")).toBe("true");
        expect(svg?.classList.contains(`icon-${name}`)).toBe(true);
      }
    }
    // The three sizes are three drawings, not one repeated.
    const pin = [...doc.querySelectorAll("li")].find(
      (li) => li.querySelector("code")?.textContent === "pin",
    );
    const paths = [...(pin?.querySelectorAll("svg") ?? [])].map((s) => s.innerHTML);
    expect(new Set(paths).size).toBe(3);
    expect(new Set([glyph("pin", "sm"), glyph("pin", "md"), glyph("pin", "lg")]).size).toBe(3);
  });

  test("a typed word keeps the icons it names, by name, other name or tag", async () => {
    document.documentElement.innerHTML = await renderComponent(Gallery);
    // A script put in by innerHTML doesn't run; this is the page's own, run as a browser runs it.
    // oxlint-disable-next-line typescript/no-implied-eval, no-new-func -- the page's own script
    new Function(document.querySelector("body > script")?.textContent ?? "")();
    const find = document.querySelector("#find") as HTMLInputElement;
    const type = (text: string): void => {
      find.value = text;
      find.dispatchEvent(new Event("input"));
    };
    type("STUDIO");
    expect(shown()).toEqual(["camera"]);
    expect(document.querySelector("#said")?.textContent).toBe("1 shown");
    expect(
      [...document.querySelectorAll("section:not([hidden]) > h2")].map((h) => h.textContent),
    ).toEqual([ICONS.find((i) => i.name === "camera")?.category]);
    const tag = ICONS.find((i) => i.name === "pin")?.tags[0] ?? "";
    type(`pin ${tag}`);
    expect(shown()).toContain("pin");
    type("no-such-word");
    expect(shown()).toEqual([]);
    type("");
    expect(shown()).toHaveLength(ICONS.length);
    expect(document.querySelector("#said")?.textContent).toBe("");
  });

  test("the switch turns the page dark, then light again", async () => {
    document.documentElement.innerHTML = await renderComponent(Gallery);
    // oxlint-disable-next-line typescript/no-implied-eval, no-new-func -- the page's own script
    new Function(document.querySelector("body > script")?.textContent ?? "")();
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const button = document.querySelector("#theme") as HTMLButtonElement;
    button.click();
    expect(document.documentElement.dataset["theme"]).toBe("dark");
    button.click();
    expect(document.documentElement.dataset["theme"]).toBe("light");
    delete document.documentElement.dataset["theme"];
    vi.unstubAllGlobals();
  });

  test("a click on a name copies its tag, and says so", async () => {
    document.documentElement.innerHTML = await renderComponent(Gallery);
    // oxlint-disable-next-line typescript/no-implied-eval, no-new-func -- the page's own script
    new Function(document.querySelector("body > script")?.textContent ?? "")();
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue();
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const name = [...document.querySelectorAll("li code")].find((c) => c.textContent === "pin");
    (name as HTMLElement).click();
    await vi.waitFor(() =>
      expect(document.querySelector("#said")?.textContent).toBe('Copied <Icon name="pin" />'),
    );
    expect(writeText).toHaveBeenCalledWith('<Icon name="pin" />');
    writeText.mockRejectedValue(new Error("no"));
    (name as HTMLElement).click();
    await vi.waitFor(() =>
      expect(document.querySelector("#said")?.textContent).toBe(
        'Couldn\'t copy: <Icon name="pin" />',
      ),
    );
    vi.unstubAllGlobals();
  });

  test("lists an icon's other names and its tags", async () => {
    const doc = await page();
    for (const item of doc.querySelectorAll("li")) {
      const info = ICONS.find((i) => i.name === item.querySelector("code")?.textContent);
      const notes = [...item.querySelectorAll("small")].map((s) => s.textContent);
      expect(notes).toEqual([
        ...(info?.aliases.length ? [`also: ${info.aliases.join(", ")}`] : []),
        `tags: ${info?.tags.join(", ")}`,
      ]);
    }
  });
});

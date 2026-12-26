// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Rules every component keeps: each has a sample and a test file
// of its own, renders it, writes no style attribute (the CSP allows none), and gives every image an
// alt.
import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { COMPONENTS, SAMPLES, componentOf } from "../../helpers/components";
import { renderComponent } from "../../helpers/render";

const render = async (name: string): Promise<string> => {
  const s = SAMPLES[name];
  if (!s) throw new Error(`${name} has no sample in tests/helpers/components.ts`);
  return renderComponent(await componentOf(name), s.props, s.path, s.slots);
};

describe("every component", { tags: ["smoke"] }, () => {
  test.each(COMPONENTS)("%s has a sample and its own test file", (name) => {
    expect(SAMPLES[name]).toBeDefined();
    expect(existsSync(`tests/unit/components/${name.replace(".astro", ".test.ts")}`)).toBe(true);
  });

  test("no sample is left for a component that is gone", () => {
    expect(Object.keys(SAMPLES).toSorted()).toEqual([...COMPONENTS]);
  });

  test.each(COMPONENTS)(
    "%s renders with no style attribute on any element and an alt on every image",
    async (name) => {
      const html = await render(name);
      expect(html.length).toBeGreaterThan(0);
      document.body.innerHTML = html;
      // An embed code the reader copies may style its own frame: it is text in an attribute here.
      expect(document.querySelectorAll("[style]")).toHaveLength(0);
      const noAlt = [...document.querySelectorAll("img")].filter((i) => !i.hasAttribute("alt"));
      expect(noAlt.map((i) => i.outerHTML)).toEqual([]);
    },
  );
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A recipe's or a guide's steps: numbered buttons under their parts' names, the notes after them,
// and a photo beside a guide's step that has one.
import { describe, expect, test } from "vitest";
import { mountSample, PHOTO } from "../../helpers/components";

const headings = (body: HTMLElement): string[] =>
  [...body.querySelectorAll("h2, h3, h4")].map((h) => `${h.tagName} ${h.textContent?.trim()}`);

describe("CookSteps", { tags: ["sanity"] }, () => {
  test("lists each part's steps, then the notes and what the page adds", async () => {
    const body = await mountSample("CookSteps.astro");
    expect(headings(body)).toEqual(["H2 Steps", "H3 The dough", "H2 Notes"]);
    const steps = [...body.querySelectorAll<HTMLElement>(".rc-ol > .rc-step")];
    expect(steps.map((s) => [s.dataset["rcStep"], s.dataset["uses"]])).toEqual([
      ["1", "0"],
      ["2", "0"],
    ]);
    const done = steps[0]?.querySelector("button.rc-n");
    expect(done?.getAttribute("aria-pressed")).toBe("false");
    expect(done).toHaveAccessibleName(/1/);
    expect(body.querySelector(".guide-step")).toBeNull();
    expect(body.querySelector(".rc-note + .rc-source")).not.toBeNull();
  });

  test("a guide's headings sit a level lower, and a step with a photo shows it", async () => {
    const body = await mountSample("CookSteps.astro", {
      level: 3,
      notes: [],
      photo: (n: number) => (n === 2 ? PHOTO : undefined),
    });
    expect(headings(body)).toEqual(["H3 Steps", "H4 The dough"]);
    const boxes = [...body.querySelectorAll(".guide-step")];
    expect(boxes.map((b) => b.querySelectorAll("figure img:not(.pic-blur)").length)).toEqual([
      0, 1,
    ]);
    expect(boxes[1]?.querySelector("figcaption")?.textContent).toContain("2");
  });
});

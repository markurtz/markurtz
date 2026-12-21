// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A step's words: its ingredients with their amounts, timers as buttons, and tools, which link
// when the page gives them somewhere to go.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("CookStepWords", { tags: ["sanity"] }, () => {
  test("writes the step with its ingredient's amount and a timer button", async () => {
    const p = (await mountSample("CookStepWords.astro")).querySelector("p") as HTMLElement;
    expect(p.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Whisk the flour2 cups with a whisk for 2 minutes",
    );
    expect(p.querySelector(".amt--step")?.getAttribute("data-ing")).toBe("0");
    const timer = p.querySelector(".rc-timer") as HTMLElement;
    expect([timer.dataset["from"], timer.dataset["unit"], timer.dataset["step"]]).toEqual([
      "2",
      "minutes",
      "1",
    ]);
    expect(p.querySelector("a")).toBeNull();
  });

  test("links an ingredient or a tool when the page says where", async () => {
    const p = (
      await mountSample("CookStepWords.astro", {
        itemHref: () => "../flour/",
        toolHref: (name: string) => (name === "whisk" ? "../../toolkit/#whisk" : undefined),
      })
    ).querySelector("p") as HTMLElement;
    expect(
      [...p.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]),
    ).toEqual([
      ["flour", "../flour/"],
      ["whisk", "../../toolkit/#whisk"],
    ]);
  });

  test("an ingredient the list doesn't have, or with no amount, shows only what there is", async () => {
    const p = (
      await mountSample("CookStepWords.astro", {
        items: [{ name: "salt", optional: false }],
        step: {
          n: 2,
          uses: [],
          parts: [
            { kind: "ingredient", index: 0 },
            { kind: "ingredient", index: 5 },
          ],
        },
      })
    ).querySelector("p") as HTMLElement;
    expect([...p.querySelectorAll(".ing-name")].map((b) => b.textContent)).toEqual(["salt", ""]);
    expect(p.querySelector(".amt")).toBeNull();
  });
});

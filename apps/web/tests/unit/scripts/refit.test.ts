// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A priority timeline fitted again in the browser: the items a filter left move into fresh year
// groups by the build's rules, and the hidden ones wait outside them.
import { describe, expect, test } from "vitest";
import { initList, refitTimeline } from "../../../src/scripts/list";

const card = (id: string, year: number, p?: number, hidden = false): HTMLElement => {
  const li = document.createElement("li");
  li.id = id;
  li.dataset["year"] = String(year);
  if (p) li.dataset["p"] = String(p);
  li.hidden = hidden;
  return li;
};

describe("refitTimeline", { tags: ["sanity"] }, () => {
  test("fits the shown items into year groups and holds the hidden ones apart", () => {
    const box = document.createElement("div");
    const items = [
      card("big", 2024, 3),
      card("a", 2024),
      card("b", 2024),
      card("gone", 2024, 2, true),
      card("old", 2020),
      card("older", 2019, 2),
    ];
    refitTimeline(box, items);
    const groups = [...box.querySelectorAll("section")];
    expect(groups.map((g) => [g.id, g.getAttribute("aria-label")])).toEqual([
      ["y-2024", "2024"],
      ["y-2020", "2019 to 2020"],
    ]);
    const first = groups[0] as HTMLElement;
    expect([...first.querySelectorAll("li")].map((li) => [li.id, li.dataset["w"]])).toEqual([
      ["big", "6"],
      ["a", "3"],
      ["b", "3"],
    ]);
    // A joined row puts the higher priority left, with each card's place by date kept.
    expect(
      [...(groups[1] as HTMLElement).querySelectorAll("li")].map((li) => [li.id, li.dataset["o"]]),
    ).toEqual([
      ["older", "1"],
      ["old", "0"],
    ]);
    const holder = box.lastElementChild as HTMLElement;
    expect(holder.hidden).toBe(true);
    expect([...holder.children].map((li) => li.id)).toEqual(["gone"]);
    expect(first.querySelector("h2")?.textContent).toBe("2024");
  });

  test("a list with a priority timeline fits it again whenever its filters change", () => {
    document.body.innerHTML = `<div data-list><input id="q"><div data-ptl><section data-group><ul>
<li data-item data-year="2024" data-p="3" data-text="iceland">Iceland</li>
<li data-item data-year="2024" data-text="egypt">Egypt</li></ul></section></div></div>`;
    initList();
    const input = document.getElementById("q") as HTMLInputElement;
    input.value = "egypt";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const shown = [...document.querySelectorAll<HTMLElement>("[data-ptl] section li")];
    expect(shown.map((li) => [li.textContent, li.dataset["w"]])).toEqual([["Egypt", "3"]]);
    history.replaceState(null, "", location.pathname);
  });
});

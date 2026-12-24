// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A priority timeline fitted again in the browser: the items a filter left move into fresh groups
// under the chosen sort, by the build's rules (sub-groups under their own headings), and the
// hidden ones wait outside them.
import { describe, expect, test } from "vitest";
import { initList, refitTimeline, type SortInfo } from "../../../src/scripts/list";

const TIME: SortInfo = { id: "new", name: "new", phrase: "", subs: false, time: true, names: {} };

const card = (
  id: string,
  group: number,
  p?: number,
  hidden = false,
  sub?: readonly [string, number],
): HTMLElement => {
  const li = document.createElement("li");
  li.id = id;
  li.setAttribute("data-k-new", `${group} 0`);
  li.setAttribute("data-k-own", `${group} 0`);
  if (p) li.dataset["p"] = String(p);
  if (sub) [li.dataset["sub"], li.dataset["sr"]] = [sub[0], String(sub[1])];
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
    refitTimeline(box, items, TIME);
    const groups = [...box.querySelectorAll("section")];
    expect(groups.map((g) => [g.id, g.getAttribute("aria-label")])).toEqual([
      ["y-2024", "2024"],
      ["y-2020", "2020 to 2019"],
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

  test("a group's sub-groups get their own headings and rows, in order; an emptied one goes", () => {
    const box = document.createElement("div");
    const items = [
      card("chili", 100, 3, false, ["Beef", 1]),
      card("thighs", 100, 2, false, ["Chicken", 0]),
      card("stew", 100),
      card("ribs", 100, 1, true, ["Pork", 2]),
      card("beans", 99),
    ];
    refitTimeline(box, items, {
      ...TIME,
      id: "own",
      name: "course",
      time: false,
      subs: true,
      names: { "100": "Mains", "99": "Sides" },
    });
    const [mains, sides] = [...box.querySelectorAll("section")] as HTMLElement[];
    expect(mains?.className).toBe("rail rail--subs");
    expect(mains?.id).toBe("g-mains");
    expect(sides?.className).toBe("rail");
    expect(sides?.querySelector("[data-part]")).toBeNull();
    const parts = [...(mains as HTMLElement).querySelectorAll(":scope > [data-part]")];
    expect(
      parts.map((p) => [
        p.querySelector(".rail-s")?.textContent ?? null,
        [...p.querySelectorAll("li")].map((li) => [li.id, li.dataset["o"]]),
      ]),
    ).toEqual([
      [null, [["stew", "0"]]],
      ["Chicken", [["thighs", "0"]]],
      ["Beef", [["chili", "0"]]],
    ]);
    expect(mains?.querySelector(":scope > h2")?.textContent).toBe("Mains");
  });

  test("a year with more cards than the stylesheet names gives each its place for a phone", () => {
    const box = document.createElement("div");
    const items = Array.from({ length: 24 }, (_, i) => card(`c${i}`, 2022, i % 5 === 0 ? 3 : 1));
    refitTimeline(box, items, TIME);
    const places = [...box.querySelectorAll<HTMLElement>("section li")].map((li) => [
      li.dataset["o"],
      li.style.getPropertyValue("--o"),
    ]);
    expect(places).toHaveLength(24);
    for (const [o, v] of places) expect(v).toBe(o);
    expect(places.map(([o]) => Number(o)).toSorted((x, y) => x - y)).toEqual(
      Array.from({ length: 24 }, (_, i) => i),
    );
  });

  test("an even list keeps every item a third, three to a row", () => {
    const box = document.createElement("div");
    refitTimeline(box, [card("a", 1, 3), card("b", 1), card("c", 1, 2), card("d", 1)], TIME, true);
    expect([...box.querySelectorAll("li")].map((li) => li.dataset["w"])).toEqual([
      "2",
      "2",
      "2",
      "2",
    ]);
  });

  test("a list with a priority timeline fits it again whenever its filters change", () => {
    document.body.innerHTML = `<div data-list data-view="priority"><input id="q"><div data-groups>
<section data-group><ul>
<li data-item data-k-new="2024 0" data-p="3" data-text="iceland">Iceland</li>
<li data-item data-k-new="2024 1" data-text="egypt">Egypt</li></ul></section></div></div>`;
    initList();
    const input = document.getElementById("q") as HTMLInputElement;
    input.value = "egypt";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const shown = [...document.querySelectorAll<HTMLElement>("[data-groups] section li")];
    expect(shown.map((li) => [li.textContent, li.dataset["w"]])).toEqual([["Egypt", "3"]]);
    expect(document.querySelector("[data-groups]")?.hasAttribute("data-words")).toBe(false);
    // The list marked even fits its items as thirds.
    document.querySelector("[data-list]")?.setAttribute("data-even", "");
    history.replaceState(null, "", location.pathname);
    initList();
    expect(
      [...document.querySelectorAll<HTMLElement>("[data-groups] section li")].map(
        (li) => li.dataset["w"],
      ),
    ).toEqual(["2", "2"]);
    history.replaceState(null, "", location.pathname);
  });
});

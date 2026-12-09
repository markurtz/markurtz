// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
import { beforeEach, describe, expect, test } from "vitest";
import { describe as words, initList, matches } from "../../src/scripts/list";

const item = (attrs: Record<string, string>): HTMLElement => {
  const li = document.createElement("li");
  for (const [k, v] of Object.entries(attrs)) li.setAttribute(k, v);
  return li;
};

describe("list filters @sanity", () => {
  test("search, year and facets narrow together", () => {
    const el = item({
      "data-text": "sparse llama on gpus",
      "data-year": "2024",
      "data-f-kind": "paper preprint",
    });
    expect(matches(el, new URLSearchParams("q=Sparse"))).toBe(true);
    expect(matches(el, new URLSearchParams("q=sparse&year=2023"))).toBe(false);
    expect(matches(el, new URLSearchParams("kind=preprint"))).toBe(true);
    expect(matches(el, new URLSearchParams("kind=patent"))).toBe(false);
  });

  test("the count line says what narrowed the list", () => {
    expect(words(new URLSearchParams("kind=not-public&year=2021&q=bert"))).toEqual([
      "kind not public",
      "year 2021",
      "“bert”",
    ]);
  });
});

describe("the list on a page @sanity", () => {
  beforeEach(() => {
    history.replaceState(null, "", "/?q=bert");
    document.body.innerHTML = `<div data-list data-noun="papers">
      <input id="q"><p data-count></p><p data-empty hidden>None</p>
      <section data-group><ul>
        <li data-item data-text="obert" data-year="2022"></li>
        <li data-item data-text="sparse llama" data-year="2024"></li>
      </ul></section>
    </div>`;
  });

  test("applies the address on load and updates as you type", () => {
    initList();
    const [a, b] = [...document.querySelectorAll<HTMLElement>("[data-item]")];
    expect(a?.hidden).toBe(false);
    expect(b?.hidden).toBe(true);
    expect(document.querySelector("[data-count]")?.textContent).toBe("1 papers for “bert”");
    const input = document.querySelector<HTMLInputElement>("#q");
    if (!input) throw new Error("no input");
    input.value = "nothing";
    input.dispatchEvent(new Event("input"));
    expect(document.querySelector<HTMLElement>("[data-empty]")?.hidden).toBe(false);
    expect(location.search).toBe("?q=nothing");
  });
});

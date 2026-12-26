// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Studio's tag filter in the page: the address opens a tag's photos in place of the timeline, the
// menu changes it, the list's own filters narrow the tag's albums, and a tag the menu does not
// offer leaves the list as it is. Over Studio rendered with fixture tags.
import { afterEach, describe, expect, onTestFinished, test } from "vitest";
import { fakeScrollIntoView } from "../../helpers/stand-ins";
import { initList } from "../../../src/scripts/list";
import { initTagFilter } from "../../../src/scripts/tags";
import { withTaggedPhotos } from "../../helpers/tags";

/** Studio's list, rendered over the fixture tags, in the page at an address, its scripts on. */
const open = async (search = "", hash = ""): Promise<HTMLElement> => {
  const pages = await withTaggedPhotos(3, () => import("../../helpers/pages"));
  const { doc } = await pages.renderRoute("studio/index.astro");
  history.replaceState(null, "", `/studio/${search}${hash}`);
  document.body.innerHTML = doc.querySelector("[data-list]")?.outerHTML ?? "";
  initList();
  initTagFilter();
  return document.querySelector("[data-list]") as HTMLElement;
};

const set = (): HTMLElement => document.querySelector("#tag-penguin") as HTMLElement;
const albums = (): string[] =>
  [...set().querySelectorAll<HTMLElement>("[data-album]")]
    .filter((g) => !g.hidden)
    .map((g) => g.dataset["album"] ?? "");
const count = (): string => document.querySelector("[data-count]")?.textContent ?? "";
const empty = (): HTMLElement => document.querySelector("[data-empty]") as HTMLElement;
const menu = (): HTMLSelectElement => document.querySelector("select#tag") as HTMLSelectElement;

afterEach(() => {
  history.replaceState(null, "", "/");
});

describe("initTagFilter", { tags: ["sanity"] }, () => {
  test("with no tag in the address, the timeline shows and no tag's photos do", async () => {
    const list = await open();
    expect(list.classList.contains("is-tagged")).toBe(false);
    expect(set().classList.contains("is-on")).toBe(false);
    expect(menu().value).toBe("");
  });

  test("a tag in the address shows its photos by album, and the count names it", async () => {
    const list = await open("?tag=penguin");
    expect(list.classList.contains("is-tagged")).toBe(true);
    expect(set().classList.contains("is-on")).toBe(true);
    expect(albums()).toEqual(["tag-south", "tag-north"]);
    expect(count()).toBe("3 photos tagged penguin");
    expect(menu().value).toBe("penguin");
    expect(empty().hidden).toBe(true);
  });

  test("choosing a tag in the menu puts it in the address, and All tags takes it out", async () => {
    const list = await open();
    menu().value = "penguin";
    menu().dispatchEvent(new Event("change"));
    expect(location.search).toBe("?tag=penguin");
    expect(list.classList.contains("is-tagged")).toBe(true);
    menu().value = "";
    menu().dispatchEvent(new Event("change"));
    expect(location.search).toBe("");
    expect(list.classList.contains("is-tagged")).toBe(false);
    expect(set().classList.contains("is-on")).toBe(false);
  });

  test("a region picked in the filters narrows the tag's albums to that region", async () => {
    await open("?tag=penguin");
    (document.querySelector("[data-filters-open]") as HTMLElement).click();
    (document.querySelector(`[data-param="region"][data-value="europe"]`) as HTMLElement).click();
    (document.querySelector("[data-filters-show]") as HTMLElement).click();
    expect(location.search).toBe("?tag=penguin&region=europe");
    expect(albums()).toEqual(["tag-north"]);
    expect(count()).toBe("1 photo tagged penguin");
  });

  test("words narrow the tag's albums as they narrow the timeline", async () => {
    await open("?tag=penguin&q=south");
    expect(albums()).toEqual(["tag-south"]);
    expect(count()).toBe("2 photos tagged penguin");
  });

  test("when the other filters leave none of the tag's photos, the list says so", async () => {
    await open("?tag=penguin&q=nowhere");
    expect(albums()).toEqual([]);
    expect(count()).toBe("0 photos tagged penguin");
    expect(empty().hidden).toBe(false);
    (document.querySelector("[data-clear]") as HTMLElement).click();
    expect(location.search).toBe("");
    expect(document.querySelector("[data-list]")?.classList.contains("is-tagged")).toBe(false);
  });

  test("a tag the menu does not offer leaves the whole list, with the menu on All tags", async () => {
    const list = await open("?tag=walrus");
    expect(list.classList.contains("is-tagged")).toBe(false);
    expect(menu().value).toBe("");
    expect(empty().hidden).toBe(true);
  });

  test("a photo's tag link, which names the photos by fragment, scrolls to them", async () => {
    const scroll = fakeScrollIntoView();
    onTestFinished(() => {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    });
    await open("?tag=penguin", "#tag-penguin");
    expect(scroll).toHaveBeenCalledOnce();
    expect(scroll.mock.contexts[0]).toBe(set());
  });

  test("a page without the filter is left alone", () => {
    document.body.innerHTML = `<div data-list><p data-count>4 albums</p></div>`;
    initTagFilter();
    expect(count()).toBe("4 albums");
  });
});

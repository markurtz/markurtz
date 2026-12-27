// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment jsdom
import { afterEach, describe, expect, test } from "vitest";
import { dropRow, keepRow, keptRow } from "../../../../../src/site/panel/pictures/screen.ts";

/** Where the row is kept in the browser. */
const ROW_KEY = "manage:picture-row";

const ALBUM = "studio/albums/drake";

/** A list of two rows, the second with a words box, in the page. */
const list = (): HTMLElement => {
  const root = document.createElement("div");
  root.innerHTML = `
    <ul>
      <li data-row tabindex="0"><button data-focus="/f/a.jpg">Open</button></li>
      <li data-row tabindex="0">
        <button data-focus="/f/b.jpg">Open</button>
        <textarea></textarea>
        <input type="checkbox" />
      </li>
    </ul>
    <button id="out">Folders</button>`;
  document.body.append(root);
  return root;
};

afterEach(() => {
  document.body.replaceChildren();
  sessionStorage.clear();
});

describe("the row with the focus as the site's page goes", { tags: ["sanity"] }, () => {
  test("is kept by its picture, for this album and for a reload's time only", () => {
    const root = list();
    (root.querySelectorAll("[data-row]")[1] as HTMLElement).focus();
    keepRow(ALBUM, root, sessionStorage, 1000);
    expect(keptRow(ALBUM, sessionStorage, 2000)).toBe("/f/b.jpg");
    expect(keptRow("studio/albums/other", sessionStorage, 2000)).toBeUndefined();
    expect(keptRow(ALBUM, sessionStorage, 60_000)).toBeUndefined();
    dropRow();
    expect(keptRow(ALBUM, sessionStorage, 2000)).toBeUndefined();
  });

  test("a control in the row keeps its row; a box being typed in is the panel's to keep", () => {
    const root = list();
    (root.querySelector("input") as HTMLElement).focus();
    keepRow(ALBUM, root);
    expect(keptRow(ALBUM)).toBe("/f/b.jpg");
    (root.querySelector("textarea") as HTMLElement).focus();
    keepRow(ALBUM, root);
    expect(keptRow(ALBUM)).toBeUndefined();
  });

  test("nothing is kept with the focus outside the rows, or with no list drawn", () => {
    const root = list();
    (root.querySelectorAll("[data-row]")[0] as HTMLElement).focus();
    keepRow(ALBUM, root);
    (root.querySelector("#out") as HTMLElement).focus();
    keepRow(ALBUM, root);
    expect(sessionStorage.getItem(ROW_KEY)).toBeNull();
    keepRow(ALBUM, null);
    expect(keptRow(ALBUM)).toBeUndefined();
  });

  test("storage that can't be written keeps nothing and throws nothing", () => {
    const root = list();
    (root.querySelectorAll("[data-row]")[1] as HTMLElement).focus();
    const full = {
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    } as unknown as Storage;
    expect(() => keepRow(ALBUM, root, full)).not.toThrow();
    expect(() => keepRow(ALBUM, null, full)).not.toThrow();
    expect(() => dropRow(full)).not.toThrow();
  });

  test("what was kept and can't be read is nothing", () => {
    sessionStorage.setItem(ROW_KEY, "{");
    expect(keptRow(ALBUM)).toBeUndefined();
    sessionStorage.setItem(ROW_KEY, JSON.stringify({ album: ALBUM, id: 3, at: Date.now() }));
    expect(keptRow(ALBUM)).toBeUndefined();
    sessionStorage.setItem(ROW_KEY, JSON.stringify({ album: ALBUM, id: "/f/a.jpg", at: "now" }));
    expect(keptRow(ALBUM)).toBeUndefined();
  });
});

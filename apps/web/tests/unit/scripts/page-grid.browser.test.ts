// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A page's photo grid as a browser lays it out with the site's styles: photos at their spans,
// blocks at the rows their words need, so no two cells overlap and no block leaves a hole under
// it; on a phone every cell takes the whole width. In a real browser, because it measures.
import { describe, expect, test } from "vitest";
import "../../../src/styles/index.css";
import { initPageGrids, sizeBlocks } from "../../../src/scripts/page-grid";

/** A photo cell: its picture far larger than its cell, as a real one is. */
const photo = (cls: string): string =>
  `<li class="${cls}"><a href="#"><img alt="" width="3000" height="2000" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a></li>`;

const words = (n: number): string =>
  Array.from({ length: n }, () => "Words on the page.").join(" ");

/** A grid of photos and every kind of block, in a box this wide. */
const grid = (width: number): HTMLElement => {
  document.body.innerHTML = `<div class="pg-box" style="width:${width}px"><ul class="gallery pgrid" role="list">
    <li class="pg-b pg-3 pg-text" id="short"><div class="prose"><p>One line, see <a href="#map">the map</a>.</p></div></li>
    ${photo("pg-1 pg-l")}${photo("pg-1 pg-p")}${photo("pg-1 pg-l")}
    <li class="pg-b pg-1 pg-note" id="note"><aside class="prose"><p>${words(20)}</p></aside></li>
    ${photo("pg-2 pg-l")}
    <li class="pg-b pg-2 pg-place" id="card"><figure class="pg-card pg-mapcard"><svg class="pmap" viewBox="0 0 200 100"></svg><figcaption>Ushuaia → Port Lockroy</figcaption></figure></li>
    ${photo("pg-1 pg-l")}
    <li class="pg-b pg-3 pg-text" id="long"><div class="prose"><p>${words(80)}</p></div></li>
    ${photo("pg-2 pg-p")}${photo("pg-1 pg-l")}
  </ul></div>`;
  return document.querySelector("ul.pgrid") as HTMLElement;
};

const rects = (ul: HTMLElement): DOMRect[] =>
  [...ul.children].map((li) => li.getBoundingClientRect());

const overlaps = (a: DOMRect, b: DOMRect): boolean =>
  a.left < b.right - 0.5 &&
  b.left < a.right - 0.5 &&
  a.top < b.bottom - 0.5 &&
  b.top < a.bottom - 0.5;

const check = (ul: HTMLElement): void => {
  const all = rects(ul);
  for (const [i, a] of all.entries())
    for (const b of all.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
  const gap = Number.parseFloat(getComputedStyle(ul).rowGap);
  const columns = getComputedStyle(ul).gridTemplateColumns.split(" ").length;
  // A photo row is two thirds of a column tall, and is made of four of the grid's rows.
  const photoRow = ((ul.clientWidth - (columns - 1) * gap) / columns) * (2 / 3);
  const row = (photoRow - 3 * gap) / 4;
  // Each block holds its words, with less than a row to spare.
  for (const li of ul.querySelectorAll<HTMLElement>(".pg-b")) {
    const inner = (li.firstElementChild as HTMLElement).getBoundingClientRect().height;
    const area = li.getBoundingClientRect().height;
    expect(area).toBeGreaterThanOrEqual(inner - 0.5);
    expect(area - inner).toBeLessThan(row + gap);
  }
};

describe("page grid", { tags: ["sanity"] }, () => {
  test("desktop: three columns, nothing overlaps, blocks hold their words", () => {
    const ul = grid(1100);
    sizeBlocks();
    expect(getComputedStyle(ul).gridTemplateColumns.split(" ")).toHaveLength(3);
    check(ul);
    // A landscape photo one column wide is 3:2.
    const one = ul.children[1]?.getBoundingClientRect() as DOMRect;
    expect(one.width / one.height).toBeCloseTo(1.5, 1);
    // A one-line block is far shorter than a photo row.
    const short = document.querySelector("#short")?.getBoundingClientRect() as DOMRect;
    expect(short.height).toBeLessThan(one.height / 2);
    // A link in a block's words stays in its line, as a link, not a photo's tile.
    const link = document.querySelector("#short a") as HTMLElement;
    expect(getComputedStyle(link).display).toBe("inline");
    expect(getComputedStyle(link).cursor).not.toBe("zoom-in");
    const line = Number.parseFloat(getComputedStyle(link).lineHeight);
    expect((document.querySelector("#short p") as HTMLElement).offsetHeight).toBeLessThan(
      line * 1.5,
    );
    // A photo's link still fills its tile.
    expect(getComputedStyle(ul.children[1]?.firstElementChild as Element).display).toBe("block");
  });

  test("phone: every cell the whole width, nothing overlaps", () => {
    const ul = grid(358);
    sizeBlocks();
    expect(getComputedStyle(ul).gridTemplateColumns.split(" ")).toHaveLength(1);
    for (const r of rects(ul)) expect(Math.round(r.width)).toBe(358);
    check(ul);
  });

  test("without the script a block's rows still grow to hold it", () => {
    const ul = grid(1100);
    const all = rects(ul);
    for (const [i, a] of all.entries())
      for (const b of all.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
  });

  test("a grid is sized again when it changes width; a page with none has nothing to watch", async () => {
    const ul = grid(1100);
    const stop = initPageGrids();
    const box = ul.parentElement as HTMLElement;
    box.style.width = "358px";
    await new Promise((done) => setTimeout(done, 100));
    expect(ul.clientWidth).toBeLessThanOrEqual(358);
    check(ul);
    // Grown taller, not wider: nothing to do.
    ul.insertAdjacentHTML("beforeend", photo("pg-3 pg-l"));
    await new Promise((done) => setTimeout(done, 100));
    check(ul);
    // A grid hidden away has no width to size by.
    box.hidden = true;
    sizeBlocks();
    stop();
    document.body.innerHTML = "";
    initPageGrids()();
  });

  test.each([
    [0, 1],
    [40, 1],
    [41, 2],
    [88, 2],
    [89, 3],
  ])("with rows 40 tall and 8 apart, a block %i tall takes %i", (height, rows) => {
    // One column 276 wide: a photo row is 184, four rows of 40 with three gaps of 8.
    document.body.innerHTML = `<ul class="pgrid" style="all:unset;display:grid;grid-template-columns:276px;gap:8px;width:276px">
      <li class="pg-b" style="all:unset;display:block;height:${height}px"></li></ul>`;
    sizeBlocks();
    expect(document.querySelector<HTMLElement>(".pg-b")?.style.gridRowEnd).toBe(`span ${rows}`);
  });
});

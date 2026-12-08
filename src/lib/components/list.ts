// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The shared list template every list page uses (N-055), and the jump bar over each timeline,
 * ported from the mock's `components.mjs`.
 *
 * @module
 */

import { esc, icon, slug } from "../html";

/** One item in a list, as the page normalizes it from content. */
export interface ListItem {
  /** The full card; `withId` puts the item's id on it for in-page links. */
  render(withId: boolean): string;
  /** The highlight card for the pinned band. */
  renderCompact?(): string;
  /** The year the item sits under; 0 for items outside the timeline. */
  readonly year: number;
  /** The words search matches. */
  readonly text: string;
  /** Filter values by query parameter, such as `{ kind: ["library"] }`. */
  readonly facets: Readonly<Record<string, readonly string[]>>;
  /** Shown in the pinned band too. */
  readonly pinned?: boolean | undefined;
  /** The pinned band uses small cards. */
  readonly small?: boolean;
  /** An item outside the year groups (Software's closed-source stand-in). */
  readonly closed?: boolean;
}

/** One filter switch option: query parameter, value, label, and the parent section for sub-labels. */
export type Filter = readonly [param: string, value: string, label: string, parent?: string];

/** A group of items: label, the test for membership, its view, and whether it shows as a year rail. */
export type Group = readonly [
  label: string,
  test: (item: ListItem) => boolean,
  view?: string,
  asRail?: boolean,
];

/** What a list shows. */
export interface ListOptions {
  readonly noun: string;
  readonly items: readonly ListItem[];
  readonly filters?: readonly Filter[];
  readonly groups?: readonly Group[];
  readonly view?: string;
  readonly pinLabel?: string;
  readonly noPins?: boolean;
  readonly noCount?: boolean;
  readonly countPlain?: boolean;
  readonly empty?: readonly [string, string];
}

/** One stop on a jump bar. */
export interface JumpMark {
  readonly id: string;
  readonly label: string;
  readonly at: number;
  readonly n?: number;
}

/**
 * The jump bar over a timeline: one quiet mono line, "Jump to 2026 2025 …" (pick A, 2026-11-24).
 * Shown when there are at least three stops.
 */
export const jumpBar = (marks: readonly JumpMark[], label = "Jump to"): string =>
  marks.length < 3
    ? ""
    : `<nav class="jump tl-links" aria-label="${esc(label)}"><span class="tl-links-l">Jump to</span>${marks
        .map((m) => `<a href="#${m.id}" data-jump="${m.id}">${m.label}</a>`)
        .join("")}</nav>`;

/** Jump marks for groups labelled by year, newest first, placed on the span of years. */
export const yearMarks = (
  groups: readonly { id: string; year: number; n: number }[],
): JumpMark[] => {
  const ys = groups.map((g) => g.year);
  const hi = Math.max(...ys);
  const lo = Math.min(...ys);
  return groups.map((g) => ({
    id: g.id,
    label: String(g.year),
    n: g.n,
    at: hi === lo ? 0 : (hi - g.year) / (hi - lo),
  }));
};

const isYear = (label: string): boolean => /^\d{4}$/.test(label);

/** The class of a view's container. */
const viewCls = (v: string): string => (v === "rc" ? "view rc-one" : `view view--${v}`);

/** The data attributes the filters and search read from one item. */
const attrs = (i: ListItem): string =>
  ` data-item data-year="${i.year}" data-text="${esc(i.text.toLowerCase())}"${Object.entries(
    i.facets,
  )
    .map(([k, v]) => ` data-f-${k}="${esc(v.map(slug).join(" "))}"`)
    .join("")}`;

/**
 * The shared list template: a toolbar with the filters as one segmented switch (each option with
 * its count), search and a year menu, all kept in the address. Pinned work sits at the top as small
 * highlight cards; then every item appears at full size in the timeline, each year a large numeral
 * in a left rail beside its cards.
 */
export const listTemplate = ({
  noun,
  items,
  filters = [],
  groups,
  view = "grid",
  pinLabel = "Pinned",
  noPins = false,
  noCount = false,
  countPlain = false,
  empty = ["Nothing matches yet.", "Try another filter, or {clear}."],
}: ListOptions): string => {
  const years = [...new Set(items.map((i) => i.year).filter(Boolean))].toSorted((a, b) => b - a);
  const pinned = noPins ? [] : items.filter((i) => i.pinned);
  const grouped: readonly Group[] =
    groups ?? years.map((y): Group => [String(y), (i) => i.year === y]);
  const seg = filters
    .map(([param, value, label, parent]) => {
      const token = slug(value);
      const n = items.filter((i) => (i.facets[param] ?? []).map(slug).includes(token)).length;
      return { param, value: token, label, n, parent };
    })
    .filter(({ n }) => n > 0);
  const pinBlock = !pinned.length
    ? ""
    : `<section class="pin-band" data-pinned aria-label="${pinLabel}">
    <h2 class="pin-h">${icon("star")}${pinLabel}</h2>
    <ul class="view ${pinned[0]?.small ? "sc-grid" : "view--compact"}" role="list">${pinned.map((i) => `<li>${i.renderCompact?.() ?? ""}</li>`).join("")}</ul>
  </section>`;
  const marks = yearMarks(
    grouped
      .filter(([label, test]) => isYear(label) && items.some(test))
      .map(([label, test]) => ({
        id: `y-${label}`,
        year: Number(label),
        n: items.filter(test).length,
      })),
  );
  const body = grouped
    .map(([label, test, v = view, asRail]) => {
      const inGroup = items.filter(test);
      if (!inGroup.length) return "";
      const rail = asRail || isYear(label);
      return `<section class="${rail ? "rail" : "group"}"${isYear(label) ? ` id="y-${label}"` : ""} data-group aria-label="${esc(label)}">
    <h2 class="${rail ? "rail-y" : "group-h"}">${esc(label)}</h2>
    <ul class="${viewCls(v)}" role="list">${inGroup.map((i) => `<li${attrs(i)}>${i.render(true)}</li>`).join("")}</ul>
  </section>`;
    })
    .join("\n  ");
  const count = `<p class="count${noCount ? " vh" : ""}" data-count role="status">${items.length} ${noun}${countPlain ? "" : ", newest first"}</p>`;
  const jump = jumpBar(marks, "Jump to a year");
  // The count and the year links share one row (2026-11-24, A + B); with no count shown, the links sit alone.
  const row = jump ? `<div class="tl-row">${count}${jump}</div>` : count;
  return `<div class="list" data-list data-noun="${noun}"${countPlain ? " data-count-plain" : ""}>
  ${pinBlock}
  <div class="toolbar">
    ${
      seg.length
        ? `<div class="seg" role="group" aria-label="Filter ${noun}"><a href="?" aria-current="true">All<i>${items.length}</i></a>${seg
            .map(
              ({ param, value, label, n, parent }) =>
                `<a href="?${parent ? `section=${parent}&amp;` : ""}${param}=${value}" data-param="${param}" data-value="${value}"${parent ? ` data-parent="${parent}" class="seg-sub" hidden` : ""}>${label}<i>${n}</i></a>`,
            )
            .join("")}</div>`
        : ""
    }
    <form class="search-box tb-search" data-search role="search" action="" method="get">
      <label class="vh" for="q">Search ${noun}</label>${icon("search")}
      <input id="q" name="q" type="search" placeholder="Search ${noun}" autocomplete="off">
    </form>
    <div class="select"><label class="vh" for="year">Year</label>
      <select id="year" name="year"><option value="">All years</option>${years.map((y) => `<option>${y}</option>`).join("")}</select>
    </div>
  </div>
  ${row}
  ${body}
  <div class="empty" data-empty hidden>
    <p class="empty-h">${empty[0]}</p>
    <p>${empty[1].replace("{clear}", '<button class="link-btn" type="button" data-clear>clear all filters</button>')}</p>
  </div>
</div>`;
};

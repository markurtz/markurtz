// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The first screen's rows on their own: what a run of cards says it holds.
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test } from "vitest";
import type { PageView, Row } from "../../../../../src/site/panel/api.ts";
import { PageRows } from "../../../../../src/site/panel/structure/PageRows.tsx";

afterEach(cleanup);

const ROW: Row = { id: "body.0", kind: "cards", text: "as read" };

/** A page of the site's own, with one row. */
const pageOf = (data: unknown, address = "/about/"): PageView =>
  ({
    address,
    folder: address === "/" ? "" : "about",
    kind: address === "/" ? "home" : "about",
    stamp: "s1",
    title: "T",
    summary: "",
    rows: [ROW],
    doc: { body: [data] },
  }) as unknown as PageView;

const ignored = (): void => undefined;

/** What a run of cards' row says it holds. */
const said = (data: unknown, address?: string): string | undefined => {
  const page = pageOf(data, address);
  render(createElement(PageRows, { page, cameFrom: undefined, go: ignored, save: ignored }));
  const words = screen.getByRole("button", { name: /^Cards/ }).textContent?.replace(/^Cards/, "");
  cleanup();
  return words;
};

describe("what a run of cards holds, in words", { tags: ["smoke"] }, () => {
  test("a rule's kind by its nouns, and how many it shows", () => {
    expect(said({ cards: "talk" })).toBe("Every one of the talks");
    expect(said({ cards: "nothing" })).toBe("nothing");
    expect(said({ cards: "experience" })).toBe("Every one of the roles");
    expect(said({ cards: "experience", where: { school: false } })).toBe("Every one of the roles");
    expect(said({ cards: "experience", where: { school: true } })).toBe("Every one of the schools");
    // Home shows three of a rule with no limit, and its row says so.
    expect(said({ cards: "talk" }, "/")).toBe("Up to 3 of the talks");
    expect(said({ cards: "talk", limit: 5 }, "/")).toBe("Up to 5 of the talks");
  });

  test("those picked by hand, counted by what they are", () => {
    expect(said({ cards: ["/studio", "/"] })).toBe("2 pages");
    expect(said({ cards: ["/studio"] })).toBe("1 page");
    expect(said({ cards: ["/lab/projects/a"] })).toBe("1 project");
    expect(said({ cards: ["/professional/software/a", "/professional/software/b"] })).toBe(
      "2 projects",
    );
    expect(said({ cards: ["/professional/speaking/a"] })).toBe("1 talk");
    expect(said({ cards: ["/nowhere/a/b"] })).toBe("1 page");
    // None, or a row that can't be read: as the page's own reading has it.
    expect(said({ cards: [] })).toBe("as read");
    expect(said("x")).toBe("as read");
  });
});

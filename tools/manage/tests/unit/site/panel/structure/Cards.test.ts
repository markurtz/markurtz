// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A run of cards' screen on its own: its cards as written, and its "more" link as it is typed.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Edit, PageView, Row } from "../../../../../src/site/panel/api.ts";
import type { EditorProps } from "../../../../../src/site/panel/registry.ts";
import { CardsEditor } from "../../../../../src/site/panel/structure/Cards.tsx";

const PAGES = [
  { address: "/studio/", title: "Studio" },
  { address: "/about/", title: "About" },
  { address: "/blog/", title: "Blog" },
];

beforeEach(() => {
  vi.stubGlobal("fetch", async (url: string) =>
    Response.json(url.includes("/pages") ? PAGES : { kinds: [], entries: [] }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROW: Row = { id: "body.0", kind: "cards", text: "" };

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

/** Lets the reads on their way land. */
const settled = (): Promise<void> => act(() => new Promise<void>((done) => setTimeout(done, 5)));

/** Draws a run's screen; what it writes is heard. */
const draw = async (data: Record<string, unknown>) => {
  const save = vi.fn<(edits: readonly Edit[]) => void>();
  const props = { page: pageOf(data), row: ROW, save, onTyping: () => undefined };
  render(createElement(CardsEditor, props as unknown as EditorProps));
  await settled();
  return save;
};

const valueOf = (label: string): string => screen.getByLabelText<HTMLInputElement>(label).value;

describe("a run picked by hand, as written", { tags: ["sanity"] }, () => {
  test("an address, or one with its own words; what is neither is passed over", async () => {
    await draw({ cards: ["/studio", { "/about": "Who I am" }, { "/blog": "" }, {}, 3] });
    expect(screen.getByText("3 picked")).toBeTruthy();
    expect(valueOf("Words on Studio's card")).toBe("");
    expect(valueOf("Words on About's card")).toBe("Who I am");
    expect(valueOf("Words on Blog's card")).toBe("");
  });

  test("its more link in its two halves, both empty with none", async () => {
    await draw({ cards: ["/professional/software/a"], more: "[More](/x)" });
    expect([valueOf("Words"), valueOf("Address")]).toEqual(["More", "/x"]);
    cleanup();
    await draw({ cards: ["/professional/software/a"] });
    expect([valueOf("Words"), valueOf("Address")]).toEqual(["", ""]);
  });
});

/** Types one half of a link, `[More](/x)` before; what the screen says of it and what it writes. */
const typed = async (half: "Words" | "Address", value: string) => {
  const save = await draw({ cards: ["/professional/software/a"], more: "[More](/x)" });
  const box = screen.getByLabelText(half);
  fireEvent.change(box, { target: { value } });
  fireEvent.blur(box);
  await settled();
  return {
    said: screen.queryByRole("alert")?.textContent,
    wrote: save.mock.lastCall?.[0][0]?.value,
  };
};

describe("a run's more link, as typed", { tags: ["sanity"] }, () => {
  test.each([
    ["Words", "See all talks", "[See all talks](/x)"],
    ["Address", "/professional/speaking/", "[More](/professional/speaking/)"],
    ["Address", " /professional/speaking/ ", "[More](/professional/speaking/)"],
  ] as const)("%s can be %j", async (half, value, wrote) => {
    expect(await typed(half, value)).toEqual({ said: undefined, wrote });
  });

  test.each([
    // The words can't hold the mark that ends them.
    ["Words", "See [all] talks", "The words can't hold a ] mark."],
    // Nor the address a space or the mark that ends it.
    ["Address", "/professional/my talks/", "The address can't hold a space or a ) mark."],
    ["Address", "/talks/(old)", "The address can't hold a space or a ) mark."],
  ] as const)("%s can't be %j", async (half, value, said) => {
    expect(await typed(half, value)).toEqual({ said, wrote: undefined });
  });
});

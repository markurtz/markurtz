// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The library's tags to rename, merge and retire, and its people with their releases.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { LibraryTags, Previewed } from "../../../src/page/api.ts";
import { TagsPanel } from "../../../src/page/TagsPanel.tsx";
import { type Call, fakeBrowser, type Routes, show, tidyPage } from "../../helpers/page.ts";

afterEach(tidyPage);

const TAGS: LibraryTags = {
  who: [{ tag: "Ana", pictures: 3 }],
  what: [
    { tag: "Animals|Seal", pictures: 4 },
    { tag: "Animals|Seals", pictures: 1 },
  ],
  scene: [],
  keywords: [{ tag: "blue", pictures: 2 }],
  people: [
    { who: "Ana", pictures: 3, released: 1, blocked: ["b.jpg", "c.jpg"] },
    { who: "Ben", pictures: 1, released: 1, blocked: [] },
  ],
};

const panel = (routes: Routes) => {
  const calls: Call[] = fakeBrowser(routes);
  const previews: Previewed[] = [];
  const onSearch = vi.fn<(words: string) => void>();
  show(createElement(TagsPanel, { onPreview: (p: Previewed) => previews.push(p), onSearch }));
  return { calls, previews, onSearch };
};

/** Opens a panel by its summary. */
const open = (name: string): void => {
  const details = screen.getByText(name).closest("details") as HTMLDetailsElement;
  details.open = true;
  fireEvent(details, new Event("toggle"));
};

const ROUTES: Routes = {
  "GET /tags": () => [200, TAGS],
  "POST /tags/change": ({ body }) => [200, { id: "3", title: (body as { verb: string }).verb }],
};

describe("tags", { tags: ["smoke"] }, () => {
  test("reads the library's tags only when opened, and renames, merges and retires", async () => {
    const { calls, previews, onSearch } = panel(ROUTES);
    expect(calls.filter((c) => c.path === "/tags")).toEqual([]);
    open("Tags");
    expect(screen.getByText("Reading the library's tags…")).toBeTruthy();
    const seal = await screen.findByRole("checkbox", { name: "Animals|Seal" });
    expect(screen.getByText("Keywords: blue (2)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "4" }));
    expect(onSearch).toHaveBeenCalledWith("Animals|Seal");
    fireEvent.click(seal);
    fireEvent.change(screen.getByRole("textbox", { name: "New name" }), {
      target: { value: "Fur seal" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    await waitFor(() => expect(previews).toHaveLength(1));
    expect(calls.at(-1)?.body).toEqual({
      verb: "rename",
      tags: ["what|Animals|Seal"],
      into: "Fur seal",
    });
    // Picked tags clear once previewed.
    expect(screen.queryByRole("button", { name: "Retire" })).toBeNull();
    fireEvent.click(seal);
    fireEvent.click(screen.getByRole("checkbox", { name: "Animals|Seals" }));
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    await waitFor(() => expect(previews).toHaveLength(2));
    expect(calls.at(-1)?.body).toEqual({
      verb: "merge",
      tags: ["what|Animals|Seal", "what|Animals|Seals"],
      into: "",
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Ana" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Ana" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Ana" }));
    fireEvent.click(screen.getByRole("button", { name: "Retire" }));
    await waitFor(() => expect(previews).toHaveLength(3));
    expect(calls.at(-1)?.body).toEqual({ verb: "retire", tags: ["who|Ana"] });
  });

  test("says why a change or the reading failed", async () => {
    panel({
      "GET /tags": () => [200, { ...TAGS, keywords: [] }],
      "POST /tags/change": () => [400, { error: "say what the tags go into" }],
    });
    open("Tags");
    fireEvent.click(await screen.findByRole("checkbox", { name: "Ana" }));
    expect(screen.queryByText(/^Keywords/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    expect(await screen.findByText("say what the tags go into")).toBeTruthy();
    tidyPage();
    panel({ "GET /tags": () => [400, { error: "can't read" }] });
    open("People");
    expect(await screen.findByText("can't read")).toBeTruthy();
  });
});

describe("people", { tags: ["smoke"] }, () => {
  test("each with their releases and what is blocked; a click finds them", async () => {
    const { onSearch } = panel(ROUTES);
    open("People");
    expect(await screen.findByText("1 of 3 released")).toBeTruthy();
    expect(screen.getByText("Blocked: b.jpg, c.jpg")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Ben/ }));
    expect(onSearch).toHaveBeenCalledWith("Ben");
    // Closing and opening again keeps what was read.
    const details = screen.getByText("People").closest("details") as HTMLDetailsElement;
    details.open = false;
    fireEvent(details, new Event("toggle"));
    expect(screen.getByText("1 of 3 released")).toBeTruthy();
  });

  test("with no one tagged", async () => {
    panel({ "GET /tags": () => [200, { ...TAGS, people: [] }] });
    open("People");
    expect(await screen.findByText("No one is tagged yet.")).toBeTruthy();
  });
});

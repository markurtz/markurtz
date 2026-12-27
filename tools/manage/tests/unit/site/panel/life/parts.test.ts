// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// An entry's life in the panel: its Draft switch, what uses it, and Duplicate, Rename and Delete,
// each showing its plan first; the Draft mark and + New above a list; a new page from Search; and
// Duplicate under a row.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  goingTo,
  goOn,
  goTo,
  type Life,
  type PlannedChange,
  readLife,
} from "../../../../../src/site/panel/life/api.ts";
import {
  CopyRow,
  DetailsLife,
  EntryLife,
  NEW_TITLE_KEY,
  listsMake,
  openMade,
  PageLife,
  UsedIn,
  NewMenu,
  SearchNew,
} from "../../../../../src/site/panel/life/parts.tsx";
import { registerLife } from "../../../../../src/site/panel/life/index.ts";
import { LIFE, ONE, pictureUseWords, usedWords } from "../../../../../src/site/panel/life/words.ts";
import { menuOf, type ToolProps } from "../../../../../src/site/panel/registry.ts";
import type { PageView, Row } from "../../../../../src/site/panel/api.ts";

const GOING_MS = 60_000;

const LIFE_OF: Life = {
  pictures: [],
  address: "/lab/recipes/guacamole/",
  folder: "lab/recipes/guacamole",
  kind: "recipe",
  slug: "guacamole",
  draft: false,
  fixed: undefined,
  makes: [],
  usedBy: [
    {
      id: "u1",
      address: "/lab/recipes/chili/",
      title: "Chili",
      form: "cook",
      where: "the page's top",
    },
    { id: "u2", address: "/", title: "Home", form: "card", where: "Made in the lab" },
  ],
};

const CHANGE: PlannedChange = {
  id: "c1",
  address: "/lab/recipes/chili/",
  title: "Chili",
  form: "cook",
  where: "the page's top",
  change: "@./classic-guacamole{}",
};

/** One call the panel made: its path after the API's base, method and body. */
interface Call {
  readonly path: string;
  readonly method: string;
  readonly body: unknown;
}

/** The site's answers, by path start; each a body and a status, or a thrown error. */
type Answers = Record<string, { status?: number; body: unknown } | "throw" | "page">;

let calls: Call[] = [];
let answers: Answers = {};
let went: string[] = [];

beforeEach(() => {
  calls = [];
  went = [];
  answers = { "/life": { body: LIFE_OF } };
  sessionStorage.clear();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = url.replace("/_manage/api/site", "");
    calls.push({
      path,
      method: init?.method ?? "GET",
      body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    });
    const key = Object.keys(answers)
      .toSorted((a, b) => b.length - a.length)
      .find((k) => path.startsWith(k));
    const answer = key === undefined ? undefined : answers[key];
    if (answer === "throw") throw new Error("offline");
    // A proxy's own page, not the site's answer.
    if (answer === "page") return new Response("<p>Bad gateway</p>", { status: 502 });
    if (!answer) return new Response("nope", { status: 404, statusText: "Not Found" });
    return Response.json(answer.body, { status: answer.status ?? 200 });
  });
  vi.stubGlobal("location", { assign: (to: string) => went.push(to) });
  // Chromium answers a Promise here: an effect that passes it on breaks the panel.
  Element.prototype.scrollIntoView = vi.fn<() => Promise<void>>(
    async () => {},
  ) as unknown as () => void;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const entry = (over: Partial<Parameters<typeof EntryLife>[0]> = {}) => {
  const save = vi.fn<(edits: unknown) => void>();
  render(
    createElement(EntryLife, {
      address: LIFE_OF.address,
      title: "Guacamole",
      stamp: "s1",
      save,
      ...over,
    }),
  );
  return save;
};

const PAGE: PageView = {
  address: "/lab/recipes/",
  folder: "lab/recipes",
  file: "lab/recipes/page.yaml",
  stamp: "s1",
  doc: {},
  title: "Recipes",
  summary: "",
  rows: [],
};

describe("words", { tags: ["sanity"] }, () => {
  test("how a place uses a page, in a line", () => {
    const use = LIFE_OF.usedBy[1] as Life["usedBy"][number];
    expect(usedWords(use)).toBe("Card in Made in the lab");
    expect(usedWords({ ...use, form: "list" })).toBe("Listed in Made in the lab");
    expect(usedWords({ ...use, form: "cook" })).toBe("Used in its recipe");
    expect(usedWords({ ...use, form: "link" })).toBe("Link in Made in the lab");
  });
});

describe("EntryLife", { tags: ["sanity"] }, () => {
  test("reads the page's life by its address and its file's stamp", async () => {
    entry();
    await screen.findByRole("switch", { name: LIFE.draft });
    expect(calls[0]?.path).toBe("/life?address=%2Flab%2Frecipes%2Fguacamole%2F&version=s1");
  });

  test("the parts of a screen that ask together share one read; the next asks anew", async () => {
    const both = [readLife("/a/", "s1"), readLife("/a/", "s1"), readLife("/a/", "s2")];
    expect(both[1]).toBe(both[0]);
    await Promise.all(both);
    expect(calls.map((c) => c.path)).toEqual([
      "/life?address=%2Fa%2F&version=s1",
      "/life?address=%2Fa%2F&version=s2",
    ]);
    await readLife("/a/", "s1");
    expect(calls).toHaveLength(3);
  });

  test("shows nothing while its life is read, or when it can't be", async () => {
    answers = { "/life": { status: 500, body: { error: "no" } } };
    const { container } = render(
      createElement(EntryLife, {
        address: "/x/",
        title: "X",
        stamp: "s",
        save: vi.fn<(edits: unknown) => void>(),
      }),
    );
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(container.innerHTML).toBe("");
  });

  test("shows nothing when the tool can't be reached either", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    const { container } = render(
      createElement(EntryLife, {
        address: "/x/",
        title: "X",
        stamp: "s",
        save: vi.fn<(edits: unknown) => void>(),
      }),
    );
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(container.innerHTML).toBe("");
  });

  test("the Draft switch writes draft: true, and takes the key away when switched off", async () => {
    const save = entry();
    const sw = await screen.findByRole("switch", { name: LIFE.draft });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(sw.getAttribute("aria-describedby")).toBeTruthy();
    fireEvent.click(sw);
    expect(save).toHaveBeenLastCalledWith([{ path: ["draft"], value: true }]);
    cleanup();
    answers = { "/life": { body: { ...LIFE_OF, draft: true } } };
    const again = entry();
    const on = await screen.findByRole("switch", { name: LIFE.draft });
    expect(on.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(on);
    expect(again).toHaveBeenLastCalledWith([{ path: ["draft"], value: undefined }]);
  });

  test("Used by lists each page that names it, as a link", async () => {
    entry();
    const used = await screen.findByRole("region", { name: LIFE.usedBy });
    const links = within(used).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/lab/recipes/chili/", "/"]);
    expect(links[0]?.textContent).toContain("Chili");
    expect(links[0]?.textContent).toContain("Used in its recipe");
  });

  test("a place on the page itself reads as this page; none says so", async () => {
    answers = {
      "/life": {
        body: { ...LIFE_OF, usedBy: [{ ...LIFE_OF.usedBy[0], address: LIFE_OF.address }] },
      },
    };
    entry();
    const used = await screen.findByRole("region", { name: LIFE.usedBy });
    expect(within(used).getByRole("link").textContent).toContain(LIFE.page);
    cleanup();
    answers = { "/life": { body: { ...LIFE_OF, usedBy: [] } } };
    entry();
    expect(await screen.findByText(LIFE.usedByNone)).toBeTruthy();
  });

  test("a page of the site's own shows only what uses it", async () => {
    answers = { "/life": { body: { ...LIFE_OF, kind: undefined, slug: undefined } } };
    entry();
    await screen.findByRole("region", { name: LIFE.usedBy });
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("button", { name: LIFE.rename })).toBeNull();
  });

  test("each step opens its part below the row of steps, one at a time, and closes", async () => {
    entry();
    const dup = await screen.findByRole("button", { name: LIFE.duplicate });
    const ren = screen.getByRole("button", { name: LIFE.rename });
    expect(dup.getAttribute("aria-expanded")).toBe("false");
    expect(dup.getAttribute("aria-controls")).toBeNull();
    fireEvent.click(dup);
    expect(dup.getAttribute("aria-expanded")).toBe("true");
    const part = document.getElementById(dup.getAttribute("aria-controls") as string);
    expect(part?.textContent).toContain(LIFE.duplicateHelp);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    fireEvent.click(ren);
    expect(dup.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText(LIFE.duplicateHelp)).toBeNull();
    fireEvent.click(ren);
    expect(screen.queryByText(LIFE.renameHelp)).toBeNull();
  });

  test("Escape in an open step closes the step only, and its button takes the focus", async () => {
    entry();
    const del = await screen.findByRole("button", { name: LIFE.delete });
    fireEvent.click(del);
    const part = document.getElementById(
      del.getAttribute("aria-controls") as string,
    ) as HTMLElement;
    const outer = vi.fn<() => void>();
    document.addEventListener("keydown", outer);
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((f) => {
      f(0);
      return 0;
    });
    fireEvent.keyDown(part.querySelector("button") as HTMLElement, { key: "Escape" });
    expect(del.getAttribute("aria-expanded")).toBe("false");
    // The panel never hears it, so it stays on its screen.
    expect(outer).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(del);
    // Another key does nothing.
    fireEvent.click(del);
    const again = document.getElementById(del.getAttribute("aria-controls") as string);
    fireEvent.keyDown(again?.querySelector("button") as HTMLElement, { key: "a" });
    expect(del.getAttribute("aria-expanded")).toBe("true");
    raf.mockRestore();
    document.removeEventListener("keydown", outer);
  });
});

const openDuplicate = async () => {
  entry();
  fireEvent.click(await screen.findByRole("button", { name: LIFE.duplicate }));
  return screen.getByLabelText(LIFE.duplicateTitle) as HTMLInputElement;
};

describe("an entry just made", { tags: ["regression"] }, () => {
  test("opens its own page, on a screen of it when one is named", () => {
    const made = {
      address: "/lab/recipes/salsa/",
      folder: "lab/recipes/salsa",
      shows: "/lab/recipes/salsa/",
    };
    openMade(made);
    expect(went).toEqual(["/lab/recipes/salsa/"]);
    expect(sessionStorage.getItem("manage:place")).toBeNull();
    openMade(made, "details");
    expect(JSON.parse(sessionStorage.getItem("manage:place") as string)).toEqual({
      address: "/lab/recipes/salsa/",
      screen: { name: "row", row: "details" },
    });
  });
});

describe("Duplicate", { tags: ["sanity"] }, () => {
  test("copies as a draft under the title typed, then takes the site to the copy", async () => {
    answers["/duplicate"] = {
      body: { ok: true, address: "/x/", folder: "x", shows: "/lab/recipes/guacamole-2/" },
    };
    const box = await openDuplicate();
    expect(box.value).toBe("Guacamole");
    fireEvent.change(box, { target: { value: "Guacamole 2" } });
    fireEvent.click(screen.getByRole("button", { name: LIFE.duplicateGo }));
    await waitFor(() => expect(went).toEqual(["/lab/recipes/guacamole-2/"]));
    // A copy shown only as a card opens on its list, with the panel on the copy's screen.
    expect(JSON.parse(sessionStorage.getItem("manage:place") as string)).toEqual({
      address: "/lab/recipes/guacamole-2/",
      screen: { name: "row", row: "entry:x" },
    });
    expect(calls.at(-1)).toEqual({
      path: "/duplicate",
      method: "POST",
      body: { address: LIFE_OF.address, title: "Guacamole 2" },
    });
  });

  test("says why when the copy is refused, or the call fails", async () => {
    answers["/duplicate"] = { body: { ok: false, problems: { title: "a page needs a title" } } };
    await openDuplicate();
    fireEvent.click(screen.getByRole("button", { name: LIFE.duplicateGo }));
    expect((await screen.findByRole("alert")).textContent).toBe("a page needs a title");
    answers["/duplicate"] = { status: 400, body: { error: "no such page" } };
    fireEvent.click(screen.getByRole("button", { name: LIFE.duplicateGo }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(`${LIFE.failed}: no such page`),
    );
    expect(went).toEqual([]);
    // With the tool stopped it says so and can be tried again: the button isn't left busy.
    answers["/duplicate"] = "throw";
    fireEvent.click(screen.getByRole("button", { name: LIFE.duplicateGo }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(`${LIFE.failed}: offline`),
    );
    expect(screen.getByRole("button", { name: LIFE.duplicateGo })).toHaveProperty(
      "disabled",
      false,
    );
  });
});

const openRename = async () => {
  entry();
  fireEvent.click(await screen.findByRole("button", { name: LIFE.rename }));
  return screen.getByLabelText(LIFE.slug) as HTMLInputElement;
};

describe("Rename", { tags: ["sanity"] }, () => {
  const PLAN = {
    address: LIFE_OF.address,
    to: "/lab/recipes/classic-guacamole/",
    shows: "/lab/recipes/classic-guacamole/",
    slug: "classic-guacamole",
    changes: [CHANGE],
    stamp: "p1",
  };

  test("an entry that keeps its slug says why", async () => {
    answers = { "/life": { body: { ...LIFE_OF, fixed: "its files are on the media host" } } };
    entry();
    // Its Rename is off, with the reason as its hint: pressing it opens nothing.
    const ren = await screen.findByRole<HTMLButtonElement>("button", { name: LIFE.rename });
    expect(ren.disabled).toBe(true);
    expect(ren.title).toBe("It can't be renamed: its files are on the media host.");
    expect(ren.getAttribute("aria-expanded")).toBeNull();
    fireEvent.click(ren);
    expect(screen.queryByLabelText(LIFE.slug)).toBeNull();
  });

  test("shows the plan first, then moves it on its own step and goes there", async () => {
    answers["/rename"] = { body: PLAN };
    const box = await openRename();
    expect(box.value).toBe("guacamole");
    fireEvent.change(box, { target: { value: " classic-guacamole " } });
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    expect(await screen.findByText(PLAN.to)).toBeTruthy();
    expect(calls.at(-1)?.path).toBe(
      "/rename?address=%2Flab%2Frecipes%2Fguacamole%2F&slug=classic-guacamole",
    );
    const list = screen.getByRole("list", { name: LIFE.changes });
    expect(list.textContent).toContain("Chili");
    expect(list.textContent).toContain("@./classic-guacamole{}");
    expect(went).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: LIFE.renameGo("classic-guacamole") }));
    await waitFor(() => expect(went).toEqual([PLAN.shows]));
    expect(calls.at(-1)).toEqual({
      path: "/rename",
      method: "POST",
      body: { address: LIFE_OF.address, slug: "classic-guacamole", stamp: "p1" },
    });
  });

  test("Cancel puts the plan away and takes focus back to See what changes", async () => {
    answers["/rename"] = { body: PLAN };
    await openRename();
    fireEvent.click(screen.getByRole("button", { name: LIFE.renameCheck }));
    await screen.findByText(PLAN.to);
    fireEvent.click(screen.getByRole("button", { name: LIFE.cancel }));
    expect(screen.queryByText(PLAN.to)).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: LIFE.renameCheck })),
    );
    expect(calls.filter((c) => c.method === "POST")).toEqual([]);
  });

  test("a plan with nothing else to change says so; typing again clears it", async () => {
    answers["/rename"] = { body: { ...PLAN, changes: [] } };
    const box = await openRename();
    fireEvent.click(screen.getByRole("button", { name: LIFE.renameCheck }));
    expect(await screen.findByText(LIFE.renameNone)).toBeTruthy();
    fireEvent.change(box, { target: { value: "x" } });
    expect(screen.queryByText(LIFE.renameNone)).toBeNull();
  });

  test("each refused try says its own reason, the last one's gone as soon as it is asked", async () => {
    answers["/rename"] = { status: 400, body: { error: "a slug is lower case" } };
    const box = await openRename();
    fireEvent.click(screen.getByRole("button", { name: LIFE.renameCheck }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      `${LIFE.failed}: a slug is lower case`,
    );
    answers["/rename"] = {
      status: 400,
      body: { error: "/lab/recipes/coffee-table/ is taken by another page" },
    };
    fireEvent.change(box, { target: { value: "coffee-table" } });
    fireEvent.click(screen.getByRole("button", { name: LIFE.renameCheck }));
    // Gone while the new answer is asked.
    expect(screen.queryByRole("alert")).toBeNull();
    expect((await screen.findByRole("alert")).textContent).toBe(
      `${LIFE.failed}: /lab/recipes/coffee-table/ is taken by another page`,
    );
  });

  test("a file changed since shows the plan as it is now; other failures say why", async () => {
    answers["/rename"] = { body: PLAN };
    await openRename();
    fireEvent.click(screen.getByRole("button", { name: LIFE.renameCheck }));
    await screen.findByText(PLAN.to);
    answers["/rename"] = {
      status: 409,
      body: { error: "changed", plan: { ...PLAN, to: "/lab/recipes/now/" } },
    };
    fireEvent.click(screen.getByRole("button", { name: LIFE.renameGo("classic-guacamole") }));
    expect(await screen.findByText("/lab/recipes/now/")).toBeTruthy();
    expect(screen.getByText(LIFE.changed)).toBeTruthy();
    answers["/rename"] = { status: 400, body: { error: "the slug is taken" } };
    fireEvent.click(screen.getByRole("button", { name: LIFE.renameGo("classic-guacamole") }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      `${LIFE.failed}: the slug is taken`,
    );
    fireEvent.click(screen.getByRole("button", { name: LIFE.renameCheck }));
    await waitFor(() => expect(screen.queryByText("/lab/recipes/now/")).toBeNull());
    expect(went).toEqual([]);
  });
});

const openDelete = async () => {
  entry();
  fireEvent.click(await screen.findByRole("button", { name: LIFE.delete }));
};

describe("Delete", { tags: ["sanity"] }, () => {
  const PLAN = {
    address: LIFE_OF.address,
    title: "Guacamole",
    files: ["page.yaml", "recipe.cook"],
    hosted: 0,
    changes: [CHANGE],
    next: "/lab/recipes/",
    stamp: "d1",
  };

  test("shows what goes first, then takes it away on its own step and goes to its list", async () => {
    answers["/delete"] = { body: PLAN };
    await openDelete();
    fireEvent.click(screen.getByRole("button", { name: LIFE.deleteCheck }));
    expect(await screen.findByText("page.yaml, recipe.cook")).toBeTruthy();
    expect(screen.queryByRole("button", { name: LIFE.deleteCheck })).toBeNull();
    expect(screen.queryByText(LIFE.deleteHosted(0))).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: LIFE.deleteGo("Guacamole") }));
    await waitFor(() => expect(went).toEqual(["/lab/recipes/"]));
    expect(calls.at(-1)?.body).toEqual({ address: LIFE_OF.address, stamp: "d1" });
    // The panel opens on the list, not on the screen of the entry that is gone.
    expect(JSON.parse(sessionStorage.getItem("manage:place") as string)).toEqual({
      address: "/lab/recipes/",
      screen: { name: "page" },
    });
  });

  test("Cancel puts the plan away and takes focus back to See what goes", async () => {
    answers["/delete"] = { body: PLAN };
    await openDelete();
    fireEvent.click(screen.getByRole("button", { name: LIFE.deleteCheck }));
    await screen.findByText("page.yaml, recipe.cook");
    fireEvent.click(screen.getByRole("button", { name: LIFE.cancel }));
    expect(screen.queryByText("page.yaml, recipe.cook")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: LIFE.deleteCheck })),
    );
    expect(went).toEqual([]);
  });

  test("an answer that isn't the site's says its status", async () => {
    answers["/delete"] = "page";
    await openDelete();
    fireEvent.click(screen.getByRole("button", { name: LIFE.deleteCheck }));
    expect((await screen.findByRole("alert")).textContent).toBe(`${LIFE.failed}: 502`);
  });

  test("files on the media host are named; nothing else changing says so", async () => {
    answers["/delete"] = { body: { ...PLAN, hosted: 3, changes: [] } };
    await openDelete();
    fireEvent.click(screen.getByRole("button", { name: LIFE.deleteCheck }));
    expect(await screen.findByText(LIFE.deleteHosted(3))).toBeTruthy();
    expect(screen.getByText(LIFE.deleteNone)).toBeTruthy();
  });

  test("a file changed since shows the plan as it is now; other failures say why", async () => {
    answers["/delete"] = { status: 500, body: {} };
    await openDelete();
    fireEvent.click(screen.getByRole("button", { name: LIFE.deleteCheck }));
    expect((await screen.findByRole("alert")).textContent).toBe(`${LIFE.failed}: 500`);
    answers["/delete"] = { body: PLAN };
    fireEvent.click(screen.getByRole("button", { name: LIFE.deleteCheck }));
    await screen.findByText("page.yaml, recipe.cook");
    answers["/delete"] = {
      status: 409,
      body: { error: "changed", plan: { ...PLAN, files: ["page.yaml"] } },
    };
    fireEvent.click(screen.getByRole("button", { name: LIFE.deleteGo("Guacamole") }));
    expect(await screen.findByText(LIFE.changed)).toBeTruthy();
    expect(screen.getByText("page.yaml")).toBeTruthy();
    answers["/delete"] = { status: 404, body: { error: "gone" } };
    fireEvent.click(screen.getByRole("button", { name: LIFE.deleteGo("Guacamole") }));
    expect((await screen.findByRole("alert")).textContent).toBe(`${LIFE.failed}: gone`);
    expect(went).toEqual([]);
  });
});

const list = (life: Partial<Life>) => {
  answers = { "/life": { body: { ...LIFE_OF, ...life } } };
  const go = vi.fn<(to: unknown) => void>();
  const view = render(
    createElement(PageLife, {
      address: PAGE.address,
      page: PAGE,
      go,
    } as unknown as Parameters<typeof PageLife>[0]),
  );
  return { go, view };
};

describe("DetailsLife, PageLife and SearchNew", { tags: ["sanity"] }, () => {
  test("Details shows the page's own life", async () => {
    render(
      createElement(DetailsLife, {
        page: { ...PAGE, address: LIFE_OF.address, title: "Guacamole" },
        row: { id: "details", kind: "details", text: "" } as Row,
        save: vi.fn<(edits: unknown) => void>(),
        failed: [],
      } as unknown as Parameters<typeof DetailsLife>[0]),
    );
    expect(await screen.findByRole("switch", { name: LIFE.draft })).toBeTruthy();
  });

  test("a list page offers + New for each kind it lists, with no title carried", async () => {
    sessionStorage.setItem(NEW_TITLE_KEY, "Old");
    const { go } = list({ makes: ["post", "external"], kind: undefined });
    fireEvent.click(await screen.findByRole("button", { name: "+ New post" }));
    expect(go).toHaveBeenCalledWith({ name: "tool", tool: "new-post" });
    expect(sessionStorage.getItem(NEW_TITLE_KEY)).toBeNull();
    expect(screen.getByRole("button", { name: "+ New post elsewhere" })).toBeTruthy();
    expect(screen.queryByText(LIFE.draftMark)).toBeNull();
  });

  test("a list page leaves + New to its list's own New for the kind the list makes", async () => {
    answers = { "/life": { body: { ...LIFE_OF, makes: ["post", "external"], kind: undefined } } };
    render(
      createElement(PageLife, {
        address: "/blog/",
        page: {
          ...PAGE,
          address: "/blog/",
          kind: "blog",
          doc: { body: [{ cards: "post" }, null] },
        },
        go: vi.fn<(to: unknown) => void>(),
      } as unknown as Parameters<typeof PageLife>[0]),
    );
    expect(await screen.findByRole("button", { name: "+ New post elsewhere" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "+ New post" })).toBeNull();
    expect(listsMake(undefined).size).toBe(0);
  });

  test("a draft is marked; a kind with no words of its own goes by its name", async () => {
    list({ draft: true, makes: ["gizmo"] });
    expect(await screen.findByText(LIFE.draftMark)).toBeTruthy();
    expect(screen.getByRole("button", { name: "+ New gizmo" })).toBeTruthy();
  });

  test("a page that is no draft and lists nothing shows nothing", async () => {
    const { view } = list({});
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(view.container.innerHTML).toBe("");
  });

  test("Search offers a new page of any kind, called what was typed", () => {
    const go = vi.fn<(to: unknown) => void>();
    const { rerender } = render(createElement(SearchNew, { query: "", go }));
    // Nothing typed: New page opens the menu's New, with every kind.
    fireEvent.click(screen.getByRole("button", { name: `+ ${LIFE.newAny}` }));
    expect(go).toHaveBeenLastCalledWith({ name: "tool", tool: "new" });
    rerender(createElement(SearchNew, { query: "Biscuits", go }));
    const part = screen.getByRole("region", { name: LIFE.searchNew("Biscuits") });
    fireEvent.click(within(part).getByRole("button", { name: "New recipe" }));
    expect(go).toHaveBeenCalledWith({ name: "tool", tool: "new-recipe" });
    expect(sessionStorage.getItem(NEW_TITLE_KEY)).toBe("Biscuits");
  });

  test("New in the head's menu offers every kind, with no title carried", () => {
    const go = vi.fn<ToolProps["go"]>();
    sessionStorage.setItem(NEW_TITLE_KEY, "Old words");
    render(createElement(NewMenu, { address: "/", page: undefined, go, changed: 0 }));
    expect(screen.getAllByRole("button").length).toBe(Object.keys(ONE).length);
    fireEvent.click(screen.getByRole("button", { name: "New album" }));
    expect(go).toHaveBeenCalledWith({ name: "tool", tool: "new-album" });
    expect(sessionStorage.getItem(NEW_TITLE_KEY)).toBeNull();
    registerLife();
    expect(menuOf()[0]).toMatchObject({ id: "new", name: LIFE.newAny });
  });
});

const row = (kind: Row["kind"], id = "body.3"): Parameters<typeof CopyRow>[0] =>
  ({
    page: { ...PAGE, stamp: "s9" },
    row: { id, kind, text: "" },
    save: vi.fn<(edits: unknown) => void>(),
  }) as unknown as Parameters<typeof CopyRow>[0];

describe("CopyRow", { tags: ["sanity"] }, () => {
  test("copies a row after itself, by its place in the body", async () => {
    answers["/row/duplicate"] = { body: PAGE };
    render(createElement(CopyRow, row("text")));
    expect(screen.getByRole("button", { name: LIFE.copyBlock })).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: LIFE.copyRow }));
    });
    expect(calls.at(-1)).toEqual({
      path: "/row/duplicate",
      method: "POST",
      body: { address: PAGE.address, stamp: "s9", row: 3 },
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a section says it copies the rows under it; a failure says why", async () => {
    answers["/row/duplicate"] = { status: 409, body: { error: "changed" } };
    render(createElement(CopyRow, row("section", "body.0")));
    expect(screen.getByRole("button", { name: LIFE.copySection })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: LIFE.copyRow }));
    expect((await screen.findByRole("alert")).textContent).toBe(`${LIFE.failed}: changed`);
    answers["/row/duplicate"] = "throw";
    fireEvent.click(screen.getByRole("button", { name: LIFE.copyRow }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(`${LIFE.failed}: offline`),
    );
  });
});

/** A browser's storage that is switched off. */
const refuse = (): never => {
  throw new Error("no storage");
};

describe("a step the dev site's reload cuts short", { tags: ["sanity"] }, () => {
  test("goes on to where it was taking the site, once, while it is fresh", () => {
    expect(goOn()).toBe(false);
    goingTo("/lab/recipes/buns/", 1000);
    expect(goOn(2000)).toBe(true);
    expect(went).toEqual(["/lab/recipes/buns/"]);
    // A second reload before the new page loads still goes on.
    expect(goOn(2000)).toBe(true);
    went.length = 0;
    goingTo("/lab/recipes/buns/", 0);
    expect(goOn(GOING_MS + 1)).toBe(false);
    sessionStorage.setItem("manage:going", JSON.stringify({ address: 1, at: 0 }));
    expect(goOn(0)).toBe(false);
    vi.stubGlobal("location", {
      pathname: "/lab/recipes/buns/",
      assign: (to: string) => went.push(to),
    });
    goingTo("/lab/recipes/buns/", 0);
    expect(goOn(0)).toBe(false);
    expect(went).toEqual([]);
    expect(sessionStorage.getItem("manage:going")).toBeNull();
  });

  test("a note that can't be read or kept stops nothing: the panel still starts", () => {
    for (const kept of ["not a note", "null"]) {
      sessionStorage.setItem("manage:going", kept);
      expect(goOn(0)).toBe(false);
      expect(sessionStorage.getItem("manage:going")).toBeNull();
    }
    const spies = (["getItem", "setItem", "removeItem"] as const).map((name) =>
      vi.spyOn(Storage.prototype, name).mockImplementation(refuse),
    );
    goingTo("/lab/recipes/buns/", 0);
    expect(goOn(0)).toBe(false);
    for (const spy of spies) spy.mockRestore();
    expect(went).toEqual([]);
  });

  test("going to a page keeps the note until that page loads", () => {
    goTo("/lab/recipes/buns/", 5);
    expect(went).toEqual(["/lab/recipes/buns/"]);
    expect(JSON.parse(sessionStorage.getItem("manage:going") ?? "{}")).toEqual({
      address: "/lab/recipes/buns/",
      at: 5,
    });
  });

  test("a rename notes its new address while it runs, and forgets it when it fails", async () => {
    answers["/rename"] = {
      body: {
        address: LIFE_OF.address,
        to: "/lab/recipes/buns/",
        shows: "/lab/recipes/buns/",
        slug: "buns",
        changes: [],
        stamp: "p1",
      },
    };
    await openRename();
    fireEvent.click(screen.getByRole("button", { name: LIFE.renameCheck }));
    await screen.findByText(LIFE.renameNone);
    answers["/rename"] = { status: 400, body: { error: "taken" } };
    fireEvent.click(screen.getByRole("button", { name: LIFE.renameGo("buns") }));
    await screen.findByRole("alert");
    expect(sessionStorage.getItem("manage:going")).toBeNull();
  });

  test("with the tool stopped a rename says so and forgets where it was going", async () => {
    answers["/rename"] = {
      body: {
        address: LIFE_OF.address,
        to: "/lab/recipes/buns/",
        shows: "/lab/recipes/buns/",
        slug: "buns",
        changes: [],
        stamp: "p1",
      },
    };
    await openRename();
    fireEvent.click(screen.getByRole("button", { name: LIFE.renameCheck }));
    await screen.findByText(LIFE.renameNone);
    answers["/rename"] = "throw";
    fireEvent.click(screen.getByRole("button", { name: LIFE.renameGo("buns") }));
    expect((await screen.findByRole("alert")).textContent).toContain("offline");
    // Nothing was renamed: the next page load must not send the site to the new address.
    expect(sessionStorage.getItem("manage:going")).toBeNull();
    expect(went).toEqual([]);
  });
});

describe("Used in, for one picture", { tags: ["sanity"] }, () => {
  test("each place it shows links there; one nowhere says so", async () => {
    answers = {
      "/life": {
        body: {
          ...LIFE_OF,
          pictures: [
            { n: 1, address: "/", title: "Mark Kurtz", as: "cover" },
            { n: 1, address: "/lab/recipes/rolls/", title: "Rolls", as: "card" },
            { n: 2, address: "/lab/recipes/rolls/", title: "Rolls", as: "body" },
          ],
        },
      },
    };
    render(createElement(UsedIn, { address: "/", stamp: "s1", n: 1 }));
    const used = await screen.findByRole("region", { name: LIFE.usedIn });
    expect(
      within(used).getByRole("link", { name: "Portrait on Home and About" }).getAttribute("href"),
    ).toBe("/");
    expect(within(used).getByRole("link", { name: "Card picture for Rolls" })).toBeTruthy();
    cleanup();
    render(createElement(UsedIn, { address: "/", stamp: "s1", n: 3 }));
    expect(await screen.findByText(LIFE.notUsed)).toBeTruthy();
  });

  test("its words: a cover, a card, a run in a section or in the body", () => {
    const at = { n: 1, address: "/lab/projects/table/", title: "Table" };
    expect(pictureUseWords({ ...at, as: "cover" })).toBe("Cover of Table");
    expect(pictureUseWords({ ...at, as: "body", where: "Glue up" })).toBe("In Glue up on Table");
    expect(pictureUseWords({ ...at, as: "body" })).toBe("In the body of Table");
  });
});

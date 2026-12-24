// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The page's structure in the panel, over the tool's own routes and a copy of the site's content:
// rows under their sections, moved by the keyboard, added and taken out; the section, words and
// cards screens; a list page's entries, their order and the Table.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Hono } from "hono";
import { createElement } from "react";
import { parse } from "yaml";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { InputError } from "../../../../src/shared/job.ts";
import { localStorage as localHost } from "../../../../src/storage.ts";
import { siteApiOf } from "../../../../src/site/routes.ts";
import { type PageView, SITE_API } from "../../../../src/site/panel/api.ts";
import { Panel, type PanelProps } from "../../../../src/site/panel/Panel.tsx";
import { registerStructure } from "../../../../src/site/panel/structure/index.ts";
import { heldIn, marked, settle } from "../../../../src/site/panel/structure/editors.tsx";
import { entryOf, movedTo } from "../../../../src/site/panel/structure/EntryList.tsx";
import {
  bodyOf,
  cardsWords,
  dropGrip,
  keepGrip,
  moveEdit,
  moveNow,
  rowNow,
  savingBy,
  takeGrip,
} from "../../../../src/site/panel/structure/PageRows.tsx";
import { linkOf, picksIn } from "../../../../src/site/panel/structure/Cards.tsx";
import { nearest, placeAt } from "../../../../src/site/panel/structure/sortable.tsx";
import { siteCopy } from "../../../helpers/site.ts";

registerStructure();

let content = "";

/** The tool's site routes, over a fresh copy of the content, as the panel's fetch. */
const serve = (): void => {
  content = join(siteCopy(true), "src/content");
  const api = new Hono()
    .route(
      "/",
      siteApiOf({
        content,
        host: () => localHost(mkdtempSync(join(tmpdir(), "manage-host-"))),
        staged: mkdtempSync(join(tmpdir(), "manage-staged-")),
        saves: join(mkdtempSync(join(tmpdir(), "manage-saves-")), "saves.jsonl"),
      }),
    )
    .onError((e, c) => c.json({ error: e.message }, e instanceof InputError ? 400 : 500));
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
    api.request(url.replace(SITE_API, ""), init),
  );
};

/** A page's document, as its file holds it now. */
const doc = (folder: string): Record<string, unknown> =>
  parse(readFileSync(join(content, folder, "page.yaml"), "utf8")) as Record<string, unknown>;

/** A page's body rows. */
const body = (folder = ""): Record<string, unknown>[] =>
  doc(folder)["body"] as Record<string, unknown>[];

/** The cards a body row picks, as written. */
const cardsAt = (n: number, folder = ""): unknown[] => {
  const cards = body(folder)[n]?.["cards"];
  return Array.isArray(cards) ? cards : [];
};

/** A page's sections' titles, in order. */
const sections = (folder = ""): unknown[] =>
  body(folder)
    .filter((r) => "section" in r)
    .map((r) => r["section"]);

/** Writes a page into the content copy. */
const put = (folder: string, text: string): void =>
  writeFileSync(join(content, folder, "page.yaml"), text);

/** The panel at an address. */
const open = (address: string) => {
  const props: PanelProps = {
    address,
    onClose: vi.fn<() => void>(),
    onChanged: () => () => undefined,
    onKeys: () => undefined,
  };
  return render(createElement(Panel, props));
};

/** The page's list, once read. */
const rows = async () =>
  within(await screen.findByRole("list", { name: "What can change on this page" }));

const key = (el: Element, k: string, more: Partial<KeyboardEventInit> = {}) =>
  fireEvent.keyDown(el, { key: k, ...more });

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn<Element["scrollIntoView"]>();
  Element.prototype.setPointerCapture = vi.fn<Element["setPointerCapture"]>();
  vi.stubGlobal("innerWidth", 1440);
  serve();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  document.body.replaceChildren();
});

describe("helpers", { tags: ["smoke"] }, () => {
  test("an edit by place, made against the body the writes before left", () => {
    const shown = [{ section: "A" }, { text: "a" }, { section: "B" }, { section: "C" }];
    const now = [{ section: "B" }, { section: "A" }, { text: "a" }, { section: "C" }];
    // C last: it is still last; A after C: past the end now.
    expect(moveNow(shown, 3, 4, now)).toBeUndefined();
    expect(moveNow(shown, 0, 4, now)).toEqual({ path: ["body", 1], count: 2, moveTo: 2 });
    expect(moveNow(shown, 0, 2, shown)).toEqual(moveEdit(shown, 0, 2));
    expect(moveNow(shown, 0, 3, [{ section: "C" }])).toBeUndefined();
    expect(rowNow(shown, 1, [{ text: "a" }, { text: "x" }, { text: "a" }])).toBe(0);
    // Without the frame's own, they are made from the page shown, and none writes nothing.
    const save = vi.fn<(edits: readonly unknown[]) => void>();
    const page = { doc: { body: shown } } as unknown as PageView;
    savingBy(page, save, undefined)((p) => [{ path: ["body", bodyOf(p).length], insert: [{}] }]);
    savingBy(page, save, undefined)(() => undefined);
    expect(save.mock.calls).toEqual([[[{ path: ["body", 4], insert: [{}] }]]]);
  });

  test("a moved row's grip is kept for its page, for a moment, until the list is left", () => {
    keepGrip("/", 3, 1000);
    expect(takeGrip("/about/", 1000)).toBeUndefined();
    expect(takeGrip("/", 2000)).toBe(3);
    expect(takeGrip("/", 2000)).toBe(3);
    dropGrip();
    expect(takeGrip("/", 2000)).toBeUndefined();
    keepGrip("/", 3, 1000);
    expect(takeGrip("/", 60_000)).toBeUndefined();
    sessionStorage.setItem("manage:grip", "{");
    expect(takeGrip("/")).toBeUndefined();
    sessionStorage.setItem("manage:grip", JSON.stringify({ address: "/", at: "x", now: 1 }));
    expect(takeGrip("/", 2)).toBeUndefined();
  });

  test("held marks, the toolbar's marks, moves and picks", () => {
    const words = "Built ⟦in 2020⟧ here [confirm the year].";
    const held = heldIn(words);
    expect(held.map((h) => [h.text, h.guess])).toEqual([
      ["⟦in 2020⟧", true],
      ["[confirm the year]", false],
    ]);
    expect(settle(words, held[0] as never, true)).toBe("Built in 2020 here [confirm the year].");
    expect(settle(words, held[0] as never, false)).toBe("Built here [confirm the year].");
    expect(marked("a b", 2, 3, "bold")).toEqual({ words: "a **b**", start: 4, end: 5 });
    expect(marked("a", 0, 1, "link").words).toBe("[a](https://)");
    expect(marked("x\ny", 2, 3, "list")).toEqual({ words: "x\n- y", start: 2, end: 5 });
    expect(movedTo(["a", "b", "c"], 0, 3)).toEqual(["b", "c", "a"]);
    expect(movedTo(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(entryOf("entry:a/b")).toBe("a/b");
    expect(entryOf("body.1")).toBeUndefined();
    expect(moveEdit([{ section: "A" }, { text: "a" }, { section: "B" }], 0, 3)).toEqual({
      path: ["body", 0],
      count: 2,
      moveTo: 1,
    });
    expect(picksIn(["/a", { "/b": "Words" }, { "/c": "" }, {}, 3])).toEqual([
      { path: "/a" },
      { path: "/b", words: "Words" },
      { path: "/c" },
    ]);
    expect(picksIn("software")).toEqual([]);
    expect(linkOf("[More](/x)")).toEqual({ words: "More", address: "/x" });
    expect(linkOf(undefined)).toEqual({ words: "", address: "" });
    expect(cardsWords({ cards: "talk" })).toBe("Every one of the talks");
    expect(cardsWords({ cards: "nothing" })).toBe("nothing");
    expect(cardsWords({ cards: ["/studio", "/"] })).toBe("2 pages");
    expect(cardsWords({ cards: ["/lab/projects/a"] })).toBe("1 project");
    expect(cardsWords({ cards: ["/professional/software/a", "/professional/software/b"] })).toBe(
      "2 projects",
    );
    expect(cardsWords({ cards: ["/professional/speaking/a"] })).toBe("1 talk");
    expect(cardsWords({ cards: ["/nowhere/a/b"] })).toBe("1 pages");
    expect(cardsWords({ cards: "experience", where: { school: false } })).toBe(
      "Every one of the roles",
    );
    expect(cardsWords({ cards: "experience", where: { school: true } })).toBe(
      "Every one of the schools",
    );
    expect(cardsWords({ cards: "experience" })).toBe("Every one of the roles");
    expect(cardsWords({ cards: [] })).toBeUndefined();
    expect(cardsWords("x")).toBeUndefined();
    expect(
      placeAt(
        [
          { top: 0, height: 10 },
          { top: 10, height: 10 },
        ],
        16,
      ),
    ).toBe(2);
    expect(nearest([0, 2, 3], 1, 2)).toBe(2);
  });
});

describe("Home's rows", { tags: ["sanity"] }, () => {
  test("sections hold their rows; a section moves up by the keyboard, with its rows", async () => {
    open("/");
    const list = await rows();
    // Software's run comes first; the lab's projects are three too.
    expect(list.getAllByRole("button", { name: /3 projects/ })).toHaveLength(2);
    const items = list.getAllByRole("listitem");
    expect(items.some((li) => li.classList.contains("under"))).toBe(true);
    const grip = list.getByRole("button", { name: "Move Shared on stage and on air" });
    // Picked up, it goes down and back up, then down once more and is put back by Escape.
    key(grip, " ");
    expect(screen.getByText(/Shared on stage and on air picked up/)).toBeTruthy();
    key(grip, "ArrowDown");
    key(grip, "ArrowUp");
    expect(screen.getByText("Shared on stage and on air put back where it was.")).toBeTruthy();
    key(grip, "ArrowDown");
    key(grip, "Escape");
    // Put down where it was, it stays.
    key(grip, " ");
    key(grip, " ");
    key(grip, "Enter");
    key(grip, "Tab");
    // Picked up and left, it is put down where it was.
    key(grip, " ");
    fireEvent.blur(grip);
    expect(grip.getAttribute("aria-pressed")).toBe("false");
    // Nothing moved yet.
    expect(body().filter((r) => "section" in r)[2]?.["section"]).toBe("Shared on stage and on air");
    key(grip, " ");
    key(grip, "ArrowUp");
    key(grip, "x");
    key(grip, " ");
    await waitFor(() =>
      expect(body().filter((r) => "section" in r)[1]?.["section"]).toBe(
        "Shared on stage and on air",
      ),
    );
    expect(screen.getByText(/Shared on stage and on air: before Built in the open\./)).toBeTruthy();
    // Its grip has the focus where it landed, as it will once the site's reload draws it anew.
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("aria-label")).toBe(
        "Move Shared on stage and on air",
      ),
    );
    // The focus going on elsewhere forgets it; the panel taken down (no next part) keeps it.
    const moved = document.activeElement as HTMLElement;
    fireEvent.blur(moved);
    expect(takeGrip("/")).toBeDefined();
    fireEvent.blur(moved, { relatedTarget: document.body });
    expect(takeGrip("/")).toBeUndefined();
  });

  test("Alt with an arrow, twice with the write answered between: two moves, one grip", async () => {
    open("/");
    const grip = (await rows()).getByRole("button", { name: "Move Captured on the road" });
    key(grip, "ArrowUp", { altKey: true });
    await waitFor(() => expect(sections().at(-2)).toBe("Captured on the road"));
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("aria-label")).toBe("Move Captured on the road"),
    );
    key(document.activeElement as HTMLElement, "ArrowUp", { altKey: true });
    await waitFor(() => expect(sections().at(-3)).toBe("Captured on the road"));
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("aria-label")).toBe("Move Captured on the road"),
    );
    // The focus going from one grip to another keeps the one kept; to any other part, it goes.
    const other = screen.getByRole("button", { name: "Move Shared on stage and on air" });
    fireEvent.blur(document.activeElement as HTMLElement, { relatedTarget: other });
    expect(takeGrip("/")).toBeDefined();
  });

  test("moves faster than the writes: each moves the row it names", async () => {
    open("/");
    const list = await rows();
    const grip = list.getByRole("button", { name: "Move Written between projects" });
    // Up twice before the first write answers: the second asks for a place the first already
    // took it past, so it writes nothing, and no other section moves in its stead.
    key(grip, "ArrowUp", { altKey: true });
    key(grip, "ArrowUp", { altKey: true });
    await waitFor(() => expect(sections().at(-2)).toBe("Written between projects"));
    await act(() => new Promise((r) => setTimeout(r, 200)));
    expect(sections().slice(-3)).toEqual([
      "Made in the lab",
      "Written between projects",
      "Captured on the road",
    ]);
  });

  test("Alt with an arrow moves a section at once; a row that stays has no grip", async () => {
    open("/");
    const list = await rows();
    const grip = list.getByRole("button", { name: "Move Written between projects" });
    key(grip, "ArrowUp", { altKey: true });
    await waitFor(() => expect(sections().at(-2)).toBe("Written between projects"));
    const button = (await rows()).getByRole("button", { name: /^Section\s*Made in the lab/ });
    key(button, "ArrowDown", { altKey: true });
    key(button, "x", { altKey: true });
    await waitFor(() => expect(sections().at(-3)).toBe("Made in the lab"));
    // Its cards stay with their section: no grip.
    expect(list.queryByRole("button", { name: /^Move Cards/ })).toBeNull();
  });

  test("dragging a section drops it where the pointer lets go", async () => {
    open("/");
    const list = await rows();
    // jsdom draws nothing, so every row sits at the top: a pointer far down is past them all.
    const grip = list.getByRole("button", { name: "Move Built in the open" });
    fireEvent.pointerDown(grip, { button: 0, pointerId: 1 });
    fireEvent.pointerMove(grip, { pointerId: 1, clientY: 5000 });
    fireEvent.pointerUp(grip, { pointerId: 1 });
    await waitFor(() => expect(sections().at(-1)).toBe("Built in the open"));
    fireEvent.pointerDown(grip, { button: 2, pointerId: 1 });
    fireEvent.pointerMove(grip, { pointerId: 1, clientY: 0 });
    fireEvent.pointerUp(grip, { pointerId: 1 });
    fireEvent.pointerCancel(grip, { pointerId: 1 });
    fireEvent.blur(grip);
  });

  test("+ Add a row: a section of one kind's cards, the newest three", async () => {
    open("/");
    await rows();
    const add = screen.getByRole("button", { name: "Add a row" });
    fireEvent.click(add);
    const form = screen.getByRole("form", { name: "Add a row" });
    // Escape closes the form, and Add opens it again.
    fireEvent.keyDown(form, { key: "x" });
    fireEvent.keyDown(form, { key: "Escape" });
    expect(screen.queryByRole("form", { name: "Add a row" })).toBeNull();
    fireEvent.click(add);
    fireEvent.click(screen.getByRole("radio", { name: "Section of albums" }));
    const submit = screen.getByRole("button", { name: "Section of albums" });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "More travel" } });
    fireEvent.click(submit);
    await waitFor(() =>
      expect(body().slice(-2)).toEqual([{ section: "More travel" }, { cards: "album", limit: 3 }]),
    );
    // The new row's screen shows; back on the list, Cancel closes the form.
    fireEvent.click(await screen.findByRole("button", { name: "Back to Mark Kurtz" }));
    const again = await screen.findByRole("button", { name: "Add a row" });
    fireEvent.click(again);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(again);
  });
});

describe("the cards screen", { tags: ["sanity"] }, () => {
  test("hand-picked: take one off, add one, reorder, and its see-all link", async () => {
    open("/");
    fireEvent.click(
      (await rows()).getAllByRole("button", { name: /3 projects/ })[0] as HTMLElement,
    );
    const off = await screen.findByRole("button", { name: "Take speculators off" });
    fireEvent.click(off);
    await waitFor(() => expect(body()[5]?.["cards"]).toHaveLength(2));
    const search = await screen.findByRole("searchbox", { name: "Add a card" });
    fireEvent.change(search, { target: { value: "git-versioned" } });
    fireEvent.click(await screen.findByRole("button", { name: /^git-versioned/ }));
    await waitFor(() => expect(cardsAt(5).at(-1)).toBe("/professional/software/git-versioned"));
    fireEvent.change(search, { target: { value: "no such title at all" } });
    expect(screen.getByText("Nothing matches.")).toBeTruthy();
    const grip = await screen.findByRole("button", { name: "Move guidellm" });
    key(grip, "ArrowUp", { altKey: true });
    await waitFor(() => expect(cardsAt(5)[0]).toBe("/professional/software/guidellm"));
    fireEvent.change(screen.getByLabelText("Words"), { target: { value: "All the software" } });
    await waitFor(() =>
      expect(body()[5]?.["more"]).toBe("[All the software](/professional/software)"),
    );
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: "/professional" } });
    await waitFor(() => expect(body()[5]?.["more"]).toBe("[All the software](/professional)"));
    fireEvent.change(screen.getByLabelText("Words"), { target: { value: "" } });
    await waitFor(() => expect(body()[5]?.["more"]).toBeUndefined());
  });

  test("clicks faster than the writes: each lands on the cards the one before left", async () => {
    open("/");
    fireEvent.click(
      (await rows()).getAllByRole("button", { name: /3 projects/ })[0] as HTMLElement,
    );
    const search = await screen.findByRole("searchbox", { name: "Add a card" });
    fireEvent.change(search, { target: { value: "git-versioned" } });
    const add = await screen.findByRole("button", { name: /^git-versioned/ });
    // Taken off, then added and moved, all before the first write answers: the cards as shown
    // are still three.
    fireEvent.click(screen.getByRole("button", { name: "Take llm-compressor off" }));
    fireEvent.click(add);
    key(screen.getByRole("button", { name: "Move speculators" }), "ArrowUp", { altKey: true });
    // The same card twice, and moved once gone: each finds it gone and writes nothing.
    fireEvent.click(screen.getByRole("button", { name: "Take llm-compressor off" }));
    key(screen.getByRole("button", { name: "Move llm-compressor" }), "ArrowDown", { altKey: true });
    await waitFor(() =>
      expect(cardsAt(5)).toEqual([
        "/professional/software/speculators",
        "/professional/software/guidellm",
        "/professional/software/git-versioned",
      ]),
    );
    expect(screen.queryByText(/past the end/)).toBeNull();
  });

  test("a draft and an address no page has are marked; doors take their own words", async () => {
    const home = readFileSync(join(content, "page.yaml"), "utf8");
    put(
      "",
      home.replace(
        "      - /professional/software/speculators\n",
        "      - /professional/software/speculators\n      - /professional/software/gone\n",
      ),
    );
    const draft = join(content, "professional/software/guidellm/page.yaml");
    writeFileSync(draft, `draft: true\n${readFileSync(draft, "utf8")}`);
    open("/");
    fireEvent.click((await rows()).getByRole("button", { name: /4 projects/ }));
    expect(await screen.findByText("Not found")).toBeTruthy();
    expect(await screen.findByText("Draft")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to Mark Kurtz" }));
    fireEvent.click((await rows()).getByRole("button", { name: /3 pages/ }));
    const words = await screen.findByLabelText("Words on Studio's card");
    fireEvent.change(words, { target: { value: "Photos." } });
    await waitFor(() => expect(cardsAt(2)[2]).toEqual({ "/studio": "Photos." }));
    fireEvent.change(words, { target: { value: " " } });
    await waitFor(() => expect(cardsAt(2)[2]).toBe("/studio"));
  });

  test("by rule: how many, and picked by hand from the newest", async () => {
    const home = readFileSync(join(content, "page.yaml"), "utf8");
    put("", `${home}  - section: Talks\n  - cards: talk\n    where: { org: neural-magic }\n`);
    open("/");
    fireEvent.click((await rows()).getByRole("button", { name: /Every one of the talks/ }));
    expect(await screen.findByText(/Narrowed to org: neural-magic/)).toBeTruthy();
    const limit = screen.getByLabelText("How many");
    fireEvent.change(limit, { target: { value: "2" } });
    await waitFor(() => expect(body().at(-1)?.["limit"]).toBe(2));
    fireEvent.change(limit, { target: { value: "none" } });
    await waitFor(() => expect(body().at(-1)?.["limit"]).toBeUndefined());
    const hand = screen.getByRole("button", { name: "Pick by hand" });
    await waitFor(() => expect((hand as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(hand);
    await waitFor(() => expect(Array.isArray(body().at(-1)?.["cards"])).toBe(true));
    expect(body().at(-1)?.["where"]).toBeUndefined();
  });
});

describe("a list page", { tags: ["sanity"] }, () => {
  test("its entries in order: Alt and an arrow moves one, written as each entry's order", async () => {
    open("/professional/software/");
    const list = within(await screen.findByRole("list", { name: "software" }));
    expect(screen.getByText(/Drag to set their order/)).toBeTruthy();
    const first = list.getAllByRole("button", { name: /^(?!Move )/ })[0] as HTMLElement;
    const name = first.textContent ?? "";
    key(first, "ArrowDown", { altKey: true });
    await waitFor(
      () =>
        expect(
          within(screen.getByRole("list", { name: "software" })).getAllByRole("button", {
            name: /^(?!Move )/,
          })[1]?.textContent,
        ).toBe(name),
      // The move is written, then the list read again: on a loaded machine that takes a while.
      { timeout: 5000 },
    );
    // A card-only entry opens its own screen; Back returns to the list.
    fireEvent.click(first);
    expect(await screen.findByRole("heading", { level: 2 })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    expect(await screen.findByRole("list", { name: "software" })).toBeTruthy();
  });

  test("a card-only entry's screen: its card's title and summary, kept over a write beside it", async () => {
    open("/professional/software/");
    const list = within(await screen.findByRole("list", { name: "software" }));
    fireEvent.click(list.getByRole("button", { name: /^guidellm/ }));
    const folder = "professional/software/guidellm";
    const summary = await screen.findByLabelText("Summary");
    fireEvent.change(summary, { target: { value: "Benchmarks." } });
    await waitFor(() => expect(doc(folder)["summary"]).toBe("Benchmarks."));
    // Its facts wrote the file meanwhile: the title still lands.
    const file = join(content, folder, "page.yaml");
    writeFileSync(file, `${readFileSync(file, "utf8")}# changed\n`);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "GuideLLM" } });
    await waitFor(() => expect(doc(folder)["title"]).toBe("GuideLLM"));
    // A write that can't be sent leaves the file as it was.
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Gone" } });
    await act(() => new Promise((r) => setTimeout(r, 700)));
    expect(doc(folder)["title"]).toBe("GuideLLM");
  });

  test("a failed write of the order says why, and reads them again", async () => {
    open("/professional/software/");
    const list = within(await screen.findByRole("list", { name: "software" }));
    const grip = list.getAllByRole("button", { name: /^Move / })[0] as HTMLElement;
    const stale = join(content, "professional/software/guidellm/page.yaml");
    writeFileSync(stale, `${readFileSync(stale, "utf8")}# changed\n`);
    key(grip, "ArrowDown", { altKey: true });
    expect(await screen.findByText(/changed since the panel read it/)).toBeTruthy();
  });

  test("its list's screen: filters on the list, and the Table", async () => {
    open("/professional/software/");
    fireEvent.click(await screen.findByRole("button", { name: "Table" }));
    const role = await screen.findByRole("checkbox", { name: "Built at" });
    fireEvent.click(role);
    await waitFor(() =>
      expect(body("professional/software")[0]?.["filters"]).not.toContain("role"),
    );
    fireEvent.click(role);
    await waitFor(() => expect(body("professional/software")[0]?.["filters"]).toContain("role"));
    const table = await screen.findByRole("table");
    const title = within(table).getAllByRole("textbox")[0] as HTMLInputElement;
    fireEvent.change(title, { target: { value: "A new name" } });
    await waitFor(
      () =>
        expect(
          ["llm-compressor", "guidellm", "speculators"].some(
            (s) => doc(`professional/software/${s}`)["title"] === "A new name",
          ),
        ).toBe(true),
      { timeout: 3000 },
    );
  });

  test("Professional: each section's roles or schools, in order", async () => {
    open("/professional/");
    const lists = await screen.findAllByRole("list", { name: "experience" });
    expect(lists.length).toBeGreaterThan(1);
    expect(
      within(lists[0] as HTMLElement).getAllByRole("button", { name: /^Move / }).length,
    ).toBeGreaterThan(0);
  });

  test("posts list newest first, with no grips", async () => {
    open("/blog/");
    expect(await screen.findByText("Listed newest first, by date.")).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: /post/ })).queryAllByRole("button", {
        name: /^Move /,
      }),
    ).toEqual([]);
  });

  test("entries that can't be read say why", async () => {
    const api = new Hono().get("*", (c) => c.json({ error: "no entries" }, 500));
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      url.includes("/entries") ? api.request(url, init) : real(url, init),
    );
    open("/professional/software/");
    expect(await screen.findByText("Couldn't read the entries: no entries")).toBeTruthy();
  });
});

describe("sections and words", { tags: ["sanity"] }, () => {
  test("About: a section's title, the words' toolbar and held marks, moves and Remove", async () => {
    put(
      "about",
      "title: About\nbody:\n  - section: Hi\n  - text: Built ⟦in 2020⟧ here [confirm the year].\n  - section: More\n  - text: Second.\n  - section: Find me elsewhere\n",
    );
    open("/about/");
    fireEvent.click((await rows()).getByRole("button", { name: /^Section\s*More/ }));
    const title = await screen.findByLabelText("Title");
    expect(screen.getByText("1 row under it.")).toBeTruthy();
    fireEvent.change(title, { target: { value: "Later" } });
    await waitFor(() => expect(body("about")[2]).toEqual({ section: "Later" }));
    fireEvent.change(title, { target: { value: " " } });
    fireEvent.click(screen.getByRole("button", { name: "Move down" }));
    await waitFor(() => expect(body("about").at(-1)?.["text"]).toBe("Second."));
    fireEvent.click(screen.getByRole("button", { name: "Move up" }));
    await waitFor(() => expect(body("about")[2]?.["section"]).toBe("Later"));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove 2 rows" }));
    await waitFor(() => expect(body("about")).toHaveLength(3));

    fireEvent.click((await rows()).getByRole("button", { name: /^Text/ }));
    const words = (await screen.findByRole("textbox", { name: "Words" })) as HTMLTextAreaElement;
    fireEvent.click(screen.getAllByRole("button", { name: "Confirm" })[0] as HTMLElement);
    await waitFor(() =>
      expect(body("about")[1]?.["text"]).toBe("Built in 2020 here [confirm the year]."),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(body("about")[1]?.["text"]).toBe("Built in 2020 here."));
    words.setSelectionRange(0, 5);
    fireEvent.mouseDown(screen.getByRole("button", { name: "Bold" }));
    fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    await waitFor(() => expect(body("about")[1]?.["text"]).toBe("**Built** in 2020 here."));
    // The heading stays where it is.
    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    fireEvent.click((await rows()).getByRole("button", { name: /^Section\s*Hi/ }));
    expect(await screen.findByText("Where this page needs it: it stays.")).toBeTruthy();
  });

  test("held words removed; a list made", async () => {
    put(
      "about",
      "title: About\nbody:\n  - section: Hi\n  - text: Here ⟦maybe⟧ now\n  - section: Find\n",
    );
    open("/about/");
    fireEvent.click((await rows()).getByRole("button", { name: /^Text/ }));
    await screen.findByRole("textbox", { name: "Words" });
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0] as HTMLElement);
    await waitFor(() => expect(body("about")[1]?.["text"]).toBe("Here now"));
    const words = screen.getByRole("textbox", { name: "Words" }) as HTMLTextAreaElement;
    words.setSelectionRange(0, 4);
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    await waitFor(() => expect(body("about")[1]?.["text"]).toBe("- Here now"));
  });

  test("an entry's page: a tip, a width, a note added, and cards from their first pick", async () => {
    const folder = "lab/projects/queen-bed";
    put(
      folder,
      `${readFileSync(join(content, folder, "page.yaml"), "utf8").replace(/\nbody:[\s\S]*$/, "\n")}body:\n  - text: Words.\n`,
    );
    open(`/${folder}/`);
    fireEvent.click((await rows()).getByRole("button", { name: /^Text/ }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Set apart as a tip" }));
    await waitFor(() => expect(body(folder)[0]).toEqual({ note: "Words." }));
    fireEvent.click(await screen.findByRole("radio", { name: "2 columns" }));
    await waitFor(() => expect(body(folder)[0]).toEqual({ note: "Words.", width: 2 }));
    fireEvent.click(screen.getByRole("radio", { name: "3 columns" }));
    await waitFor(() => expect(body(folder)[0]).toEqual({ note: "Words." }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Set apart as a tip" }));
    await waitFor(() => expect(body(folder)[0]).toEqual({ text: "Words." }));

    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Add a row" }));
    fireEvent.click(screen.getByRole("radio", { name: "Note" }));
    fireEvent.change(screen.getByLabelText("Words"), { target: { value: "Mind the glue." } });
    fireEvent.submit(screen.getByRole("form", { name: "Add a row" }));
    await waitFor(() => expect(body(folder)[1]).toEqual({ note: "Mind the glue." }));

    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Add a row" }));
    fireEvent.click(screen.getByRole("radio", { name: "Cards" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Studio/ }));
    await waitFor(() => expect(body(folder)[2]).toEqual({ cards: ["/studio"] }));
    // With one card left, it can't be taken off, nor moved: picked up, it stays down.
    const off = await screen.findByRole("button", { name: "Take Studio off" });
    expect((off as HTMLButtonElement).disabled).toBe(true);
    const grip = screen.getByRole("button", { name: "Move Studio" });
    key(grip, " ");
    key(grip, "x");
    expect(grip.getAttribute("aria-pressed")).toBe("false");

    // A section and words, added at the end.
    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Add a row" }));
    fireEvent.click(screen.getByRole("radio", { name: "Section" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Build" } });
    fireEvent.submit(screen.getByRole("form", { name: "Add a row" }));
    await waitFor(() => expect(body(folder)[3]).toEqual({ section: "Build" }));
    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Add a row" }));
    fireEvent.click(screen.getByRole("radio", { name: "Text" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Words" }), { target: { value: "Cut." } });
    fireEvent.submit(screen.getByRole("form", { name: "Add a row" }));
    await waitFor(() => expect(body(folder)[4]).toEqual({ text: "Cut." }));
  });

  test("a section on a page laid out by time: its dates and places", async () => {
    const folder = "studio/albums/antarctica";
    put(
      folder,
      `${readFileSync(join(content, folder, "page.yaml"), "utf8")}  - section: Day one\n    from: 2024-12-24\n`,
    );
    open(`/${folder}/`);
    fireEvent.click((await rows()).getByRole("button", { name: /^Section\s*Day one/ }));
    const to = await screen.findByLabelText("To");
    expect((screen.getByLabelText("From") as HTMLInputElement).value).toBe("2024-12-24");
    fireEvent.change(to, { target: { value: "2024-12-25" } });
    await waitFor(() => expect(body(folder).at(-1)?.["to"]).toBe("2024-12-25"));
    fireEvent.change(to, { target: { value: "" } });
    await waitFor(() => expect(body(folder).at(-1)?.["to"]).toBeUndefined());
    const places = screen.getByLabelText("Places");
    fireEvent.change(places, { target: { value: "Port Lockroy\n\n Neko Harbour " } });
    await waitFor(() =>
      expect(body(folder).at(-1)?.["places"]).toEqual(["Port Lockroy", "Neko Harbour"]),
    );
    fireEvent.change(places, { target: { value: "" } });
    await waitFor(() => expect(body(folder).at(-1)?.["places"]).toBeUndefined());
    act(() => undefined);
  });
});

describe("the Table", { tags: ["sanity"] }, () => {
  test("each entry's title, date, labels, pin and draft, written to its own file", async () => {
    open("/professional/software/");
    fireEvent.click(await screen.findByRole("button", { name: "Table" }));
    const table = within(await screen.findByRole("table"));
    const folder = "professional/software/guidellm";
    const was = doc(folder)["title"];
    fireEvent.change(table.getByRole("textbox", { name: `Title: ${String(was)}` }), {
      target: { value: " " },
    });
    const date = table.getByRole("textbox", { name: "Date: guidellm" });
    fireEvent.change(date, { target: { value: "2023" } });
    await waitFor(() => expect(doc(folder)["date"]).toBe(2023));
    fireEvent.change(date, { target: { value: "2023-05" } });
    await waitFor(() => expect(doc(folder)["date"]).toBe("2023-05"));
    const pin = table.getByRole("checkbox", { name: "Pinned: guidellm" });
    fireEvent.click(pin);
    await waitFor(() => expect(doc(folder)["pin"]).toBeUndefined());
    fireEvent.click(table.getByRole("checkbox", { name: "Draft: guidellm" }));
    await waitFor(() => expect(doc(folder)["draft"]).toBe(true));
    const select = table
      .getAllByRole("combobox")
      .find((c) => c.getAttribute("aria-label")?.endsWith(": guidellm")) as HTMLSelectElement;
    const other = [...select.options].find((o) => o.value && o.value !== select.value);
    fireEvent.change(select, { target: { value: other?.value } });
    await waitFor(() =>
      expect(JSON.stringify(doc(folder)["facts"])).toContain(String(other?.value)),
    );
    // A card-only entry's details open from its row.
    fireEvent.click(table.getByRole("button", { name: "Details: guidellm" }));
    expect(await screen.findByRole("heading", { name: "guidellm" })).toBeTruthy();
  });

  test("a write refused for a changed file says so; a page of its own links to it", async () => {
    open("/blog/");
    fireEvent.click(await screen.findByRole("button", { name: "Table" }));
    const table = within(await screen.findByRole("table"));
    expect(table.getAllByRole("link").length).toBeGreaterThan(0);
    const posts = join(content, "blog/posts");
    const folder = readdirSync(posts)
      .filter((f) => !f.startsWith("_") && !f.endsWith(".yaml"))
      .toSorted()
      .at(-1) as string;
    const title = String(doc(`blog/posts/${folder}`)["title"]);
    const file = join(posts, folder, "page.yaml");
    writeFileSync(file, `${readFileSync(file, "utf8")}# changed\n`);
    fireEvent.change(table.getByRole("textbox", { name: `Title: ${title}` }), {
      target: { value: "Renamed" },
    });
    expect(
      await screen.findByText(/changed outside the panel/, undefined, { timeout: 3000 }),
    ).toBeTruthy();
    // A write that can't be sent says why.
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    fireEvent.change(table.getByRole("textbox", { name: `Title: ${title}` }), {
      target: { value: "Again" },
    });
    expect(await screen.findByText(/offline/, undefined, { timeout: 3000 })).toBeTruthy();
  });
});

describe("other pages' rows", { tags: ["sanity"] }, () => {
  test("a list page adds a section of words; a page of prose a section or words", async () => {
    open("/professional/software/");
    fireEvent.click(await screen.findByRole("button", { name: "Add a row" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Also" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Words" }), {
      target: { value: "More." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Section of words" }));
    await waitFor(() =>
      expect(body("professional/software").slice(-2)).toEqual([
        { section: "Also" },
        { text: "More." },
      ]),
    );
    cleanup();
    open("/colophon/");
    fireEvent.click(await screen.findByRole("button", { name: "Add a row" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Last" } });
    fireEvent.submit(screen.getByRole("form", { name: "Add a row" }));
    await waitFor(() => expect(body("colophon").at(-1)).toEqual({ section: "Last" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Back/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Add a row" }));
    fireEvent.click(screen.getByRole("radio", { name: "Text" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Words" }), {
      target: { value: "The end." },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Add a row" }));
    await waitFor(() => expect(body("colophon").at(-1)).toEqual({ text: "The end." }));
    fireEvent.click(await screen.findByRole("button", { name: /^Back/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Details/ }));
  });

  test("cards of a kind the registry doesn't know, and reads that fail", async () => {
    const home = readFileSync(join(content, "page.yaml"), "utf8");
    put("", `${home}  - section: Odd\n  - cards: gadgets\n`);
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.includes("/settings") || url.includes("/pages")) throw new Error("offline");
      if (url.includes("/entries"))
        return new Response("down", { status: 502, statusText: "Bad gateway" });
      return real(url, init);
    });
    open("/");
    fireEvent.click((await rows()).getByRole("button", { name: /gadgets/ }));
    expect(await screen.findByText("Every one of the gadgets")).toBeTruthy();
    // The picker still works, with no pages of their own to offer.
    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    fireEvent.click(
      (await rows()).getAllByRole("button", { name: /3 projects/ })[0] as HTMLElement,
    );
    expect(await screen.findByRole("searchbox", { name: "Add a card" })).toBeTruthy();
    // The Table of a list page, with no settings to read.
    cleanup();
    open("/professional/software/");
    fireEvent.click((await rows()).getByRole("button", { name: /Every one of the/ }));
    expect(await screen.findAllByText(/Couldn't read the entries: Bad gateway/)).not.toHaveLength(
      0,
    );
  });

  test("an entry's screen is named by its folder when its page can't be read", async () => {
    const real = globalThis.fetch;
    open("/professional/software/");
    const list = within(await screen.findByRole("list", { name: "software" }));
    const entry = list.getAllByRole("button", { name: /^(?!Move )/ })[0] as HTMLElement;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.includes("/page?")) throw new Error("offline");
      return real(url, init);
    });
    fireEvent.click(entry);
    expect(await screen.findByRole("heading", { name: /^professional\/software\// })).toBeTruthy();
  });
});

describe("pages with no structure to change", { tags: ["sanity"] }, () => {
  test("a page that draws its own parts takes no new rows", async () => {
    open("/toolkit/");
    await rows();
    expect(screen.queryByRole("button", { name: "Add a row" })).toBeNull();
  });

  test("a folder no kind holds lists its rows, which neither move nor add", async () => {
    mkdirSync(join(content, "scratchpad"));
    put("scratchpad", "title: Scratch\nbody:\n  - text: Notes.\n");
    open("/scratchpad/");
    fireEvent.click((await rows()).getByRole("button", { name: /^Text/ }));
    await screen.findByRole("textbox", { name: "Words" });
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
  });

  test("entries are read again when the window comes back", async () => {
    open("/professional/software/");
    await screen.findByRole("list", { name: "software" });
    const file = join(content, "professional/software/guidellm/page.yaml");
    writeFileSync(file, readFileSync(file, "utf8").replace(/^title: .*$/m, "title: Renamed"));
    act(() => {
      globalThis.dispatchEvent(new Event("focus"));
    });
    expect(await screen.findAllByRole("button", { name: /Renamed/ })).not.toHaveLength(0);
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The page's structure in the panel, over the tool's own routes and a copy of the site's content:
// rows under their sections, moved by the keyboard, added and taken out; the section, words and
// cards screens; a list page's entries, their order and the Table.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
import { registerLife } from "../../../../src/site/panel/life/index.ts";
import { heldIn, marked, settle } from "../../../../src/site/panel/structure/editors.tsx";
import { entryOf } from "../../../../src/site/panel/structure/EntryList.tsx";
import {
  bodyOf,
  cardsWords,
  dropMoved,
  keepMoved,
  moveEdit,
  moveNow,
  rowNow,
  savingBy,
  stepsOf,
  takeMoved,
} from "../../../../src/site/panel/structure/PageRows.tsx";
import { linkOf, picksIn } from "../../../../src/site/panel/structure/Cards.tsx";
import { siteCopy } from "../../../helpers/site.ts";
import { NEW_TITLE_KEY } from "../../../../src/site/panel/life/parts.tsx";

registerStructure();
// An entry's Page settings show what every page's Details does: Draft, Used by, Rename, Delete.
registerLife();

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
  within(await screen.findByRole("region", { name: "What can change on this page" }));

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

  test("a moved card is kept for its page, for a moment, until it takes the focus", () => {
    keepMoved("/", 3, 1000);
    expect(takeMoved("/about/", 1000)).toBeUndefined();
    expect(takeMoved("/", 2000)).toBe(3);
    expect(takeMoved("/", 2000)).toBe(3);
    dropMoved();
    expect(takeMoved("/", 2000)).toBeUndefined();
    keepMoved("/", 3, 1000);
    expect(takeMoved("/", 60_000)).toBeUndefined();
    sessionStorage.setItem("manage:moved", "{");
    expect(takeMoved("/")).toBeUndefined();
    sessionStorage.setItem("manage:moved", JSON.stringify({ address: "/", at: "x", now: 1 }));
    expect(takeMoved("/", 2)).toBeUndefined();
  });

  test("a card moves one step: before the card above, or after the card below", () => {
    expect(stepsOf([0, 5, 9, 12], 5)).toEqual({ up: 0, down: 9 });
    expect(stepsOf([5, 9], 0)).toEqual({ down: 5 });
    expect(stepsOf([0, 3], 9)).toEqual({ up: 3 });
    expect(stepsOf([], 2)).toEqual({});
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
    expect(cardsWords({ cards: ["/nowhere/a/b"] })).toBe("1 page");
    expect(cardsWords({ cards: ["/studio"] })).toBe("1 page");
    // Home shows three of a rule with no limit, and its row says so.
    expect(cardsWords({ cards: "talk" }, true)).toBe("Up to 3 of the talks");
    expect(cardsWords({ cards: "talk", limit: 5 }, true)).toBe("Up to 5 of the talks");
    expect(cardsWords({ cards: "experience", where: { school: false } })).toBe(
      "Every one of the roles",
    );
    expect(cardsWords({ cards: "experience", where: { school: true } })).toBe(
      "Every one of the schools",
    );
    expect(cardsWords({ cards: "experience" })).toBe("Every one of the roles");
    expect(cardsWords({ cards: [] })).toBeUndefined();
    expect(cardsWords("x")).toBeUndefined();
  });
});

describe("Home's rows", { tags: ["sanity"] }, () => {
  test("sections are cards holding their rows; a card's menu moves it, with its rows", async () => {
    open("/");
    const list = await rows();
    // Software's run comes first; the lab's projects are three too.
    expect(list.getAllByRole("button", { name: /3 projects/ })).toHaveLength(2);
    const card = list.getByRole("article", { name: "Shared on stage and on air" });
    expect(within(card).getAllByRole("button", { name: /Cards/ }).length).toBeGreaterThan(0);
    fireEvent.click(within(card).getByRole("button", { name: "Shared on stage and on air: more" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move up" }));
    await waitFor(() =>
      expect(body().filter((r) => "section" in r)[1]?.["section"]).toBe(
        "Shared on stage and on air",
      ),
    );
    // Its menu has the focus where it landed, as it will once the site's reload draws it anew.
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("aria-label")).toBe(
        "Shared on stage and on air: more",
      ),
    );
    // The focus going on elsewhere forgets it; the panel taken down (no next part) keeps it.
    const moved = document.activeElement as HTMLElement;
    fireEvent.blur(moved);
    expect(takeMoved("/")).toBeDefined();
    fireEvent.blur(moved, { relatedTarget: document.body });
    expect(takeMoved("/")).toBeUndefined();
  });

  test("a card's menu Remove opens the section's screen, asking once more", async () => {
    open("/");
    const list = await rows();
    const last = sections().at(-1) as string;
    fireEvent.click(list.getByRole("button", { name: `${last}: more` }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove" }));
    await screen.findByRole("heading", { name: last });
    // Nothing goes until the screen's own Remove is pressed.
    expect(sections()).toContain(last);
    // The question opens on its safe answer; Escape answers it, and the panel stays where it is.
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Cancel"));
    const past = vi.fn<(e: Event) => void>();
    document.addEventListener("keydown", past);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
    document.removeEventListener("keydown", past);
    expect(past).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Remove"));
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(sections()).toContain(last);
  });

  test("the last card can't move down; the first can't move up", async () => {
    open("/");
    const list = await rows();
    const last = sections().at(-1) as string;
    fireEvent.click(list.getByRole("button", { name: `${last}: more` }));
    expect(
      (screen.getByRole("menuitem", { name: "Move down" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("menuitem", { name: "Move up" }));
    await waitFor(() => expect(sections().at(-2)).toBe(last));
    const first = sections()[0] as string;
    fireEvent.click((await rows()).getByRole("button", { name: `${first}: more` }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move down" }));
    await waitFor(() => expect(sections()[1]).toBe(first));
    expect(screen.getByText(`${first} moved down.`).getAttribute("aria-live")).toBe("polite");
  });

  test("a card's menu opens its section too", async () => {
    open("/");
    const list = await rows();
    fireEvent.click(list.getByRole("button", { name: "Shared on stage and on air: more" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    expect(
      await screen.findByRole("heading", { name: /Section|Shared on stage and on air/ }),
    ).toBeTruthy();
  });

  test("a card's title opens its section", async () => {
    open("/");
    const list = await rows();
    fireEvent.click(list.getByRole("button", { name: "Shared on stage and on air" }));
    expect(
      await screen.findByRole("heading", { name: /Section|Shared on stage and on air/ }),
    ).toBeTruthy();
  });

  test("+ Add a section: a section of one kind's cards, the newest three", async () => {
    open("/");
    await rows();
    const add = screen.getByRole("button", { name: "Add a section" });
    fireEvent.click(add);
    const form = screen.getByRole("form", { name: "Add a section" });
    // Escape closes the form, and Add opens it again.
    fireEvent.keyDown(form, { key: "x" });
    fireEvent.keyDown(form, { key: "Escape" });
    expect(screen.queryByRole("form", { name: "Add a section" })).toBeNull();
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
    const again = await screen.findByRole("button", { name: "Add a section" });
    fireEvent.click(again);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(again);
  });
});

describe("the cards screen", { tags: ["sanity"] }, () => {
  test("hand-picked: ticked in the site's order, one off, one on, and its see-all link", async () => {
    open("/");
    fireEvent.click(
      (await rows()).getAllByRole("button", { name: /3 projects/ })[0] as HTMLElement,
    );
    // No grips: the order is the sort's.
    expect(await screen.findByText("Priority, then newest")).toBeTruthy();
    // On Home, the count's hover says what a row holds.
    expect(
      screen.getByRole("button", {
        name: "Home shows 3 cards to a row; a fourth starts a second row.",
      }),
    ).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: /^Move / })).toEqual([]);
    fireEvent.click(await screen.findByRole("checkbox", { name: "speculators" }));
    await waitFor(() => expect(body()[5]?.["cards"]).toHaveLength(2));
    const find = screen.getByRole("searchbox", { name: "Find" });
    fireEvent.change(find, { target: { value: "git-versioned" } });
    fireEvent.click(await screen.findByRole("checkbox", { name: "git-versioned" }));
    await waitFor(() => expect(cardsAt(5).at(-1)).toBe("/professional/software/git-versioned"));
    fireEvent.change(find, { target: { value: "no such title at all" } });
    // The picked ones stay in sight whatever is typed.
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(3);
    fireEvent.change(screen.getByLabelText("Words"), { target: { value: "All the software" } });
    await waitFor(() =>
      expect(body()[5]?.["more"]).toBe("[All the software](/professional/software)"),
    );
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: "/professional" } });
    await waitFor(() => expect(body()[5]?.["more"]).toBe("[All the software](/professional)"));
    // Words or an address the link can't hold are said, and the link stays as written.
    fireEvent.change(screen.getByLabelText("Words"), { target: { value: "All [the] rest" } });
    expect(await screen.findByText("The words can't hold a ] mark.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Words"), { target: { value: "All the software" } });
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: "/my talks" } });
    expect(await screen.findByText("The address can't hold a space or a ) mark.")).toBeTruthy();
    await new Promise((done) => setTimeout(done, 100));
    expect(body()[5]?.["more"]).toBe("[All the software](/professional)");
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: "/professional" } });
    fireEvent.change(screen.getByLabelText("Words"), { target: { value: "" } });
    await waitFor(() => expect(body()[5]?.["more"]).toBeUndefined());
  });

  test("clicks faster than the writes: each lands on the cards the one before left", async () => {
    open("/");
    fireEvent.click(
      (await rows()).getAllByRole("button", { name: /3 projects/ })[0] as HTMLElement,
    );
    const add = await screen.findByRole("checkbox", { name: "git-versioned" });
    // Taken off, then added, all before the first write answers.
    fireEvent.click(screen.getByRole("checkbox", { name: "llm-compressor" }));
    fireEvent.click(add);
    // The same card twice: the second finds it gone and writes nothing.
    fireEvent.click(screen.getByRole("checkbox", { name: "llm-compressor" }));
    await waitFor(() =>
      expect(cardsAt(5).toSorted()).toEqual([
        "/professional/software/git-versioned",
        "/professional/software/guidellm",
        "/professional/software/speculators",
      ]),
    );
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
    // An address no page has comes off like any other.
    fireEvent.click(screen.getByRole("checkbox", { name: "/professional/software/gone" }));
    await waitFor(() => expect(cardsAt(5)).not.toContain("/professional/software/gone"));
    fireEvent.click(screen.getByRole("button", { name: "Back to Mark Kurtz" }));
    fireEvent.click((await rows()).getByRole("button", { name: /3 pages/ }));
    const words = await screen.findByLabelText("Words on Studio's card");
    fireEvent.change(words, { target: { value: "Photos." } });
    await waitFor(() => expect(cardsAt(2)[2]).toEqual({ "/studio": "Photos." }));
    fireEvent.change(words, { target: { value: " " } });
    await waitFor(() => expect(cardsAt(2)[2]).toBe("/studio"));
  });

  test("by rule: how many; by hand from what it shows, and back", async () => {
    const home = readFileSync(join(content, "page.yaml"), "utf8");
    put("", `${home}  - section: Talks\n  - cards: talk\n    where: { org: neural-magic }\n`);
    open("/");
    fireEvent.click((await rows()).getByRole("button", { name: /Up to 3 of the talks/ }));
    expect(await screen.findByText(/Narrowed to org: neural-magic/)).toBeTruthy();
    const limit = screen.getByLabelText("How many");
    fireEvent.change(limit, { target: { value: "2" } });
    await waitFor(() => expect(body().at(-1)?.["limit"]).toBe(2));
    // A count that is no whole number above zero is said and not written.
    fireEvent.change(limit, { target: { value: "none" } });
    expect(
      await screen.findByText("Give a whole number above zero, or leave it empty."),
    ).toBeTruthy();
    expect(body().at(-1)?.["limit"]).toBe(2);
    fireEvent.change(limit, { target: { value: "" } });
    await waitFor(() => expect(body().at(-1)?.["limit"]).toBeUndefined());
    // Home shows three where no limit is set: the rule's own line and the help both say so.
    expect(screen.getByText(/^Up to 3 of the /)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Left empty, Home shows the newest 3." }));
    // By hand shows the cards the rule shows now, and writes nothing until they are chosen.
    fireEvent.click(screen.getByRole("radio", { name: "By hand" }));
    const would = await screen.findByRole("list", { name: "What it would show" });
    await waitFor(() => expect(within(would).getAllByRole("listitem").length).toBeGreaterThan(0));
    // On Home that is at most three, as the site shows, however many the rule could take.
    expect(within(would).getAllByRole("listitem").length).toBeLessThanOrEqual(3);
    expect(body().at(-1)?.["cards"]).toBe("talk");
    // Looking back at the rule leaves it as it was.
    fireEvent.click(screen.getByRole("radio", { name: "By rule" }));
    expect(screen.queryByRole("list", { name: "What it would show" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "By hand" }));
    await waitFor(() =>
      expect(
        within(screen.getByRole("list", { name: "What it would show" })).getAllByRole("listitem")
          .length,
      ).toBeGreaterThan(0),
    );
    expect(would).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pick these by hand" }));
    await waitFor(() => expect(Array.isArray(body().at(-1)?.["cards"])).toBe(true));
    expect(body().at(-1)?.["where"]).toBeUndefined();
    const picks = body().at(-1)?.["cards"] as unknown[];
    // A look at the rule keeps the picks; only Show by rule writes it, as many as were picked.
    fireEvent.click(await screen.findByRole("radio", { name: "By rule" }));
    expect(
      await screen.findByText(`The ${picks.length} newest talks, highest priority first`),
    ).toBeTruthy();
    expect(body().at(-1)?.["cards"]).toEqual(picks);
    fireEvent.click(screen.getByRole("radio", { name: "By hand" }));
    expect(body().at(-1)?.["cards"]).toEqual(picks);
    fireEvent.click(screen.getByRole("radio", { name: "By rule" }));
    fireEvent.click(screen.getByRole("button", { name: "Show by rule" }));
    await waitFor(() =>
      expect(body().at(-1)).toMatchObject({ cards: "talk", limit: picks.length }),
    );
  });
});

describe("a list page", { tags: ["sanity"] }, () => {
  test("its entries in the site's order, with no grips; one opens its own screen", async () => {
    open("/professional/software/");
    const list = within(await screen.findByRole("list", { name: "Projects" }));
    expect(screen.getByRole("toolbar", { name: "List tools" })).toBeTruthy();
    expect(list.queryAllByRole("button", { name: /^Move / })).toEqual([]);
    const first = list.getAllByRole("button")[0] as HTMLElement;
    // A card-only entry opens its own screen; Back returns to the list.
    fireEvent.click(first);
    expect(await screen.findByRole("heading", { level: 2 })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    expect(await screen.findByRole("list", { name: "Projects" })).toBeTruthy();
  });

  test("a card-only entry's screen: its card's title and summary, kept over a write beside it", async () => {
    open("/professional/software/");
    const list = within(await screen.findByRole("list", { name: "Projects" }));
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

  test("search, a filter and a sort change what the panel shows; its settings, the filters", async () => {
    open("/professional/software/");
    const list = await screen.findByRole("list", { name: "Projects" });
    const names = () =>
      within(list)
        .getAllByRole("button")
        .map((b) => b.textContent ?? "");
    const all = names().length;
    expect(screen.getByText(`${all} entries`)).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), {
      target: { value: "guide" },
    });
    expect(names()).toHaveLength(1);
    expect(screen.getByText(`1 of ${all}`)).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), { target: { value: "" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Filter" }), {
      target: { value: "pinned" },
    });
    expect(names().length).toBeLessThan(all);
    fireEvent.change(screen.getByRole("combobox", { name: "Filter" }), { target: { value: "" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Sort" }), {
      target: { value: "title" },
    });
    const sorted = names();
    expect(sorted).toEqual(sorted.toSorted((a, b) => a.localeCompare(b)));
    // Nothing was written: the order is the panel's alone.
    expect(body("professional/software")[0]?.["filters"]).toBeDefined();
    // Its settings: the filters the site's list offers.
    fireEvent.click(screen.getByRole("button", { name: "List settings" }));
    const role = await screen.findByRole("checkbox", { name: "Built at" });
    fireEvent.click(role);
    await waitFor(() =>
      expect(body("professional/software")[0]?.["filters"]).not.toContain("role"),
    );
    fireEvent.click(role);
    await waitFor(() => expect(body("professional/software")[0]?.["filters"]).toContain("role"));
    // Two filters ticked off before the first is written both go, and a tick repeated before the
    // page is drawn again writes nothing more.
    const was = body("professional/software")[0]?.["filters"] as string[];
    const boxes = screen.getAllByRole("checkbox", { checked: true }) as HTMLInputElement[];
    expect(boxes.length).toBeGreaterThan(1);
    fireEvent.click(boxes[0] as HTMLElement);
    fireEvent.click(boxes[1] as HTMLElement);
    fireEvent.click(boxes[1] as HTMLElement);
    await waitFor(() =>
      expect(body("professional/software")[0]?.["filters"] ?? []).toHaveLength(was.length - 2),
    );
  });

  test("Professional: each section's roles or schools, in the site's order", async () => {
    open("/professional/");
    const lists = await screen.findAllByRole("list", { name: "experience" });
    expect(lists.length).toBeGreaterThan(1);
    expect(within(lists[0] as HTMLElement).getAllByRole("button").length).toBeGreaterThan(0);
  });

  test("the list's card and a section's List settings open the list's own screen", async () => {
    open("/professional/software/");
    const card = await screen.findByRole("article", { name: /projects/ });
    fireEvent.click(within(card).getAllByRole("button")[0] as HTMLElement);
    expect(await screen.findByText(/Filters on the list/)).toBeTruthy();
    cleanup();
    open("/professional/");
    fireEvent.click(
      (await screen.findAllByRole("button", { name: "List settings" }))[0] as HTMLElement,
    );
    // Its roles' rule, with no filters to pick.
    await waitFor(() => expect(document.querySelector(".row-summary")).toBeTruthy());
  });

  test("posts list with no grips", async () => {
    open("/blog/");
    expect(await screen.findByRole("toolbar", { name: "List tools" })).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "Posts" })).queryAllByRole("button", {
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
    fireEvent.click((await rows()).getByRole("button", { name: "More" }));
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
    fireEvent.click(screen.getAllByRole("button", { name: /^Confirm / })[0] as HTMLElement);
    await waitFor(() =>
      expect(body("about")[1]?.["text"]).toBe("Built in 2020 here [confirm the year]."),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Confirm / }));
    await waitFor(() => expect(body("about")[1]?.["text"]).toBe("Built in 2020 here."));
    words.setSelectionRange(0, 5);
    fireEvent.mouseDown(screen.getByRole("button", { name: "Bold" }));
    fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    await waitFor(() => expect(body("about")[1]?.["text"]).toBe("**Built** in 2020 here."));
    // The heading stays where it is.
    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    fireEvent.click((await rows()).getByRole("button", { name: "Hi" }));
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
    // Each held mark's buttons are named by its words.
    fireEvent.click(screen.getByRole("button", { name: "Remove maybe" }));
    await waitFor(() => expect(body("about")[1]?.["text"]).toBe("Here now"));
    const words = screen.getByRole("textbox", { name: "Words" }) as HTMLTextAreaElement;
    words.setSelectionRange(0, 4);
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    await waitFor(() => expect(body("about")[1]?.["text"]).toBe("- Here now"));
  });

  test("an entry's own page opens on its entry screen, then its body, at every width", async () => {
    const folder = "lab/projects/queen-bed";
    open(`/${folder}/`);
    // Card, Details and Page settings as its row in the list opens them; no Details or Facts row.
    expect(await screen.findByRole("region", { name: "Card" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: /^Title/ })).toBeTruthy();
    const list = await rows();
    expect(list.queryByRole("button", { name: /^Details/ })).toBeNull();
    expect(list.queryByRole("button", { name: /^Facts/ })).toBeNull();
    expect(list.getByRole("button", { name: "Add to the page" })).toBeTruthy();
    cleanup();
    // At Full, its rows are the outline beside the entry's form.
    localStorage.setItem("manage:dock", JSON.stringify("full"));
    open(`/${folder}/`);
    const outline = await screen.findByRole("navigation", { name: "The page" });
    expect(within(outline).getByRole("button", { name: "Add to the page" })).toBeTruthy();
    expect(await screen.findByRole("region", { name: "Card" })).toBeTruthy();
    expect(within(outline).queryByRole("region", { name: "Card" })).toBeNull();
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
    fireEvent.click(await screen.findByRole("button", { name: "Add to the page" }));
    fireEvent.click(screen.getByRole("radio", { name: "Note" }));
    fireEvent.change(screen.getByLabelText("Words"), { target: { value: "Mind the glue." } });
    fireEvent.submit(screen.getByRole("form", { name: "Add to the page" }));
    await waitFor(() => expect(body(folder)[1]).toEqual({ note: "Mind the glue." }));

    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Add to the page" }));
    fireEvent.click(screen.getByRole("radio", { name: "Cards" }));
    // Found by its title as typed.
    fireEvent.change(await screen.findByRole("searchbox", { name: "Add a card" }), {
      target: { value: "stud" },
    });
    fireEvent.click(await screen.findByRole("button", { name: /^Studio/ }));
    await waitFor(() => expect(body(folder)[2]).toEqual({ cards: ["/studio"] }));
    // With one card left, it can't be taken off.
    const off = await screen.findByRole("checkbox", { name: "Studio" });
    expect((off as HTMLInputElement).disabled).toBe(true);

    // A section and words, added at the end.
    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Add to the page" }));
    fireEvent.click(screen.getByRole("radio", { name: "Section" }));
    // The entry's own Title is on its screen too, above its rows.
    const adding = within(screen.getByRole("form", { name: "Add to the page" }));
    fireEvent.change(adding.getByLabelText("Title"), { target: { value: "Build" } });
    fireEvent.submit(screen.getByRole("form", { name: "Add to the page" }));
    await waitFor(() => expect(body(folder)[3]).toEqual({ section: "Build" }));
    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Add to the page" }));
    fireEvent.click(screen.getByRole("radio", { name: "Text" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Words" }), { target: { value: "Cut." } });
    fireEvent.submit(screen.getByRole("form", { name: "Add to the page" }));
    await waitFor(() => expect(body(folder)[4]).toEqual({ text: "Cut." }));
  });
});

describe("the table", { tags: ["sanity"] }, () => {
  test("at Wide: each entry's title, years, labels and pin; a line opens its entry", async () => {
    localStorage.setItem("manage:dock", JSON.stringify("wide"));
    open("/professional/software/");
    const table = within(await screen.findByRole("table", { name: "Projects" }));
    expect(table.getByRole("columnheader", { name: "Kind" })).toBeTruthy();
    const line = table.getByRole("button", { name: "guidellm" }).closest("tr") as HTMLElement;
    expect(line.textContent).toContain("2024");
    expect(within(line).getByText("Pinned")).toBeTruthy();
    // How each stands, in a word: ready plain, else in its color; the filter narrows to it.
    expect(table.getByRole("columnheader", { name: "State" })).toBeTruthy();
    const states = table
      .getAllByRole("row")
      .slice(1)
      .map((r) => (r.querySelector(".entry-table-state") as HTMLElement).textContent);
    expect(states.every((w) => ["Ready", "To check", "No pictures"].includes(w ?? ""))).toBe(true);
    // The filter offers only the ways these entries stand: software counts no pictures.
    const offered = [
      ...(screen.getByRole("group", { name: "How it stands" }) as HTMLOptGroupElement).children,
    ].map((o) => o.textContent);
    expect(offered).toEqual(["No pictures", "To check", "Ready"].filter((w) => states.includes(w)));
    expect(offered).not.toContain("No pictures");
    const shown = table.getAllByRole("row").length;
    fireEvent.change(screen.getByRole("combobox", { name: "Filter" }), {
      target: { value: "state:ready" },
    });
    expect(table.getAllByRole("row").length).toBe(1 + states.filter((w) => w === "Ready").length);
    fireEvent.change(screen.getByRole("combobox", { name: "Filter" }), { target: { value: "" } });
    expect(table.getAllByRole("row").length).toBe(shown);
    // A card-only entry opens its own screen, its card first.
    fireEvent.click(table.getByRole("button", { name: "guidellm" }));
    expect(await screen.findByRole("heading", { name: "guidellm" })).toBeTruthy();
    expect(screen.getByRole("figure", { name: "Its card" }).textContent).toContain("Libraries");
    expect(screen.getByRole("radiogroup", { name: "Kind" })).toBeTruthy();
  });

  test("an entry with a page of its own is one link at every width; at Full a click opens it beside", async () => {
    localStorage.setItem("manage:dock", JSON.stringify("wide"));
    open("/blog/");
    const table = within(await screen.findByRole("table"));
    const links = table.getAllByRole("link");
    expect(links.length).toBeGreaterThan(0);
    // At Wide the site is beside the panel: the link goes there, and says so.
    const wide = links[0] as HTMLAnchorElement;
    expect(wide.getAttribute("href")).toMatch(/\/$/);
    expect(wide.querySelector("svg")).toBeTruthy();
    cleanup();
    localStorage.setItem("manage:dock", JSON.stringify("full"));
    open("/blog/");
    const full = within(await screen.findByRole("table"));
    const second = full.getAllByRole("link")[0] as HTMLAnchorElement;
    // The same link, to the same page, with no mark of going elsewhere.
    expect(second.getAttribute("href")).toMatch(/\/$/);
    expect(second.querySelector("svg")).toBeNull();
    const title = second.textContent ?? "";
    // A click with a key held is the link's own (a new tab): the panel leaves it be.
    const own = vi.fn<(e: Event) => void>((e) => e.preventDefault());
    second.addEventListener("click", own);
    fireEvent.click(second, { metaKey: true });
    expect(own).toHaveBeenCalled();
    expect(second.closest("tr")?.getAttribute("aria-current")).toBeNull();
    second.removeEventListener("click", own);
    expect(fireEvent.click(second)).toBe(false);
    expect(second.closest("tr")?.getAttribute("aria-current")).toBe("true");
    expect(await screen.findByRole("region", { name: title })).toBeTruthy();
  });
});

describe("an entry's screen and its way back", { tags: ["sanity"] }, () => {
  test("Back gives the focus to the entry's row; at Wide to its title in the table", async () => {
    open("/professional/software/");
    const list = within(await screen.findByRole("list", { name: "Projects" }));
    fireEvent.click(list.getByRole("button", { name: /^guidellm/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Back/ }));
    await waitFor(() => expect(document.activeElement?.textContent).toMatch(/^guidellm/));
    cleanup();
    localStorage.setItem("manage:dock", JSON.stringify("wide"));
    open("/professional/software/");
    const table = within(await screen.findByRole("table", { name: "Projects" }));
    fireEvent.click(table.getByRole("button", { name: "guidellm" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Back/ }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(screen.getByRole("table", { name: "Projects" })).getByRole("button", {
          name: "guidellm",
        }),
      ),
    );
  });

  test("pinned by its switch, an empty title not written, typed beside the table at Full", async () => {
    localStorage.setItem("manage:dock", JSON.stringify("full"));
    open("/professional/software/");
    const table = within(await screen.findByRole("table", { name: "Projects" }));
    fireEvent.click(table.getByRole("button", { name: "guidellm" }));
    const folder = "professional/software/guidellm";
    const pinned = await screen.findByRole("switch", { name: "Pinned" });
    const was = doc(folder)["pin"] === true;
    fireEvent.click(pinned);
    await waitFor(() => expect(doc(folder)["pin"] === true).toBe(!was));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: " " } });
    await act(() => new Promise((r) => setTimeout(r, 700)));
    expect(doc(folder)["title"]).toBe("guidellm");
    fireEvent.change(screen.getByLabelText("Summary"), { target: { value: "Benchmarks." } });
    await waitFor(() => expect(doc(folder)["summary"]).toBe("Benchmarks."));
    // Its page settings: what every page's Details shows.
    const settings = screen.getByRole("region", { name: "Page settings" });
    expect(within(settings).getByRole("switch", { name: /Draft/ })).toBeTruthy();
  });

  test("New starts the kind's new entry, its title typed afresh", async () => {
    sessionStorage.setItem(NEW_TITLE_KEY, "Left over");
    open("/professional/software/");
    fireEvent.click(await screen.findByRole("button", { name: "New" }));
    expect(sessionStorage.getItem(NEW_TITLE_KEY)).toBeNull();
    expect(await screen.findByRole("heading", { level: 2 })).toBeTruthy();
  });
});

describe("Top's order", { tags: ["regression"] }, () => {
  test("Details, then the page art, then Facts, on a page the site draws art for", async () => {
    open("/toolkit/");
    const top = await screen.findByRole("list", { name: "Top" });
    await waitFor(() => expect(top.querySelector(".k-row.static")).toBeTruthy());
    const labels = [...top.querySelectorAll(":scope > li .k-row-label")].map((e) => e.textContent);
    expect(labels.slice(0, 3)).toEqual(["Details", "Top", "Facts"]);
  });
});

describe("a facts page", { tags: ["sanity"] }, () => {
  test("Toolkit's sections of gear: rows at Panel, one table each past it", async () => {
    open("/toolkit/");
    expect(await screen.findByRole("list", { name: "Photography" })).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    cleanup();
    localStorage.setItem("manage:dock", JSON.stringify("wide"));
    open("/toolkit/");
    expect((await screen.findAllByRole("table")).length).toBeGreaterThan(1);
    expect(screen.queryByRole("list", { name: "Photography" })).toBeNull();
  });
});

describe("other pages' rows", { tags: ["sanity"] }, () => {
  test("a list page adds a section of words; a page of prose a section or words", async () => {
    open("/professional/software/");
    fireEvent.click(await screen.findByRole("button", { name: "Add a section" }));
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
    fireEvent.click(await screen.findByRole("button", { name: "Add to the page" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Last" } });
    fireEvent.submit(screen.getByRole("form", { name: "Add to the page" }));
    await waitFor(() => expect(body("colophon").at(-1)).toEqual({ section: "Last" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Back/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Add to the page" }));
    fireEvent.click(screen.getByRole("radio", { name: "Text" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Words" }), {
      target: { value: "The end." },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Add to the page" }));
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
    expect(await screen.findByText("Up to 3 of the gadgets")).toBeTruthy();
    // A hand-picked row still opens, with nothing to offer.
    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    fireEvent.click(
      (await rows()).getAllByRole("button", { name: /3 projects/ })[0] as HTMLElement,
    );
    expect(await screen.findByRole("list", { name: "Which cards" })).toBeTruthy();
    // A list page's list, with no settings to read.
    cleanup();
    open("/professional/software/");
    expect(await screen.findAllByText(/Couldn't read the entries: Bad gateway/)).not.toHaveLength(
      0,
    );
  });

  test("an entry's screen is named by its folder when its page can't be read", async () => {
    const real = globalThis.fetch;
    open("/professional/software/");
    const list = within(await screen.findByRole("list", { name: "Projects" }));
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
    expect(screen.queryByRole("button", { name: "Add a section" })).toBeNull();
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
    await screen.findByRole("list", { name: "Projects" });
    const file = join(content, "professional/software/guidellm/page.yaml");
    writeFileSync(file, readFileSync(file, "utf8").replace(/^title: .*$/m, "title: Renamed"));
    act(() => {
      globalThis.dispatchEvent(new Event("focus"));
    });
    expect(await screen.findAllByRole("button", { name: /Renamed/ })).not.toHaveLength(0);
  });
});

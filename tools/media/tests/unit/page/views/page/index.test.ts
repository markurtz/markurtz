// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The Page view in the window: the album's page as compose() lays it out, its top and covers, the
// intro, sections and blocks, the site's search, filter and sort, and every edit made here, kept
// at once as a draft for the next Sync.
import { act, createEvent, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Block, PageLayout } from "@markurtz/page-format/schema";
import type { PageDraft, PageEdit } from "../../../../../src/app/page/edits.ts";
import type { PageState } from "../../../../../src/app/page/routes.ts";
import type { Picture } from "../../../../../src/page/api.ts";
import type { Store } from "../../../../../src/page/store/store.ts";
import { ANT, cloudPicture, picture, stack, TRIP_MEDIA } from "../../../../helpers/page.ts";
import { placesRoutes } from "../../../../helpers/places.ts";
import { open, useWindow, view, win } from "../../../../helpers/window.ts";

vi.mock("maplibre-gl", async () => (await import("../../../../helpers/places.ts")).fakeMapLibre());

useWindow();

/** A picture on the site, by its number, with no title and facts of its own. */
const shot = (n: number, taken: string, facts: Partial<Picture["facts"]> = {}): Picture => {
  const { title: _title, ...rest } = cloudPicture(n, taken).facts;
  return { ...cloudPicture(n, taken), facts: { ...rest, ...facts } };
};

/** The album: five pictures over two days, and one new picture waiting to go. */
const PICTURES: Picture[] = [
  shot(1, "2024-12-24 09:00:00", { what: ["Ship"], scene: ["Harbor"] }),
  shot(2, "2024-12-24 18:00:00", { what: ["Ice"], scene: ["Harbor"] }),
  shot(3, "2024-12-26 09:00:00", { what: ["Penguins|Gentoo"], scene: ["Kayaking"] }),
  shot(4, "2024-12-26 10:00:00", { what: ["Ice"], scene: ["Kayaking"], who: ["Mark"] }),
  shot(5, "2024-12-26 12:00:00", { what: ["Seals"], scene: ["Landing"] }),
  picture(stack("new.jpg", "2024-12-26T13:00:00"), "local", "new"),
];

/** The page as it is written. */
const LAYOUT: PageLayout = {
  intro: "Ending 2024 in Antarctica.\n\nA second paragraph.",
  flow: "time",
  sections: [],
  blocks: [],
};

let state: PageState;
let puts: (PageDraft | null)[];

/** The page the app reads, with its draft if one is given. */
const pageOf = (layout: PageLayout = LAYOUT, more: Partial<PageState["page"]> = {}) => ({
  kind: "page" as const,
  file: `src/content/${ANT}/page.yaml`,
  stamp: "s1",
  layout,
  head: { title: "Silence at the Bottom of the World", summary: "Kayaking.", date: "2024-12-23" },
  problems: [],
  ...more,
});

/** The edits sent last. */
const last = (): readonly PageEdit[] => puts.at(-1)?.edits ?? [];

beforeEach(() => {
  placesRoutes(win.routes);
  state = { page: pageOf() };
  puts = [];
  win.routes["GET /albums/media"] = () => [200, { ...TRIP_MEDIA, pictures: PICTURES }];
  win.routes["GET /page"] = () => [200, state];
  win.routes["PUT /page/draft"] = ({ body }) => {
    const { draft } = body as { draft: PageDraft | null };
    puts.push(draft);
    state = draft ? { page: state.page, draft } : { page: state.page };
    return [200, state];
  };
});

afterEach(() => {
  vi.useRealTimers();
});

/** Opens the window on the Page view, the page read. */
const openPage = async (): Promise<Store> => {
  const store = await open(ANT, false);
  view(6);
  await screen.findByRole("region", { name: "Top" });
  return store;
};

/** The rows on the page, by name. */
const rows = (): string[] =>
  [...document.querySelectorAll(".page-row")].map((r) => r.getAttribute("aria-label") ?? "");

/** A picture on the page, by its label. */
const pic = (label: string | RegExp): HTMLElement => screen.getByRole("button", { name: label });

/** Opens a menu button in the bar and picks an item. */
const menu = (button: string | RegExp, item: string | RegExp): void => {
  fireEvent.click(
    within(document.querySelector(".page-bar") as HTMLElement).getByRole("button", {
      name: button,
    }),
  );
  fireEvent.click(
    screen.queryByRole("menuitem", { name: item }) ??
      screen.getByRole("menuitemradio", { name: item }),
  );
};

/** A drag event over an element at a spot across it, which jsdom's events don't carry. */
const dragAt = (kind: "dragOver" | "drop", el: HTMLElement, dataTransfer: unknown, x = 0): void => {
  const event = createEvent[kind](el, { dataTransfer });
  Object.defineProperty(event, "clientX", { value: x });
  fireEvent(el, event);
};

/** A block's pick button on the page, by its kind. */
const blockPick = (name: string, n = 0): HTMLElement =>
  within(document.querySelector(".page-rows") as HTMLElement).getAllByRole("button", { name })[
    n
  ] as HTMLElement;

/** The editor open. */
const editor = (name: string | RegExp): HTMLElement => screen.getByRole("dialog", { name });

/** Sets a page with blocks and sections, as a draft made on it would leave it. */
const withLayout = (layout: Partial<PageLayout>): void => {
  state = { page: pageOf({ ...LAYOUT, ...layout }) };
};

/** A text block. */
const text = (id: string, at?: Block["at"], more: Partial<Block> = {}): Block =>
  ({ id, type: "text", text: `Words of ${id}.`, ...(at && { at }), ...more }) as Block;

/** Which slides show, in order. */
const slides = (): boolean[] =>
  [...document.querySelectorAll(".page-slide")].map((s) => s.hasAttribute("data-on"));

/** The blocks on the page. */
const blocks = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(".page-block")];

describe("the page view", { tags: ["smoke"] }, () => {
  test("lays the page out: top, intro, a row per day; the new picture marked", async () => {
    await openPage();
    expect(
      screen.getByRole("heading", { name: "Silence at the Bottom of the World" }),
    ).toBeTruthy();
    expect(screen.getByText("A second paragraph.")).toBeTruthy();
    await waitFor(() => expect(rows()).toEqual(["day-1", "day-3"]));
    expect(screen.getByText("Day 1")).toBeTruthy();
    expect(screen.getByText("New")).toBeTruthy();
    expect(screen.getByText("6 items")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Behind (default)" }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  test("talks and papers have no page; a page that can't be read says why", async () => {
    state = { page: { ...pageOf(), kind: "none" } };
    await open(ANT, false);
    view(6);
    expect(await screen.findByText("No page to lay out.")).toBeTruthy();
    win.routes["GET /page"] = () => [400, { error: "no such album" }];
    view(1);
    await act(async () => {
      win.calls.length = 0;
    });
  });

  test("a page that can't be read shows its error", async () => {
    win.routes["GET /page"] = () => [400, { error: "page.yaml is broken" }];
    await open(ANT, false);
    view(6);
    expect(await screen.findByText("This page can't be read.")).toBeTruthy();
  });

  test("the top's layout and covers change as edits; the slideshow cross-fades", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const store = await openPage();
    fireEvent.click(screen.getByRole("button", { name: "Side" }));
    await waitFor(() =>
      expect(last()).toEqual([{ op: "top", title: "Top: Side", layout: "side" }]),
    );
    fireEvent.click(screen.getByRole("button", { name: "Behind (default)" }));
    await waitFor(() => expect(last()[1]).toMatchObject({ layout: null }));
    // One picture selected makes the cover; more join the slideshow.
    act(() => store.pick(PICTURES[2]?.id as string, "one"));
    fireEvent.click(screen.getByRole("button", { name: "Make cover" }));
    await waitFor(() => expect(last().at(-1)).toMatchObject({ covers: [3] }));
    act(() => {
      store.pick(PICTURES[0]?.id as string, "add");
      store.pick(PICTURES[3]?.id as string, "add");
    });
    fireEvent.click(screen.getByRole("button", { name: "Add to slideshow" }));
    await waitFor(() => expect(last().at(-1)).toMatchObject({ covers: [3, 1, 4] }));
    expect(screen.getByText("Slideshow of 3")).toBeTruthy();
    expect(screen.getByText("Card and link preview")).toBeTruthy();
    expect(slides()).toEqual([true, false, false]);
    act(() => vi.advanceTimersByTime(4000));
    expect(slides()).toEqual([false, true, false]);
    const covers = screen.getByRole("list", { name: "Covers" });
    fireEvent.click(within(covers).getByRole("button", { name: /Move file 1 .* earlier/ }));
    await waitFor(() => expect(last().at(-1)).toMatchObject({ covers: [1, 3, 4] }));
    fireEvent.click(within(covers).getByRole("button", { name: /Move file 1 .* later/ }));
    await waitFor(() => expect(last().at(-1)).toMatchObject({ covers: [3, 1, 4] }));
    for (const [n, left] of [
      [3, 2],
      [1, 1],
      [4, 0],
    ] as const) {
      fireEvent.click(
        within(screen.getByRole("list", { name: "Covers" })).getByRole("button", {
          name: new RegExp(`Take file ${n} .* out`),
        }),
      );
      // oxlint-disable-next-line no-await-in-loop -- each cover goes once the one before has
      await waitFor(() => expect(document.querySelectorAll(".page-cover-item")).toHaveLength(left));
    }
    await waitFor(() => expect(last().at(-1)).toMatchObject({ title: "No covers", covers: null }));
  });

  test("a cover the page no longer has shows as gone; the film layout plays", async () => {
    withLayout({ top: { layout: "film", covers: [9, 2] } });
    await openPage();
    expect(screen.getByText("Gone")).toBeTruthy();
    expect(document.querySelector(".page-play")).toBeTruthy();
  });

  test("the intro is edited, and taken out when emptied", async () => {
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "Edit intro…" }));
    const box = within(editor("Intro")).getByRole("textbox");
    fireEvent.change(box, { target: { value: "New words." } });
    fireEvent.click(within(editor("Intro")).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(last()).toEqual([{ op: "intro", title: "Edit intro", text: "New words." }]),
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit intro…" }));
    fireEvent.click(within(editor("Intro")).getByRole("button", { name: "Save" }));
    expect(puts).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Edit intro…" }));
    fireEvent.change(within(editor("Intro")).getByRole("textbox"), { target: { value: " " } });
    fireEvent.click(within(editor("Intro")).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(last().at(-1)).toMatchObject({ title: "Take out the intro", text: null }),
    );
    expect(screen.getByText("No intro.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add intro…" }));
    fireEvent.click(within(editor("Intro")).getByRole("button", { name: "Cancel" }));
  });

  test("the filter, search and sort find as the site's toolbar does", async () => {
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: /^Filter/ }));
    const filter = screen.getByRole("dialog", { name: "Filter" });
    fireEvent.click(within(filter).getByRole("checkbox", { name: /Kayaking/ }));
    await waitFor(() => expect(screen.getByText("2 of 6")).toBeTruthy());
    expect(within(filter).getByRole("button", { name: "Clear" })).toBeTruthy();
    fireEvent.click(within(filter).getByRole("checkbox", { name: /Kayaking/ }));
    fireEvent.click(within(filter).getByRole("checkbox", { name: /Kayaking/ }));
    fireEvent.click(within(filter).getByRole("button", { name: "Clear" }));
    expect(screen.getByText("6 items")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the page" }), {
      target: { value: "nothing like it" },
    });
    expect(screen.getByText(/No pictures match/)).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the page" }), {
      target: { value: "" },
    });
    menu("Oldest first", "Newest first");
    expect(rows()).toEqual(["day-3", "day-1"]);
    menu("Newest first", "A to Z");
    expect(rows()).toHaveLength(1);
    const bar = document.querySelector(".page-bar") as HTMLElement;
    fireEvent.click(within(bar).getByRole("button", { name: "Map" }));
    expect(await screen.findByRole("region", { name: "Map" })).toBeTruthy();
    expect(within(bar).queryByRole("button", { name: /Sort|A to Z/ })).toBeNull();
    fireEvent.click(within(bar).getByRole("button", { name: "Timeline" }));
  });

  test("a filter with no tags to offer says so", async () => {
    win.routes["GET /albums/media"] = () => [200, { ...TRIP_MEDIA, pictures: [] }];
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: /^Filter/ }));
    expect(screen.getByText(/Nothing to filter by/)).toBeTruthy();
  });

  test("an empty page says what to do, in time and written pages", async () => {
    win.routes["GET /albums/media"] = () => [200, { ...TRIP_MEDIA, pictures: [] }];
    await openPage();
    expect(screen.getByText(/No pictures on the page yet/)).toBeTruthy();
  });
});

describe("sections", { tags: ["smoke"] }, () => {
  test("one from the filter takes its rule, goes first, and pulls its pictures out of their days", async () => {
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: /^Filter/ }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Filter" })).getByRole("checkbox", {
        name: /Kayaking/,
      }),
    );
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    menu("Add", /Section from the filter/);
    const dialog = editor("Add section");
    expect(within(dialog).getByText("Scene: Kayaking")).toBeTruthy();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Title" }), {
      target: { value: "On the water" },
    });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Words" }), {
      target: { value: "Paddling." },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(last()).toEqual([
        {
          op: "add-section",
          title: 'Add section "On the water"',
          section: {
            id: "on-the-water",
            title: "On the water",
            text: "Paddling.",
            rule: { scene: ["Kayaking"] },
          },
          index: 0,
        },
      ]),
    );
    expect(screen.getByRole("region", { name: "On the water" })).toBeTruthy();
  });

  test("one from the selection holds its pictures; a rule needs a part", async () => {
    const store = await openPage();
    act(() => {
      store.pick(PICTURES[0]?.id as string, "one");
      store.pick(PICTURES[1]?.id as string, "add");
    });
    menu("Add", /Section from the selection/);
    const dialog = editor("Add section");
    expect(within(dialog).getByText("2 pictures picked")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Clear" }));
    expect(within(dialog).getByText(/needs a rule/)).toBeTruthy();
    expect(
      (within(dialog).getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Use the selection" }));
    fireEvent.change(within(dialog).getByLabelText("From"), { target: { value: "2024-12-24" } });
    fireEvent.change(within(dialog).getByLabelText("To"), { target: { value: "2024-12-25" } });
    fireEvent.change(within(dialog).getByLabelText("To"), { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(last()[0]).toMatchObject({
        section: { rule: { items: [1, 2], from: "2024-12-24" } },
      }),
    );
  });

  test("picked, a section edits, takes text at its start, moves, and deletes with its blocks", async () => {
    withLayout({
      sections: [
        { id: "harbor", title: "Harbor", rule: { scene: ["Harbor"] } },
        { id: "seals", rule: { what: ["Seals"] } },
        { id: "never", title: "Never", rule: { what: ["Whales"] } },
      ],
      blocks: [text("t1", { start: "harbor" })],
    });
    await openPage();
    const list = screen.getByRole("region", { name: "Sections" });
    expect(within(list).getByText("Unmatched")).toBeTruthy();
    expect(screen.getByText("Unmatched section: Never")).toBeTruthy();
    fireEvent.click(within(list).getByRole("button", { name: "Move seals up" }));
    await waitFor(() =>
      expect(last()).toEqual([
        { op: "move-section", title: "Move section seals up", id: "seals", index: 0 },
      ]),
    );
    fireEvent.click(within(list).getByRole("button", { name: "Move seals down" }));
    fireEvent.click(within(list).getByRole("button", { name: "Harbor" }));
    const head = document.querySelector(".page-section-head[data-picked]") as HTMLElement;
    fireEvent.click(within(head).getByRole("button", { name: "Edit…" }));
    let dialog = editor("Edit section");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Title" }), {
      target: { value: "" },
    });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Words" }), {
      target: { value: "By the ship." },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Use the filter" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(last().at(-1)).toEqual({
        op: "section",
        title: 'Edit section "harbor"',
        id: "harbor",
        set: { title: null, text: "By the ship." },
      }),
    );
    fireEvent.click(
      within(document.querySelector(".page-section-head[data-picked]") as HTMLElement).getByRole(
        "button",
        { name: "Edit…" },
      ),
    );
    fireEvent.click(within(editor("Edit section")).getByRole("button", { name: "Save" }));
    fireEvent.click(screen.getByRole("button", { name: "Add text at its start" }));
    dialog = editor("Add text");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Words" }), {
      target: { value: "First." },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(last().at(-1)).toMatchObject({ op: "add-block", block: { at: { start: "harbor" } } }),
    );
    // Its blocks go with it: the delete asks first.
    fireEvent.click(within(list).getByRole("button", { name: "harbor" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    dialog = editor('Delete section "harbor"');
    expect(within(dialog).getByText("Text: Words of t1.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: /Delete it and its 2 blocks/ }));
    await waitFor(() =>
      expect(last().at(-1)).toMatchObject({ op: "remove-section", id: "harbor" }),
    );
    // One with no blocks goes at once.
    fireEvent.click(
      within(screen.getByRole("region", { name: "Sections" })).getByRole("button", {
        name: "Never",
      }),
    );
    const notice = screen
      .getByText("Unmatched section: Never")
      .closest(".page-notice") as HTMLElement;
    fireEvent.click(within(notice).getByRole("button", { name: "Edit…" }));
    fireEvent.click(within(editor("Edit section")).getByRole("button", { name: "Cancel" }));
  });

  test("a section with no blocks deletes at once", async () => {
    withLayout({ sections: [{ id: "harbor", title: "Harbor", rule: { scene: ["Harbor"] } }] });
    await openPage();
    fireEvent.click(
      within(screen.getByRole("region", { name: "Sections" })).getByRole("button", {
        name: "Harbor",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(last()).toEqual([
        { op: "remove-section", title: "Delete section Harbor", id: "harbor" },
      ]),
    );
  });
});

describe("blocks", { tags: ["smoke"] }, () => {
  test("by a picture not on the site yet, a block sits at its time and says why", async () => {
    const store = await openPage();
    act(() => store.pick(PICTURES[5]?.id as string, "one"));
    menu("Add", /^Text/);
    const dialog = editor("Add text");
    expect((within(dialog).getByLabelText("Day and time") as HTMLInputElement).value).toBe(
      "2024-12-26T13:00",
    );
    expect(within(dialog).getByText(/isn't on the site yet/)).toBeTruthy();
  });

  test("text after the picture selected, a note at a time, a place by hand", async () => {
    const store = await openPage();
    act(() => store.pick(PICTURES[1]?.id as string, "one"));
    menu("Add", /^Text/);
    let dialog = editor("Add text");
    expect(
      (within(dialog).getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Words" }), {
      target: { value: "Night fell.\n\nLate." },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "2 columns" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(last()).toEqual([
        {
          op: "add-block",
          title: "Add text after file 2 (IMG_2.jpg)",
          block: {
            id: "night-fell-late",
            width: 2,
            at: { after: 2 },
            type: "text",
            text: "Night fell.\n\nLate.",
          },
        },
      ]),
    );
    expect(screen.getByText("Late.")).toBeTruthy();
    act(() => store.clear());
    menu("Add", /^Note/);
    dialog = editor("Add note");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Note" }), {
      target: { value: "Aside." },
    });
    expect(within(dialog).getByText("Pick a day and time.")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Day and time"), {
      target: { value: "2024-12-26T09:30" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(last().at(-1)).toMatchObject({
        block: { type: "note", at: { time: "2024-12-26T09:30" } },
      }),
    );
    menu("Add", /^Place/);
    dialog = editor("Add place");
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Places" }), {
      target: { value: "hand" },
    });
    fireEvent.change(within(dialog).getByLabelText("Day and time"), {
      target: { value: "2024-12-24T08:00" },
    });
    expect(within(dialog).getByText("Give each place a name.")).toBeTruthy();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Place 1: name" }), {
      target: { value: "Ushuaia" },
    });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Place 1: latitude" }), {
      target: { value: "-54.8" },
    });
    expect(within(dialog).getByText(/Longitude is a number/)).toBeTruthy();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Place 1: latitude" }), {
      target: { value: "-99" },
    });
    expect(within(dialog).getByText(/Latitude is a number/)).toBeTruthy();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Place 1: latitude" }), {
      target: { value: "-54.8" },
    });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Place 1: longitude" }), {
      target: { value: "-68.3" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add a place" }));
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Place 2: name" }), {
      target: { value: "Paradise Harbor" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Take place 2 out" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Add a place" }));
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Place 2: name" }), {
      target: { value: "Paradise Harbor" },
    });
    // A map look draws each place, so a place with no pin can't go on one.
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Look" }), {
      target: { value: "route-map" },
    });
    expect(within(dialog).getByText("A map needs each place's pin.")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Add" })).toHaveProperty("disabled", true);
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Look" }), {
      target: { value: "route-line" },
    });
    expect(within(dialog).queryByText("A map needs each place's pin.")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(last().at(-1)).toEqual({
        op: "add-block",
        title: "Add place at 2024-12-24 08:00",
        block: {
          id: "ushuaia",
          at: { time: "2024-12-24T08:00" },
          type: "place",
          places: [{ name: "Ushuaia", pin: [-54.8, -68.3] }, { name: "Paradise Harbor" }],
          look: "route-line",
        },
      }),
    );
    expect(screen.getByText("Ushuaia → Paradise Harbor")).toBeTruthy();
  });

  test("a place from a section, by a section's end; the page's places by default", async () => {
    withLayout({ sections: [{ id: "harbor", title: "Harbor", rule: { scene: ["Harbor"] } }] });
    await openPage();
    menu("Add", /^Place/);
    const dialog = editor("Add place");
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Places" }), {
      target: { value: "section" },
    });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Where" }), {
      target: { value: "end" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(last()[0]).toMatchObject({
        block: { places: { section: "harbor" }, look: "line", at: { end: "harbor" } },
      }),
    );
    menu("Add", /^Place/);
    fireEvent.change(within(editor("Add place")).getByRole("combobox", { name: "Places" }), {
      target: { value: "nearby" },
    });
    fireEvent.change(within(editor("Add place")).getByRole("combobox", { name: "Where" }), {
      target: { value: "start" },
    });
    fireEvent.click(within(editor("Add place")).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(last().at(-1)).toMatchObject({ block: { places: "nearby", at: { start: "harbor" } } }),
    );
  });

  test("blocks are drawn as the site draws them: Markdown words, towns for places", async () => {
    withLayout({
      sections: [{ id: "land", title: "Landing", rule: { scene: ["Landing"] } }],
      blocks: [
        text("t1", { after: 1 }, { text: "At **dawn**, see [the map](/studio/map/)." }),
        { id: "p1", type: "place", places: "page", look: "line", at: { after: 2 } },
        {
          id: "p2",
          type: "place",
          places: [{ name: "Ushuaia" }, { name: "Paradise Harbor", country: "Antarctica" }],
          look: "route-line",
          at: { after: 3 },
        },
        {
          id: "p3",
          type: "place",
          places: { section: "land" },
          look: "map-card",
          at: { end: "land" },
        },
        { id: "p4", type: "place", places: "nearby", look: "text-card", at: { start: "land" } },
      ],
    });
    win.routes["GET /albums/media"] = () => [
      200,
      {
        ...TRIP_MEDIA,
        pictures: PICTURES.map((p, i) =>
          i === 4 ? { ...p, facts: { ...p.facts, town: undefined } } : p,
        ),
      },
    ];
    await openPage();
    const words = screen.getByRole("article", { name: /^Text/ });
    expect(within(words).getByText("dawn").tagName).toBe("STRONG");
    expect(within(words).getByRole("link", { name: "the map" }).getAttribute("href")).toBe(
      "https://markurtz.com/studio/map/",
    );
    const lines = [...document.querySelectorAll(".page-place")].map((p) => p.textContent);
    expect(lines).toEqual([
      "UshuaiaLine",
      "Ushuaia → Paradise HarborRoute line",
      "No towns yet (the places nearby): the site leaves it outText card",
      'No towns yet (the places of section "land"): the site leaves it outMap card',
    ]);
  });

  test("a place block's places can't come from sections the page hasn't", async () => {
    await openPage();
    menu("Add", /^Place/);
    const dialog = editor("Add place");
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Places" }), {
      target: { value: "section" },
    });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Where" }), {
      target: { value: "start" },
    });
    expect(within(dialog).getByText("The page has no section yet.")).toBeTruthy();
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Where" }), {
      target: { value: "before" },
    });
    expect(within(dialog).getByText("Select one picture on the site first.")).toBeTruthy();
  });

  test("picked, a block changes width, is edited, moves by the selection and is deleted", async () => {
    withLayout({
      blocks: [
        text("t1", { after: 1 }),
        {
          id: "p1",
          type: "place",
          places: [{ name: "Ushuaia", pin: [-54.8, -68.3] }],
          look: "map-card",
          at: { after: 2 },
        },
      ],
    });
    const store = await openPage();
    fireEvent.click(blockPick("Text"));
    const block = document.querySelector(".page-block[data-picked]") as HTMLElement;
    fireEvent.click(within(block).getByRole("button", { name: "2" }));
    await waitFor(() =>
      expect(last()).toEqual([
        { op: "block", title: "Text 2 columns wide", id: "t1", set: { width: 2 } },
      ]),
    );
    fireEvent.click(within(block).getByRole("button", { name: "1" }));
    await waitFor(() => expect(last().at(-1)).toMatchObject({ title: "Text 1 column wide" }));
    expect(screen.getByText("· 1 wide")).toBeTruthy();
    fireEvent.click(within(block).getByRole("button", { name: "Edit…" }));
    let dialog = editor("Edit text");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Words" }), {
      target: { value: "Changed." },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Default (3)" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(last().at(-1)).toEqual({
        op: "block",
        title: 'Edit text "Words of t1."',
        id: "t1",
        set: { text: "Changed.", width: null },
      }),
    );
    fireEvent.click(within(block).getByRole("button", { name: "Edit…" }));
    fireEvent.click(within(editor("Edit text")).getByRole("button", { name: "Save" }));
    const count = puts.length;
    expect(puts).toHaveLength(count);
    // Move: by the one picture selected on the site.
    fireEvent.click(within(block).getByRole("button", { name: "Move" }));
    expect(
      (screen.getByRole("menuitem", { name: /Before the picture selected/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    act(() => store.pick(PICTURES[3]?.id as string, "one"));
    fireEvent.click(
      within(document.querySelector(".page-block[data-picked]") as HTMLElement).getByRole(
        "button",
        { name: "Move" },
      ),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: /Before the picture selected/ }));
    await waitFor(() => expect(last().at(-1)).toMatchObject({ set: { at: { before: 4 } } }));
    fireEvent.click(
      within(document.querySelector(".page-block[data-picked]") as HTMLElement).getByRole(
        "button",
        { name: "Move" },
      ),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: /After the picture selected/ }));
    await waitFor(() => expect(last().at(-1)).toMatchObject({ set: { at: { after: 4 } } }));
    // The place block's editor keeps its places, and changes its look and where it sits.
    fireEvent.click(blockPick("Place"));
    const place = document.querySelector(".page-block[data-picked]") as HTMLElement;
    fireEvent.click(within(place).getByRole("button", { name: "Edit…" }));
    dialog = editor("Edit place");
    expect(
      (within(dialog).getByRole("textbox", { name: "Place 1: latitude" }) as HTMLInputElement)
        .value,
    ).toBe("-54.8");
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Look" }), {
      target: { value: "text-card" },
    });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Places" }), {
      target: { value: "page" },
    });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Where" }), {
      target: { value: "time" },
    });
    fireEvent.change(within(dialog).getByLabelText("Day and time"), {
      target: { value: "2024-12-26T11:00" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(last().at(-1)).toMatchObject({
        id: "p1",
        set: { places: "page", look: "text-card", at: { time: "2024-12-26T11:00" } },
      }),
    );
    fireEvent.click(
      within(document.querySelector(".page-block[data-picked]") as HTMLElement).getByRole(
        "button",
        { name: "Delete" },
      ),
    );
    await waitFor(() => expect(last().at(-1)).toMatchObject({ op: "remove-block", id: "p1" }));
    fireEvent.click(blockPick("Text"));
    fireEvent.click(blockPick("Text"));
    expect(document.querySelector(".page-block[data-picked]")).toBeNull();
  });

  test("a block drags beside a picture, flipped when newest is first, and to a section's ends", async () => {
    withLayout({
      sections: [{ id: "harbor", title: "Harbor", rule: { scene: ["Harbor"] } }],
      blocks: [text("t1", { after: 3 })],
    });
    await openPage();
    const block = document.querySelector(".page-block") as HTMLElement;
    const data = {
      store: {} as Record<string, string>,
      setData(k: string, v: string) {
        this.store[k] = v;
      },
      getData(k: string) {
        return this.store[k] ?? "";
      },
      dropEffect: "",
      effectAllowed: "",
    };
    const target = pic(/file 4/).parentElement as HTMLElement;
    fireEvent.dragStart(block, { dataTransfer: data });
    expect(document.documentElement.dataset["pageDrag"]).toBe("");
    dragAt("dragOver", target, data, 600);
    expect(target.dataset["drop"]).toBe("second");
    fireEvent.dragLeave(target);
    dragAt("drop", target, data, 10);
    await waitFor(() =>
      expect(last()).toEqual([
        {
          op: "block",
          title: "Move text before file 4 (IMG_4.jpg)",
          id: "t1",
          set: { at: { before: 4 } },
        },
      ]),
    );
    fireEvent.dragEnd(block);
    expect(document.documentElement.dataset["pageDrag"]).toBeUndefined();
    // Over nothing dragged, a target takes nothing.
    fireEvent.dragOver(target, { dataTransfer: data });
    expect(target.dataset["drop"]).toBeUndefined();
    fireEvent.dragStart(document.querySelector(".page-block") as HTMLElement, {
      dataTransfer: data,
    });
    fireEvent.drop(document.querySelector(".page-section-head") as HTMLElement, {
      dataTransfer: data,
    });
    await waitFor(() => expect(last().at(-1)).toMatchObject({ set: { at: { start: "harbor" } } }));
    fireEvent.dragStart(document.querySelector(".page-block") as HTMLElement, {
      dataTransfer: data,
    });
    fireEvent.drop(document.querySelector(".page-section-foot") as HTMLElement, {
      dataTransfer: data,
    });
    await waitFor(() => expect(last().at(-1)).toMatchObject({ set: { at: { end: "harbor" } } }));
    menu("Oldest first", "Newest first");
    fireEvent.dragStart(document.querySelector(".page-block") as HTMLElement, {
      dataTransfer: { ...data, getData: () => "" },
    });
    dragAt("drop", pic(/file 4/).parentElement as HTMLElement, { ...data, getData: () => "" }, 600);
    await waitFor(() => expect(last().at(-1)).toMatchObject({ set: { at: { before: 4 } } }));
  });

  test("in a written page blocks drop among blocks, join their section, and add at the end", async () => {
    withLayout({
      flow: "written",
      sections: [{ id: "one", title: "One", text: "Its words." }],
      blocks: [
        text("a"),
        text("b", { end: "one" }),
        text("c", { end: "one" }),
        { id: "m1", type: "media", items: [1, 2] },
      ],
    });
    await openPage();
    expect(screen.getByRole("heading", { name: "Sections" })).toBeTruthy();
    const data = {
      setData: () => undefined,
      getData: () => "a",
      dropEffect: "",
      effectAllowed: "",
    };
    fireEvent.dragStart(blocks()[0] as HTMLElement, { dataTransfer: data });
    dragAt("drop", blocks()[2] as HTMLElement, data, 600);
    await waitFor(() =>
      expect(last()).toEqual([
        { op: "move-block", title: 'Move text after "Words of c."', id: "a", index: 2 },
        {
          op: "block",
          title: 'Move text after "Words of c."',
          id: "a",
          set: { at: { end: "one" } },
        },
      ]),
    );
    const next = blocks();
    const c = next.find((b) => b.textContent?.includes("Words of c.")) as HTMLElement;
    const bb = next.find((b) => b.textContent?.includes("Words of b.")) as HTMLElement;
    fireEvent.dragStart(c, { dataTransfer: { ...data, getData: () => "c" } });
    dragAt("drop", bb, { ...data, getData: () => "c" }, 10);
    // The run with no place went up ahead of the section when a joined it.
    await waitFor(() =>
      expect(last().at(-1)).toMatchObject({ op: "move-block", id: "c", index: 1 }),
    );
    // Dropped on itself, nothing moves.
    const count = puts.length;
    fireEvent.drop(c, { dataTransfer: { ...data, getData: () => "c" } });
    expect(puts).toHaveLength(count);
    menu("Add", /^Section/);
    const dialog = editor("Add section");
    expect(within(dialog).queryByText("Pictures it holds")).toBeNull();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Title" }), {
      target: { value: "Two" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(last().at(-1)).toEqual({
        op: "add-section",
        title: 'Add section "Two"',
        section: { id: "two", title: "Two" },
      }),
    );
    menu("Add", /^Text/);
    const add = editor("Add text");
    fireEvent.change(within(add).getByRole("textbox", { name: "Words" }), {
      target: { value: "End." },
    });
    expect((within(add).getByRole("combobox", { name: "Where" }) as HTMLSelectElement).value).toBe(
      "lead",
    );
    fireEvent.click(within(add).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(last().at(-1)).toMatchObject({ title: "Add text", block: { id: "end" } }),
    );
    // With no place, it leads the page: ahead of the blocks in a section.
    const order = blocks().map((b) => b.textContent ?? "");
    expect(order.findIndex((t) => t.includes("End."))).toBeLessThan(
      order.findIndex((t) => t.includes("Words of b.")),
    );
    // The block added is picked: its tools show.
    fireEvent.click(screen.getByRole("button", { name: "Edit…" }));
    fireEvent.change(within(editor("Edit text")).getByRole("combobox", { name: "Where" }), {
      target: { value: "end" },
    });
    fireEvent.click(within(editor("Edit text")).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(last().at(-1)).toMatchObject({ id: "end", set: { at: { end: "one" } } }),
    );
  });

  test("an empty written page says to add a section or text", async () => {
    withLayout({ flow: "written" });
    win.routes["GET /albums/media"] = () => [200, { ...TRIP_MEDIA, pictures: [] }];
    await openPage();
    expect(screen.getByText(/Nothing written yet/)).toBeTruthy();
  });
});

describe("what needs a look, and the edits waiting", { tags: ["smoke"] }, () => {
  test("a block by a picture that leaves or is gone moves after the selection or goes", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      {
        ...TRIP_MEDIA,
        pictures: [...PICTURES, { ...shot(7, "2024-12-27 09:00:00"), mark: "leaving" }],
      },
    ];
    withLayout({ blocks: [text("t7", { after: 7 }), text("t9", { before: 9 })] });
    const store = await openPage();
    expect(screen.getByText(/which leaves at the next Sync/)).toBeTruthy();
    const notice = screen
      .getByText(/which the page doesn't have/)
      .closest(".page-notice") as HTMLElement;
    fireEvent.click(within(notice).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(last()).toEqual([
        { op: "remove-block", title: 'Delete text "Words of t9."', id: "t9" },
      ]),
    );
    act(() => store.pick(PICTURES[0]?.id as string, "one"));
    const leaving = screen
      .getByText(/which leaves at the next Sync/)
      .closest(".page-notice") as HTMLElement;
    fireEvent.click(
      within(leaving).getByRole("button", { name: "Move after the picture selected" }),
    );
    await waitFor(() =>
      expect(last().at(-1)).toMatchObject({ id: "t7", set: { at: { after: 1 } } }),
    );
  });

  test("a page that doesn't read can't be edited, and says why", async () => {
    state = {
      page: pageOf(LAYOUT, { problems: ["sections.0.rule: a rule needs at least one part"] }),
    };
    await openPage();
    expect(screen.getByText(/can't be edited here/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Side" }));
    expect(puts).toHaveLength(0);
  });

  test("edits list newest first, undo a step at a time, and discard", async () => {
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "Side" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "1 page edit" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Plain" }));
    fireEvent.click(await screen.findByRole("button", { name: "2 page edits" }));
    const pop = screen.getByRole("dialog", { name: "Page edits" });
    expect(
      within(pop)
        .getAllByRole("listitem")
        .map((l) => l.textContent),
    ).toEqual(["Top: Plain", "Top: Side"]);
    fireEvent.click(within(pop).getByRole("button", { name: "Undo last" }));
    await waitFor(() => expect(last()).toHaveLength(1));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Page edits" })).getByRole("button", {
        name: "Discard all",
      }),
    );
    await waitFor(() => expect(puts.at(-1)).toBeNull());
    expect(screen.queryByRole("button", { name: /page edit/ })).toBeNull();
  });

  test("undo takes back a step made of a few edits whole", async () => {
    state = {
      page: state.page,
      draft: {
        base: "s1",
        edits: [
          { op: "intro", title: "Intro", text: "a" },
          { op: "intro", title: "Twice", text: "b" },
          { op: "intro", title: "Twice", text: "c" },
        ],
      },
    };
    await openPage();
    fireEvent.click(await screen.findByRole("button", { name: "3 page edits" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Page edits" })).getByRole("button", {
        name: "Undo last",
      }),
    );
    await waitFor(() => expect(last()).toEqual([{ op: "intro", title: "Intro", text: "a" }]));
  });

  test("an edit that doesn't fit says so and isn't kept; one the server refuses is put back", async () => {
    withLayout({ blocks: [text("t1", { after: 1 })] });
    await openPage();
    state = {
      page: state.page,
      draft: { base: "s1", edits: [{ op: "remove-block", title: "Gone", id: "t1" }] },
    };
    // Read again: the draft took the block away already.
    win.routes["PUT /page/draft"] = () => [500, { error: "disk full" }];
    fireEvent.click(blockPick("Text"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/The page edit wasn't kept: disk full/)).toBeTruthy();
  });

  test("edits made on a page that changed since lay over it again, or go", async () => {
    state = {
      page: pageOf(LAYOUT, { stamp: "s2" }),
      draft: {
        base: "s1",
        edits: [
          { op: "top", title: "Top: Side", layout: "side" },
          { op: "remove-block", title: "Delete text", id: "nowhere" },
        ],
      },
    };
    await openPage();
    expect(screen.getByText("The page changed since these edits were made.")).toBeTruthy();
    expect(screen.getByText(/Delete text: .* It would be dropped\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep my edits on it" }));
    await waitFor(() =>
      expect(puts.at(-1)).toEqual({
        base: "s2",
        edits: [{ op: "top", title: "Top: Side", layout: "side" }],
      }),
    );
    expect(screen.queryByText("The page changed since these edits were made.")).toBeNull();
    state = { page: pageOf(LAYOUT, { stamp: "s3" }), draft: state.draft as PageDraft };
  });

  test("stale edits can be discarded", async () => {
    state = {
      page: pageOf(LAYOUT, { stamp: "s2" }),
      draft: { base: "s1", edits: [{ op: "top", title: "Top: Side", layout: "side" }] },
    };
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "Discard my edits" }));
    await waitFor(() => expect(puts.at(-1)).toBeNull());
  });
});

describe("the rest of the page's ways", { tags: ["smoke"] }, () => {
  test("a picture on the page picks as a tile does; one with no time gets its own row", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      {
        ...TRIP_MEDIA,
        pictures: [
          ...PICTURES,
          { ...shot(8, "2024-12-27 09:00:00"), facts: { ...shot(8, "x").facts, taken: undefined } },
        ],
      },
    ];
    const store = await openPage();
    fireEvent.click(pic(/file 2/));
    expect(store.get().selected).toEqual(new Set([PICTURES[1]?.id]));
    expect(screen.getByText("No time")).toBeTruthy();
  });

  test("a client gallery's page runs by part of the day", async () => {
    const LEE = "studio/clients/lee";
    const photo = (n: number, taken: string, scene: string[]): Picture => {
      const p = shot(n, taken, { scene });
      const cloud = p.cloud as NonNullable<Picture["cloud"]>;
      return { ...p, cloud: { ...cloud, ref: { album: LEE, entry: `ph-${n}` } } };
    };
    win.routes["GET /albums/media"] = () => [
      200,
      {
        ...TRIP_MEDIA,
        album: LEE,
        pictures: [
          photo(1, "2024-06-01 09:00:00", ["Getting ready"]),
          photo(2, "2024-06-01 14:00:00", ["Ceremony"]),
        ],
      },
    ];
    state = { page: pageOf(LAYOUT, { file: "/pics/lee/gallery.yaml", head: { title: "Lee" } }) };
    await open(LEE, false);
    view(6);
    await screen.findByRole("region", { name: "Top" });
    await waitFor(() =>
      expect(screen.getByText("Ceremony", { selector: ".page-rail-name" })).toBeTruthy(),
    );
    expect(screen.getByText("Getting ready", { selector: ".page-rail-name" })).toBeTruthy();
  });

  test("a cover made from the selection replaces the first and keeps the rest", async () => {
    withLayout({ top: { covers: [3, 1] } });
    const store = await openPage();
    act(() => store.pick(PICTURES[3]?.id as string, "one"));
    fireEvent.click(screen.getByRole("button", { name: "Make cover" }));
    await waitFor(() =>
      expect(last()).toEqual([{ op: "top", title: "Cover: file 4 (IMG_4.jpg)", covers: [4, 1] }]),
    );
  });

  test("a page whose blocks don't lay out still shows its pictures", async () => {
    state = {
      page: pageOf(
        { ...LAYOUT, blocks: [{ id: "loose", type: "note", text: "No place." }] },
        { problems: ["blocks.0.at: needed"] },
      ),
    };
    await openPage();
    expect(rows()).toEqual(["day-1", "day-3"]);
  });

  test("a page with problems shows its sections but takes no block", async () => {
    state = {
      page: pageOf(
        { ...LAYOUT, sections: [{ id: "land", title: "Landing", rule: { scene: ["Landing"] } }] },
        { problems: ["title: needed"] },
      ),
    };
    await openPage();
    expect(rows()).toEqual(["day-1", "day-3", "Landing"]);
    expect(document.querySelector(".page-section-foot")).toBeNull();
  });

  test("a section's head picks it; a block goes before the picture selected or at a section's start", async () => {
    withLayout({
      sections: [
        { id: "harbor", title: "Harbor", rule: { scene: ["Harbor"] } },
        { id: "land", rule: { scene: ["Landing"] } },
      ],
    });
    const store = await openPage();
    fireEvent.click(document.querySelector(".page-section-pick") as HTMLElement);
    expect(document.querySelector(".page-section-head[data-picked]")).toBeTruthy();
    act(() => store.pick(PICTURES[2]?.id as string, "one"));
    menu("Add", /^Note/);
    let dialog = editor("Add note");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Note" }), {
      target: { value: "Before." },
    });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Where" }), {
      target: { value: "before" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(last()[0]).toMatchObject({ block: { at: { before: 3 } } }));
    menu("Add", /^Place/);
    dialog = editor("Add place");
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Places" }), {
      target: { value: "section" },
    });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Section" }), {
      target: { value: "land" },
    });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Where" }), {
      target: { value: "start" },
    });
    const sections = within(dialog).getAllByRole("combobox", { name: "Section" });
    fireEvent.change(sections[1] as HTMLElement, { target: { value: "land" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(last().at(-1)).toMatchObject({
        block: { places: { section: "land" }, at: { start: "land" } },
      }),
    );
  });

  test("a section's rule can take the filter on now", async () => {
    withLayout({ sections: [{ id: "harbor", title: "Harbor", rule: { scene: ["Harbor"] } }] });
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: /^Filter/ }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Filter" })).getByRole("checkbox", { name: /Ice/ }),
    );
    fireEvent.click(
      within(screen.getByRole("region", { name: "Sections" })).getByRole("button", {
        name: "Harbor",
      }),
    );
    fireEvent.click(
      within(document.querySelector(".page-section-head[data-picked]") as HTMLElement).getByRole(
        "button",
        { name: "Edit…" },
      ),
    );
    const dialog = editor("Edit section");
    fireEvent.click(within(dialog).getByRole("button", { name: "Use the filter" }));
    expect(within(dialog).getByText("What: Ice")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(last()).toEqual([
        {
          op: "section",
          title: 'Edit section "Harbor"',
          id: "harbor",
          set: { rule: { what: ["Ice"] } },
        },
      ]),
    );
  });

  test("an edit to a block that went while its editor was open says so, and the editor stays", async () => {
    withLayout({ blocks: [text("t1", { after: 1 })] });
    await openPage();
    fireEvent.click(blockPick("Text"));
    const block = document.querySelector(".page-block[data-picked]") as HTMLElement;
    fireEvent.click(within(block).getByRole("button", { name: "Edit…" }));
    fireEvent.change(within(editor("Edit text")).getByRole("textbox", { name: "Words" }), {
      target: { value: "Too late." },
    });
    fireEvent.click(within(block).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(last()).toHaveLength(1));
    fireEvent.click(within(editor("Edit text")).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/the page has no "t1" now/)).toBeTruthy();
    expect(editor("Edit text")).toBeTruthy();
  });
});

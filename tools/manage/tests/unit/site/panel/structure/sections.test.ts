// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// An album's sections over its pictures, in the panel: the cards' rules and pictures, Everything
// else, a section's screen (layout, rules, words inside, picks by hand) and Top's Layout and cover.

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Hono } from "hono";
import { createElement } from "react";
import { parse, stringify } from "yaml";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { AlbumMedia, Picture } from "../../../../../src/app/albums/types.ts";
import { InputError } from "../../../../../src/shared/job.ts";
import { localStorage as localHost } from "../../../../../src/storage.ts";
import { siteApiOf } from "../../../../../src/site/routes.ts";
import { type PageView, SITE_API } from "../../../../../src/site/panel/api.ts";
import { readPage } from "../../../../../src/app/page/file.ts";
import { siteCopy } from "../../../../helpers/site.ts";
import type { EditorProps } from "../../../../../src/site/panel/registry.ts";
import type { PanelProps } from "../../../../../src/site/panel/Panel.tsx";
import { pageLoad } from "../../../../helpers/page-load.ts";

const modules = async () => ({
  ...(await import("../../../../../src/site/panel/Panel.tsx")),
  ...(await import("../../../../../src/site/panel/structure/index.ts")),
  ...(await import("../../../../../src/site/panel/structure/kept.ts")),
  ...(await import("../../../../../src/site/panel/structure/SectionScreen.tsx")),
  ...(await import("../../../../../src/site/panel/structure/sections.ts")),
  ...(await import("../../../../../src/site/panel/structure/TopScreen.tsx")),
});
/** The panel's code as the page has it. */
let panel: Awaited<ReturnType<typeof modules>>;

/** The picture workspace's views and its search, by name. */
const VIEWS = "View";
const SEARCH = "Search pictures";

const FOLDER = "studio/albums/antarctica";
const ADDRESS = `/${FOLDER}/`;

/** A picture of the album: on the site when it has a number; ticked unless said. */
const pic = (
  name: string,
  given: Record<string, unknown>,
  entry?: string,
  ticked = true,
): Picture => {
  const facts = { who: [], what: [], scene: [], ...given };
  return {
    id: `/p/${name}`,
    where: entry ? "both" : "local",
    facts,
    view: facts,
    stack: {
      facts,
      files: [{ file: `/p/${name}`, name, kind: name.endsWith(".mp4") ? "video" : "photo" }],
      standings: [],
    },
    standing: ticked
      ? { state: entry ? "on" : "up", ticked }
      : { state: "off", ticked, off: entry ? "leaving" : "unticked" },
    ...(entry && { cloud: { ref: { album: "antarctica", entry }, name, kind: "photo" } }),
  } as unknown as Picture;
};

const PICTURES: Picture[] = [
  pic("a.jpg", { taken: "2024-12-24 09:00:00", zone: "-03:00", town: "Ushuaia" }, "1"),
  pic("b.jpg", { taken: "2024-12-24 18:30:00", zone: "-03:00", scene: ["Sea"] }, "2"),
  pic("c.jpg", { taken: "2024-12-25 10:00:00", town: "Port Lockroy", alt: "Huts" }, "3"),
  pic("d.mp4", { taken: "2024-12-26 07:00:00", who: ["Crew|Ana"] }, "4"),
  { ...pic("e.jpg", { country: "Antarctica" }), mark: "new" } as Picture,
  // Unticked: it leaves the site at the next Send.
  pic("f.jpg", {}, "6", false),
  pic("g.jpg", {}, "7"),
  // In an attached folder, neither on the site nor ticked to go up: not on the page.
  pic("h.jpg", { taken: "2024-12-24 12:00:00" }, undefined, false),
];

/** The pictures that go on the page: every one but the last. */
const SHOWN = PICTURES.slice(0, -1);

let content = "";
let mediaFails = false;
/** What the tool suggests for the album, when a test says; none by default. */
let suggest: Record<string, unknown> | undefined;
/** The edits held on this machine for the album, as the tool serves them. */
let heldEdits: unknown[] = [];
/** The suggestions accepted, as their calls' bodies. */
let accepted: unknown[] = [];
/** The album's pictures as the tool serves them. */
let served: Picture[] = PICTURES;

/** The tool's site routes over a fresh copy of the content, and the album's pictures. */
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
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if (url.includes("/held?")) return Promise.resolve(Response.json({ held: heldEdits }));
    if (url.includes("/albums/suggest")) {
      if (!suggest) return Promise.resolve(new Response("no", { status: 404 }));
      if (init?.method === "POST") {
        accepted.push(JSON.parse(String(init.body)));
        return url.includes("/gear") && accepted.length > 2
          ? Promise.resolve(Response.json({ error: "Toolkit is busy" }, { status: 400 }))
          : Promise.resolve(
              Response.json(url.includes("/gear") ? { to: "Lenses › Telephoto" } : { added: true }),
            );
      }
      return Promise.resolve(Response.json(suggest));
    }
    if (url.includes("/albums/media")) {
      if (mediaFails) return Promise.resolve(new Response("no", { status: 502 }));
      const media = { album: "antarctica", pictures: served, offline: [] } as unknown as AlbumMedia;
      return Promise.resolve(Response.json(media));
    }
    return api.request(url.replace(SITE_API, ""), init);
  });
};

/** The album's page as its file holds it now. */
const doc = (): Record<string, unknown> =>
  parse(readFileSync(join(content, FOLDER, "page.yaml"), "utf8")) as Record<string, unknown>;

const body = (): Record<string, unknown>[] => doc()["body"] as Record<string, unknown>[];

const PAGE = `title: Silence
body:
  - text: Ending 2024 in Antarctica.
  - section: The Drake
    from: 2024-12-24
    to: 2024-12-24
  - text: Swells.
  - section: Lockroy
    places: [Port Lockroy]
    items: [1]
  - section: Ana
    who: [Crew|Ana]
  - section: Empty
`;

const put = (text = PAGE): void => writeFileSync(join(content, FOLDER, "page.yaml"), text);

const open = (address = ADDRESS) => {
  const props: PanelProps = {
    address,
    onClose: vi.fn<() => void>(),
    onChanged: () => () => undefined,
    onKeys: () => undefined,
  };
  return render(createElement(panel.Panel, props));
};

const rows = async () =>
  within(await screen.findByRole("region", { name: "What can change on this page" }));

const card = (name: string): HTMLElement =>
  screen.getByRole("button", { name }).closest(".card-box") as HTMLElement;

/** jsdom has no ResizeObserver: a strip measures its width once. */
class Watch {
  private readonly heard: (seen: { contentRect: { width: number } }[]) => void;
  constructor(heard: (seen: { contentRect: { width: number } }[]) => void) {
    this.heard = heard;
  }
  observe(): void {
    this.heard([{ contentRect: { width: 480 } }]);
  }
  disconnect(): void {}
}

beforeEach(async () => {
  panel = await pageLoad(modules);
  panel.registerStructure();
  vi.stubGlobal("ResizeObserver", Watch);
  Element.prototype.scrollIntoView = vi.fn<Element["scrollIntoView"]>();
  vi.stubGlobal("innerWidth", 1440);
  mediaFails = false;
  suggest = undefined;
  accepted = [];
  heldEdits = [];
  served = PICTURES;
  serve();
  put();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  document.body.replaceChildren();
});

/** A box that takes a kept focus named "probe". */
const Probe = () => {
  const ref = panel.useFocusBack<HTMLDivElement>("probe");
  return createElement("div", { ref }, createElement("button", null, "Here"));
};

/** A picture's number or id on the site, from its cloud entry. */
const cloud = (entry: string) =>
  panel.refOf({ id: "x", cloud: { ref: { album: "a", entry } } } as unknown as Picture);

/** A page view over a document, for the pure helpers. */
const view = (d: Record<string, unknown>, kind = "album"): PageView =>
  ({
    address: ADDRESS,
    folder: FOLDER,
    stamp: "s",
    title: "T",
    summary: "",
    rows: [],
    kind,
    doc: d,
  }) as unknown as PageView;

describe("sections over the page's pictures", { tags: ["smoke"] }, () => {
  test("each picture lands in the first section that takes it, the rest in Everything else", () => {
    const page = view(parse(PAGE) as Record<string, unknown>);
    expect(panel.hasPictures(page)).toBe(true);
    // Home's pictures are its portrait and art: its sections hold words and cards.
    expect(panel.hasPictures(view({}, "home"))).toBe(false);
    expect(panel.sectionsOf(page).map((s) => s.n)).toEqual([1, 3, 4, 5]);
    const took = panel.tookOf(page, SHOWN);
    expect(took.sections.get(1)?.pictures.map((p) => p.id)).toEqual(["/p/a.jpg", "/p/b.jpg"]);
    // Picked by hand, a picture an earlier section took counts as taken earlier.
    expect(took.sections.get(3)).toMatchObject({ match: 2, earlier: 1 });
    expect(took.rest.map((p) => p.id)).toEqual(["/p/e.jpg", "/p/f.jpg", "/p/g.jpg"]);
    // One unticked leaves the site at the next Send: it is off the page already.
    expect(PICTURES.map(panel.onPage)).toEqual([true, true, true, true, true, false, true, false]);
    const of = panel.sectionOfPicture(page);
    expect(SHOWN.map(of)).toEqual([
      "The Drake",
      "The Drake",
      "Lockroy",
      "Ana",
      "Everything else",
      "Everything else",
      "Everything else",
    ]);
    // A page that can't be read has no sections; one without a kind has none either.
    expect(panel.sectionsOf(view({ body: "x" }, ""))).toEqual([]);
    expect(
      panel.sectionOfPicture(view({ body: [{ section: "A", from: "2024" }] }))(SHOWN[4] as Picture),
    ).toBe("Everything else");
  });

  test("a picture as the composer sees it; its number on the site", () => {
    expect(panel.itemOf(PICTURES[0] as Picture)).toEqual({
      id: 1,
      kind: "photo",
      taken: "2024-12-24T09:00:00-03:00",
      place: { town: "Ushuaia", state: undefined, country: undefined },
    });
    expect(panel.itemOf(PICTURES[3] as Picture)).toMatchObject({ kind: "film", who: ["Crew|Ana"] });
    expect(panel.itemOf(PICTURES[4] as Picture)).toEqual({
      id: "/p/e.jpg",
      kind: "photo",
      place: { town: undefined, state: undefined, country: "Antarctica" },
    });
    expect(panel.refOf(PICTURES[4] as Picture)).toBeUndefined();
    expect(cloud("12")).toBe(12);
    expect(cloud("not an id")).toBeUndefined();
  });

  test("a rule as chips", () => {
    expect(panel.chipsOf(undefined)).toEqual([]);
    const rule = {
      from: "2024-12-24",
      to: "2024-12-25T18:00",
      places: ["Port Lockroy"],
      scene: ["Sea|Ice"],
      kind: "film" as const,
      items: [1, 2],
    };
    expect(panel.chipsOf(rule).map((c) => c.words)).toEqual([
      "Dec 24 – Dec 25 18:00",
      "Port Lockroy",
      "Ice",
      "Films",
      "Picked · 2",
    ]);
    expect(panel.chipsOf({ from: "2024" }).map((c) => c.words)).toEqual(["From 2024"]);
    expect(panel.chipsOf({ to: "2024-12" }).map((c) => c.words)).toEqual(["Until Dec 2024"]);
    expect(panel.chipsOf({ kind: "photo" }).map((c) => c.words)).toEqual(["Photos"]);
    expect(panel.shortWhen("2024-12-24T09:05")).toBe("Dec 24 09:05");
  });

  test("the values to pick a rule from, counted", () => {
    expect(panel.daysOf(SHOWN).map((c) => [c.value, c.count])).toEqual([
      ["2024-12-24", 2],
      ["2024-12-25", 1],
      ["2024-12-26", 1],
    ]);
    expect(panel.placesIn(SHOWN).map((c) => c.value)).toContain("Port Lockroy");
    expect(panel.tagsOf(SHOWN).map((c) => c.value)).toEqual(
      expect.arrayContaining(["scene:Sea", "who:Crew|Ana"]),
    );
  });

  test("a kept focus waits for its screen, never takes it from a field, and lapses", () => {
    const box = document.createElement("div");
    box.innerHTML = "<h2 tabindex='-1'>Head</h2><input aria-label='typed'><button>Go</button>";
    document.body.append(box);
    // Kept, from a field: the field keeps it.
    panel.keepFocus("probe");
    (box.querySelector("input") as HTMLInputElement).focus();
    const one = render(createElement(Probe));
    expect(document.activeElement?.localName).toBe("input");
    one.unmount();
    // From a heading: it moves to the button, and is used up.
    (box.querySelector("h2") as HTMLElement).focus();
    const two = render(createElement(Probe));
    expect(document.activeElement?.textContent).toBe("Here");
    two.unmount();
    // Used up, it holds off a heading for a moment, then lets it be.
    expect(panel.focusHeld()).toBe(true);
    expect(panel.focusHeld(Date.now() + 5000)).toBe(false);
    (box.querySelector("h2") as HTMLElement).focus();
    render(createElement(Probe)).unmount();
    expect(document.activeElement?.localName).toBe("h2");
    expect(panel.focusHeld(Date.now() + 60_000)).toBe(false);
    // Too old, or another's: nothing happens.
    panel.keepFocus("probe", Date.now() - 60_000);
    (box.querySelector("h2") as HTMLElement).focus();
    render(createElement(Probe));
    expect(document.activeElement?.localName).toBe("h2");
    box.remove();
  });

  test("Top's covers as written, and as the workspace changes them", () => {
    expect(panel.coversOf({ covers: [3, "p1", null] })).toEqual([3, "p1"]);
    expect(panel.coversOf({})).toEqual([]);
    // The workspace changes covers by number: one named by its fingerprint stays where it was.
    expect(panel.coversKept([3, "f", 1], [1, 2])).toEqual([1, "f", 2]);
    expect(panel.coversKept([1, 2, "f"], [2, 1])).toEqual([2, 1, "f"]);
    expect(panel.coversKept(["f"], [])).toEqual(["f"]);
    expect(panel.readKept("missing", 1)).toBe(1);
    sessionStorage.setItem("manage:kept:bad", "{");
    expect(panel.readKept("bad", 2)).toBe(2);
  });
});

describe("the album's cards", { tags: ["sanity"] }, () => {
  test("each section shows its rule and pictures; Everything else hides and shows", async () => {
    open();
    const list = await rows();
    await list.findByRole("button", { name: "The Drake" });
    await waitFor(() => expect(card("The Drake").textContent).toContain("2 pictures"));
    expect(card("The Drake").textContent).toContain("Dec 24");
    expect(card("Lockroy").textContent).toContain("Picked · 1");
    // A section with no rule and no pictures shows none, and no count of none.
    expect(card("Empty").querySelector(".k-section")).toBeNull();
    expect(card("Empty").textContent).not.toContain("0 pictures");
    const rest = list.getByText("Everything else").closest(".card-box") as HTMLElement;
    expect(rest.textContent).toContain("2 pictures");
    fireEvent.click(within(rest).getByRole("button", { name: /More|Menu|Everything else/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Hide on the page" }));
    await waitFor(() => expect(doc()["rest"]).toBe("hidden"));
    // The focus goes back to its menu, which stays.
    await waitFor(() => expect(document.activeElement?.closest("[data-card='rest']")).toBeTruthy());
    // Another screen opened right after takes the focus on its heading, as any screen does.
    fireEvent.click(screen.getByRole("button", { name: /^Details/ }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Details" })),
    );
  });

  test("a strip fits as many as its width holds; a page without pictures has neither", async () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ width: 40 } as DOMRect);
    open();
    await (await rows()).findByRole("button", { name: "The Drake" });
    await waitFor(() => expect(card("The Drake").textContent).toMatch(/\+\d/));
    vi.restoreAllMocks();
    cleanup();
    sessionStorage.clear();
    open("/about/");
    await rows();
    expect(document.querySelector("[data-card='rest']")).toBeNull();
  });

  test("a page whose pictures can't be read shows its cards without them", async () => {
    mediaFails = true;
    open();
    await (await rows()).findByRole("button", { name: "The Drake" });
    expect(card("The Drake").textContent).not.toContain("pictures");
  });
});

describe("sections over every ticked picture", { tags: ["smoke"] }, () => {
  test("a rule by day, place and tag counts ticked pictures by their held, unsaved edits", async () => {
    // Three pictures ticked to go up, not on the site yet, whose files say nothing: the edits
    // held on this machine give one a day, one a place and one a tag.
    const fresh = (name: string): Picture =>
      ({
        ...pic(name, {}),
        mark: "new",
        standing: { state: "blocked", ticked: true, needs: ["words"] },
      }) as Picture;
    served = [fresh("x.jpg"), fresh("y.jpg"), fresh("z.jpg"), pic("off.jpg", {}, undefined, false)];
    heldEdits = [
      {
        title: "Time",
        edit: { files: ["/p/x.jpg"], set: { taken: "2024-12-24 09:00:00", zone: "-03:00" } },
      },
      {
        title: "Place",
        edit: { files: ["/p/y.jpg"], set: { town: "Port Lockroy", country: "Antarctica" } },
      },
      { title: "Tag", edit: { files: ["/p/z.jpg"], add: ["what|Animals|Penguins"] } },
    ];
    put(
      "title: Silence\nbody:\n  - section: Day\n    from: 2024-12-24\n    to: 2024-12-24\n  - section: Place\n    places: [Port Lockroy]\n  - section: Tag\n    what: [Animals|Penguins]\n",
    );
    open();
    await (await rows()).findByRole("button", { name: "Day" });
    await waitFor(() => expect(card("Day").textContent).toContain("1 picture"));
    expect(card("Place").textContent).toContain("1 picture");
    expect(card("Tag").textContent).toContain("1 picture");
    // Each still needs something to go up (a place, its words): a red dot and a count say so.
    expect(card("Day").textContent).toContain("1 blocked");
    expect(card("Day").querySelector("[data-blocked]")).toBeTruthy();
    // Nothing is left for Everything else: the picture not ticked isn't on the page.
    const rest = screen.getByText("Everything else").closest(".card-box") as HTMLElement;
    expect(rest.textContent).toContain("0 pictures");
  });

  test("a ticked picture is on the page, blocked or not, read by its facts as they will be", () => {
    const seen = {
      ...pic("w.jpg", {}),
      view: { who: [], what: [], scene: [], town: "Ushuaia" },
      standing: { state: "blocked", ticked: true, needs: ["words"] },
    } as unknown as Picture;
    expect(panel.onPage(seen)).toBe(true);
    expect(panel.itemOf(seen).place).toMatchObject({ town: "Ushuaia" });
    expect(panel.onPage(pic("u.jpg", {}, "9", false))).toBe(false);
  });
});

/** How many pictures the screen marks as not on the site yet. */
const marked = (): number => document.querySelectorAll(".k-unsent").length;

describe("picks of pictures not on the site yet", { tags: ["smoke"] }, () => {
  const PRINT = "ab".repeat(32);
  /** Ticked to go up, with its pixels' fingerprint; not sent yet. */
  const unsent = { ...pic("n.jpg", {}), fingerprint: PRINT } as Picture;

  test("a pick is the picture's number, else its fingerprint where the page takes one", () => {
    expect(panel.pickOf(PICTURES[0] as Picture, true)).toBe(1);
    expect(panel.pickOf(unsent, true)).toBe(PRINT);
    // A client gallery's page takes none, and neither does a picture whose pixels aren't read.
    expect(panel.pickOf(unsent, false)).toBeUndefined();
    expect(panel.pickOf(pic("m.jpg", {}), true)).toBeUndefined();
    expect(panel.pickOf({ ...unsent, fingerprint: "short" } as Picture, true)).toBeUndefined();
    expect(panel.itemOf(unsent).id).toBe(PRINT);
    expect(panel.picksUnsent(view({}))).toBe(true);
    expect(panel.picksUnsent(view({}, "gallery"))).toBe(false);
  });

  test("a cover not sent yet is written by its fingerprint, and marked", async () => {
    served = [...PICTURES, unsent];
    open();
    fireEvent.click((await rows()).getByRole("button", { name: /^Layout and cover/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Choose covers" }));
    const tile = await screen.findByRole("checkbox", { name: "Cover n.jpg" });
    expect((tile as HTMLInputElement).disabled).toBe(false);
    expect(marked()).toBe(1);
    fireEvent.click(tile);
    await waitFor(() => expect(doc()["covers"]).toEqual([PRINT]));
    // Among the covers it reads by its name, marked too; the site takes the page.
    await waitFor(() => expect(marked()).toBe(2));
    expect(screen.getByRole("list", { name: "Covers" }).textContent).toContain("n.jpg");
    expect(readPage(FOLDER).problems).toEqual([]);
    fireEvent.click(await screen.findByRole("button", { name: "Take n.jpg off the covers" }));
    await waitFor(() => expect(doc()["covers"]).toBeUndefined());
  });

  test("a section's pick not sent yet is written by its fingerprint, and counts in it", async () => {
    served = [...PICTURES, unsent];
    open();
    fireEvent.click((await rows()).getByRole("button", { name: "Ana" }));
    fireEvent.click(await screen.findByRole("button", { name: "Pick by hand" }));
    const box = await screen.findByRole("checkbox", { name: "In this section: n.jpg" });
    expect((box as HTMLInputElement).disabled).toBe(false);
    expect(marked()).toBeGreaterThan(0);
    fireEvent.click(box);
    await waitFor(() =>
      expect(body().find((r) => r["section"] === "Ana")?.["items"]).toEqual([PRINT]),
    );
    await waitFor(() =>
      expect(
        (screen.getByRole("checkbox", { name: "In this section: n.jpg" }) as HTMLInputElement)
          .checked,
      ).toBe(true),
    );
    expect(readPage(FOLDER).problems).toEqual([]);
  });
});

describe("splitting Everything else", { tags: ["sanity"] }, () => {
  test("makes one titled section a day, or a place, of its pictures on the site", async () => {
    put("title: Silence\nbody:\n  - text: Ending 2024 in Antarctica.\n  - section: Empty\n");
    open();
    const list = await rows();
    const rest = (await list.findByText("Everything else")).closest(".card-box") as HTMLElement;
    await waitFor(() => expect(rest.textContent).toContain("pictures"));
    fireEvent.click(within(rest).getByRole("button", { name: /More|Menu|Everything else/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Split by day" }));
    await waitFor(() =>
      expect(body().slice(2)).toEqual([
        { section: "Dec 24", from: "2024-12-24", to: "2024-12-24" },
        { section: "Dec 25", from: "2024-12-25", to: "2024-12-25" },
        { section: "Dec 26", from: "2024-12-26", to: "2024-12-26" },
      ]),
    );
    // It opens the first new section, to rename.
    expect(await screen.findByRole("heading", { name: "Dec 24" })).toBeTruthy();
  });

  test("Split by place writes one section a place", async () => {
    put("title: Silence\nbody:\n  - text: Ending 2024 in Antarctica.\n  - section: Empty\n");
    open();
    const list = await rows();
    const rest = (await list.findByText("Everything else")).closest(".card-box") as HTMLElement;
    await waitFor(() => expect(rest.textContent).toContain("pictures"));
    fireEvent.click(within(rest).getByRole("button", { name: /More|Menu|Everything else/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Split by place" }));
    await waitFor(() =>
      expect(body().slice(2)).toEqual([
        { section: "Ushuaia", places: ["Ushuaia"] },
        { section: "Port Lockroy", places: ["Port Lockroy"] },
      ]),
    );
    expect(await screen.findByRole("heading", { name: "Ushuaia" })).toBeTruthy();
  });

  test("by place, the most exact place each picture names; none offered for one place", () => {
    const by = panel.splitRows(SHOWN, "place");
    expect(by).toEqual([
      { section: "Ushuaia", places: ["Ushuaia"] },
      { section: "Port Lockroy", places: ["Port Lockroy"] },
    ]);
    // A named place comes before its town.
    const named = SHOWN.map((p, i) =>
      i === 0 ? { ...p, view: { ...panel.viewOf(p), location: "Martial Glacier" } } : p,
    );
    expect(
      panel.splitRows(named, "place").map((r) => (r as { section: string }).section),
    ).toContain("Martial Glacier");
    // A picture not on the site yet, or with no place, splits nothing.
    expect(panel.splitRows(SHOWN.slice(0, 2), "place")).toEqual([]);
    expect(panel.splitRows([], "day")).toEqual([]);
  });
});

describe("the album's suggestions", { tags: ["sanity"] }, () => {
  test("tags the lists lack and gear Toolkit lacks, each added with one press", async () => {
    suggest = {
      gear: [
        { kind: "lens", name: "RF800mm F11", to: "Lenses › Telephoto" },
        { kind: "camera", name: "Apple iPhone 15 Pro" },
        { kind: "camera", name: "GoPro HERO12", to: "Cameras › Action" },
      ],
      lists: { who: [], what: [], scene: ["Sea"] },
    };
    open();
    const tags = await screen.findByRole("list", { name: "New tags" });
    // Ana is on one picture the page shows; Sea is on its list already.
    expect(tags.textContent).toContain("New tag: Who › Crew › Ana");
    expect(tags.textContent).toContain("on 1 picture");
    expect(tags.textContent).not.toContain("Sea");
    const gear = screen.getByRole("list", { name: "New gear" });
    expect(gear.textContent).toContain("New lens: RF800mm F11");
    expect(gear.textContent).toContain("Toolkit › Lenses › Telephoto");
    // A phone Toolkit has no group for can't be added here; its hover says where to.
    expect(within(gear).getByRole("button", { name: /no group for it yet/ })).toBeTruthy();
    // Nothing was written by asking.
    expect(accepted).toEqual([]);
    fireEvent.click(within(tags).getByRole("button", { name: "Add to the site's list" }));
    await waitFor(() => expect(accepted).toEqual([{ tag: "who|Crew|Ana" }]));
    await waitFor(() => expect(screen.queryByRole("list", { name: "New tags" })).toBeNull());
    // It says what it did, and the focus moves on to the next Add.
    const said = within(document.querySelector("[data-card='suggest']") as HTMLElement).getByRole(
      "status",
    );
    expect(said.textContent).toBe("Added Who › Crew › Ana to the site's list");
    const next = within(gear).getAllByRole("button", { name: "Add to Toolkit" })[0] as HTMLElement;
    expect(document.activeElement).toBe(next);
    fireEvent.click(next);
    await waitFor(() => expect(gear.textContent).not.toContain("RF800mm"));
    expect(said.textContent).toBe("Added RF800mm F11 to Toolkit › Lenses › Telephoto");
    // One that fails says why, and stays.
    fireEvent.click(within(gear).getByRole("button", { name: "Add to Toolkit" }));
    expect((await within(gear).findByRole("alert")).textContent).toBe("Toolkit is busy");
    expect(gear.textContent).toContain("GoPro HERO12");
  });

  test("the last one added, the card stays to say so, with the focus", async () => {
    suggest = { gear: [], lists: { who: [], what: [], scene: ["Sea"] } };
    open();
    const tags = await screen.findByRole("list", { name: "New tags" });
    fireEvent.click(within(tags).getByRole("button", { name: "Add to the site's list" }));
    const said = await within(
      document.querySelector("[data-card='suggest']") as HTMLElement,
    ).findByText(/^Added Who › Crew › Ana/);
    await waitFor(() => expect(document.activeElement).toBe(said));
    // The site reloads for the write: what was said still stands, with the focus.
    cleanup();
    suggest = { gear: [], lists: { who: ["Crew|Ana"], what: [], scene: ["Sea"] } };
    open();
    const again = await screen.findByText(/^Added Who › Crew › Ana/);
    await waitFor(() => expect(document.activeElement).toBe(again));
  });

  test("a page with nothing to suggest shows no card", async () => {
    suggest = { gear: [], lists: { who: ["Crew|Ana"], what: [], scene: ["Sea"] } };
    open();
    await (await rows()).findByRole("button", { name: "The Drake" });
    await waitFor(() => expect(card("The Drake").textContent).toContain("2 pictures"));
    expect(document.querySelector("[data-card='suggest']")).toBeNull();
  });
});

/** Lets the panel's reads after a write finish. */
const settle = (): Promise<void> => act(() => new Promise<void>((r) => setTimeout(r, 50)));

const addMap = async (): Promise<void> => {
  open();
  fireEvent.click(await (await rows()).findByRole("button", { name: "Add to the page" }));
  fireEvent.click(screen.getByRole("radio", { name: "Map" }));
  const map = screen.getByRole("button", { name: "Map" });
  await act(async () => {
    fireEvent.click(map);
    await new Promise((r) => setTimeout(r, 300));
  });
};

describe("a new section on an album", { tags: ["sanity"] }, () => {
  test("is written with a day of its pictures, the first no section starts on", async () => {
    open();
    fireEvent.click(await (await rows()).findByRole("button", { name: "Add to the page" }));
    fireEvent.click(screen.getByRole("radio", { name: "Section" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Lockroy day" } });
    const day = (await screen.findByLabelText("Its pictures from")) as HTMLSelectElement;
    await waitFor(() => expect(day.value).toBe("2024-12-25"));
    fireEvent.change(day, { target: { value: "2024-12-26" } });
    fireEvent.submit(day.closest("form") as HTMLFormElement);
    await waitFor(() =>
      expect(body().at(-1)).toEqual({
        section: "Lockroy day",
        from: "2024-12-26",
        to: "2024-12-26",
      }),
    );
  });

  test("takes its pictures by a place or a tag straight away, of its pictures on the site", async () => {
    open();
    fireEvent.click(await (await rows()).findByRole("button", { name: "Add to the page" }));
    fireEvent.click(screen.getByRole("radio", { name: "Section" }));
    const adding = within(screen.getByRole("form", { name: "Add to the page" }));
    fireEvent.change(adding.getByLabelText("Title"), { target: { value: "Crew" } });
    fireEvent.click(await adding.findByRole("radio", { name: "Tag" }));
    const tag = (await adding.findByLabelText("Its pictures from")) as HTMLSelectElement;
    fireEvent.change(tag, { target: { value: "who:Crew|Ana" } });
    fireEvent.submit(tag.closest("form") as HTMLFormElement);
    await waitFor(() => expect(body().at(-1)).toEqual({ section: "Crew", who: ["Crew|Ana"] }));
    // By place: the site's build knows a place only from its pictures there, so one ticked to go
    // up but not there yet (Antarctica) isn't offered.
    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    fireEvent.click(await (await rows()).findByRole("button", { name: "Add to the page" }));
    fireEvent.click(screen.getByRole("radio", { name: "Section" }));
    const again = within(screen.getByRole("form", { name: "Add to the page" }));
    fireEvent.change(again.getByLabelText("Title"), { target: { value: "Huts" } });
    fireEvent.click(await again.findByRole("radio", { name: "Place" }));
    const place = (await again.findByLabelText("Its pictures from")) as HTMLSelectElement;
    expect([...place.options].map((o) => o.value)).not.toContain("Antarctica");
    fireEvent.change(place, { target: { value: "Port Lockroy" } });
    fireEvent.submit(place.closest("form") as HTMLFormElement);
    await waitFor(() =>
      expect(body().at(-1)).toEqual({ section: "Huts", places: ["Port Lockroy"] }),
    );
  });

  test("a map is a row of its own: before the first section on a page as written", async () => {
    // A project's page is laid out as written, whatever its pictures' times.
    const folder = "lab/projects/coffee-table";
    const file = join(content, folder, "page.yaml");
    const was = parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    writeFileSync(
      file,
      stringify({ ...was, body: [{ text: "Built in a summer." }, { section: "Top" }] }),
    );
    open(`/${folder}/`);
    fireEvent.click(await (await rows()).findByRole("button", { name: "Add to the page" }));
    fireEvent.click(screen.getByRole("radio", { name: "Map" }));
    fireEvent.click(screen.getByRole("button", { name: "Map" }));
    await waitFor(() =>
      expect((parse(readFileSync(file, "utf8")) as { body: unknown[] }).body).toEqual([
        { text: "Built in a summer." },
        { place: "page", look: "route-map" },
        { section: "Top" },
      ]),
    );
    // It opens the map's own screen.
    expect(await screen.findByRole("button", { name: "Remove" })).toBeTruthy();
    await settle();
  });

  test("on a page by time, a map sits at its first picture's time, and its screen removes it", async () => {
    await addMap();
    await waitFor(() =>
      expect(body()).toContainEqual({ place: "page", look: "route-map", time: "2024-12-24T09:00" }),
    );
    // The site takes the page as it is: every row placed.
    expect(readPage(FOLDER).problems.join(" ")).not.toMatch(/places each row|body/);
    await screen.findByRole("heading", { name: "Map" });
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Remove/ }));
    await waitFor(() => expect(body().some((r) => "place" in r)).toBe(false));
    await settle();
  });

  test("waits for pictures on the site; Escape puts the form away", async () => {
    served = [PICTURES.at(-1) as Picture];
    open();
    fireEvent.click(await (await rows()).findByRole("button", { name: "Add to the page" }));
    fireEvent.click(screen.getByRole("radio", { name: "Section" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Later" } });
    expect(await screen.findByText(/Add pictures to the page first/)).toBeTruthy();
    const form = screen.getByRole("form", { name: "Add to the page" });
    fireEvent.submit(form);
    expect(body()).toHaveLength(6);
    fireEvent.keyDown(form, { key: "Escape" });
    expect(screen.queryByRole("form", { name: "Add to the page" })).toBeNull();
  });

  test("says it is reading the pictures until they come", async () => {
    mediaFails = true;
    open();
    fireEvent.click(await (await rows()).findByRole("button", { name: "Add to the page" }));
    fireEvent.click(screen.getByRole("radio", { name: "Section" }));
    expect(screen.getByText("Reading the pictures…")).toBeTruthy();
    // A read that fails is said, with a way to ask again.
    expect(await screen.findByText(/^The pictures can't be read/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    // The edits held on this machine still come in, with nothing to change.
    await act(() => new Promise((done) => setTimeout(done, 0)));
  });
});

/** Takes a part off a section's rule, by its chip; the write lands. */
const off = async (chip: string): Promise<void> => {
  fireEvent.click(await screen.findByRole("button", { name: `Take off ${chip}` }));
  await settle();
};

describe("a section's screen", { tags: ["sanity"] }, () => {
  test("sets its layout, adds and takes off rules, and picks by hand", async () => {
    open();
    fireEvent.click((await rows()).getByRole("button", { name: "The Drake" }));
    expect(await screen.findByText("2 match here")).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Layout" })).getByRole("radio", {
        name: "Row",
      }),
    );
    await waitFor(() => expect(body()[1]?.["look"]).toBe("row"));
    fireEvent.click(
      within(await screen.findByRole("radiogroup", { name: "Layout" })).getByRole("radio", {
        name: "Grid",
      }),
    );
    await waitFor(() => expect(body()[1]?.["look"]).toBeUndefined());
    // A place picked from the pictures joins the rule.
    fireEvent.click(await screen.findByRole("button", { name: "Add a rule" }));
    fireEvent.click(screen.getByRole("radio", { name: "Place" }));
    fireEvent.click(screen.getByRole("button", { name: /^Ushuaia/ }));
    await waitFor(() => expect(body()[1]?.["places"]).toEqual(["Ushuaia"]));
    // A day picked.
    fireEvent.click(await screen.findByRole("button", { name: "Add a rule" }));
    fireEvent.click(
      within(screen.getByRole("group", { name: "Add a rule" })).getByRole("button", {
        name: /^Dec 24/,
      }),
    );
    await waitFor(() => expect(body()[1]?.["from"]).toBe("2024-12-24"));
    // A span typed in.
    fireEvent.click(await screen.findByRole("button", { name: "Add a rule" }));
    // Nothing typed adds nothing.
    fireEvent.submit(screen.getByLabelText("To").closest("form") as HTMLFormElement);
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2024-12-24" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2024-12-25" } });
    fireEvent.submit(screen.getByLabelText("To").closest("form") as HTMLFormElement);
    await waitFor(() => expect(body()[1]?.["to"]).toBe("2024-12-25"));
    // A tag, and Escape closes the box.
    fireEvent.click(await screen.findByRole("button", { name: "Add a rule" }));
    fireEvent.click(screen.getByRole("radio", { name: "Tag" }));
    fireEvent.click(
      within(screen.getByRole("group", { name: "Add a rule" })).getByRole("button", {
        name: /^Sea/,
      }),
    );
    await waitFor(() => expect(body()[1]?.["scene"]).toEqual(["Sea"]));
    fireEvent.click(await screen.findByRole("button", { name: "Add a rule" }));
    fireEvent.keyDown(screen.getByRole("group", { name: "Add a rule" }), { key: "a" });
    fireEvent.keyDown(screen.getByRole("group", { name: "Add a rule" }), { key: "Escape" });
    expect(screen.queryByRole("group", { name: "Add a rule" })).toBeNull();
    // Laid out by time: its sections keep their place in time.
    expect(screen.queryByRole("button", { name: "Move up" })).toBeNull();
    expect(screen.getByRole("button", { name: "Remove" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add a rule" }));
    fireEvent.click(
      within(screen.getByRole("group", { name: "Add a rule" })).getByRole("button", {
        name: "Close",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Take off Ushuaia" }));
    await waitFor(() => expect(body()[1]?.["places"]).toBeUndefined());
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Add a rule"));
    // Picking by hand: Everything else's pictures join, ticked ones go in.
    fireEvent.click(await screen.findByRole("button", { name: "Pick by hand" }));
    const ruled = screen.getByRole("checkbox", { name: "In this section: b.jpg" });
    expect((ruled as HTMLInputElement).disabled).toBe(true);
    expect(
      (screen.getByRole("checkbox", { name: "In this section: e.jpg" }) as HTMLInputElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "In this section: g.jpg" }));
    await waitFor(() => expect(body()[1]?.["items"]).toEqual([7]));
    fireEvent.click(await screen.findByRole("checkbox", { name: "In this section: g.jpg" }));
    await waitFor(() => expect(body()[1]?.["items"]).toBeUndefined());
    fireEvent.click(await screen.findByRole("button", { name: "Done" }));
    // Its pictures in the workspace's List view: only the section's.
    expect(await screen.findByRole("button", { name: "Open b.jpg" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open g.jpg" })).toBeNull();
    // The List alone, with a search: no views to switch, no grouping, sorting or filters.
    expect(screen.queryByRole("radiogroup", { name: VIEWS })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Group by/ })).toBeNull();
    fireEvent.change(await screen.findByRole("searchbox", { name: SEARCH }), {
      target: { value: "nothing like it" },
    });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Open b.jpg" })).toBeNull());
    fireEvent.change(screen.getByRole("searchbox", { name: SEARCH }), { target: { value: "" } });
    expect(await screen.findByRole("button", { name: "Open b.jpg" })).toBeTruthy();
    // A picture opened from it can be made the page's cover.
    fireEvent.click(screen.getByRole("button", { name: "Open b.jpg" }));
    fireEvent.click(await screen.findByRole("button", { name: "Set as cover" }));
    await waitFor(() => expect(doc()["covers"]).toEqual([2]));
    fireEvent.click(await screen.findByRole("button", { name: "Take off as cover" }));
    await waitFor(() => expect(doc()["covers"]).toBeUndefined());
    fireEvent.click(await screen.findByRole("button", { name: "Back to Pictures" }));
    // A row inside opens its own screen; the title is written as typed.
    const title = await screen.findByRole("textbox", { name: "Title" });
    fireEvent.change(title, { target: { value: "The Drake Passage" } });
    fireEvent.blur(title);
    await waitFor(() => expect(body()[1]?.["section"]).toBe("The Drake Passage"));
    fireEvent.click(await screen.findByRole("button", { name: /^Text/ }));
    expect(await screen.findByRole("textbox", { name: "Words" })).toBeTruthy();
  });

  test("each part of a rule is taken off alone", async () => {
    put(`title: Silence
body:
  - section: Films
    from: 2024-12-24
    to: 2024-12-25
    places: [Port Lockroy, Ushuaia]
    kind: film
    items: [1, 2]
`);
    open();
    fireEvent.click((await rows()).getByRole("button", { name: "Films" }));
    await off("Port Lockroy");
    await waitFor(() => expect(body()[0]?.["places"]).toEqual(["Ushuaia"]));
    await off("Dec 24 – Dec 25");
    await waitFor(() => expect(body()[0]).not.toHaveProperty("from"));
    expect(body()[0]).toEqual({
      section: "Films",
      places: ["Ushuaia"],
      kind: "film",
      items: [1, 2],
    });
    await off("Films");
    await waitFor(() => expect(body()[0]).not.toHaveProperty("kind"));
    await off("Picked · 2");
    await waitFor(() => expect(body()[0]).toEqual({ section: "Films", places: ["Ushuaia"] }));
  });

  test("with no pictures on the site, picking by hand has none to pick", async () => {
    served = [];
    open();
    fireEvent.click((await rows()).getByRole("button", { name: "Ana" }));
    expect(await screen.findByText("No pictures here yet.")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Pick by hand" }));
    expect(await screen.findByText("No pictures yet.")).toBeTruthy();
  });

  test("adds words, a note or a map inside it; a title is written as typed", async () => {
    open();
    fireEvent.click((await rows()).getByRole("button", { name: "Ana" }));
    expect(await screen.findByText("No words yet.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add words, a note or a map" }));
    // Escape and Cancel close the box, and nothing typed adds nothing.
    fireEvent.keyDown(screen.getByRole("radiogroup", { name: "Add words, a note or a map" }), {
      key: "Escape",
    });
    fireEvent.click(screen.getByRole("button", { name: "Add words, a note or a map" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Add words, a note or a map" }));
    fireEvent.submit(
      screen.getByRole("button", { name: "Add" }).closest("form") as HTMLFormElement,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Note" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Note" }), {
      target: { value: " Cold. " },
    });
    fireEvent.submit(
      screen.getByRole("button", { name: "Add" }).closest("form") as HTMLFormElement,
    );
    await waitFor(() => expect(body()[5]).toEqual({ note: "Cold." }));
    // Back on the section, a map.
    cleanup();
    sessionStorage.clear();
    open();
    fireEvent.click((await rows()).getAllByRole("button", { name: "Ana" })[0] as HTMLElement);
    fireEvent.click(await screen.findByRole("button", { name: "Add words, a note or a map" }));
    const inside = screen.getByRole("radiogroup", { name: "Add words, a note or a map" });
    fireEvent.click(within(inside).getByRole("radio", { name: "Map" }));
    fireEvent.submit(
      screen.getByText("A route map of this section's places.").closest("form") as HTMLFormElement,
    );
    await waitFor(() =>
      expect(body()[6]).toMatchObject({ place: { section: "ana" }, look: "route-map" }),
    );
  });

  test("says how many of its pictures an earlier section took first", async () => {
    open();
    fireEvent.click((await rows()).getByRole("button", { name: "Lockroy" }));
    expect(await screen.findByText("1 matched an earlier section")).toBeTruthy();
  });

  test("on a page laid out as written, a section takes only its picks", async () => {
    const post = "blog/posts/2025-06-the-hidden-cost-of-large-language-models";
    writeFileSync(
      join(content, post, "page.yaml"),
      "title: S\nbody:\n  - section: Kayaks\n    items: [3]\n",
    );
    const postBody = (): Record<string, unknown>[] =>
      (parse(readFileSync(join(content, post, "page.yaml"), "utf8")) as Record<string, unknown>)[
        "body"
      ] as Record<string, unknown>[];
    open(`/${post}/`);
    fireEvent.click((await rows()).getByRole("button", { name: "Kayaks" }));
    expect(await screen.findByText("Picked · 1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a rule" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Take off Picked · 1" }));
    await waitFor(() => expect(postBody()[0]?.["items"]).toBeUndefined());
    expect(await screen.findByText("Pick its pictures by hand.")).toBeTruthy();
  });
});

describe("Top's Layout and cover", { tags: ["sanity"] }, () => {
  test.each([
    ["as written", { top: "film" }, "album", "Film"],
    ["as its kind has it", {}, "recipe", "Beside"],
    ["behind, where its kind's is art of its own", {}, "home", "Behind"],
  ])("the layout is %s", async (_as, written, kind, layout) => {
    const props = { page: view(written, kind), row: { id: "top" }, save: vi.fn<() => void>() };
    render(createElement(panel.TopScreen, props as unknown as EditorProps));
    expect(
      (await screen.findByRole<HTMLInputElement>("radio", { checked: true })).labels?.[0]
        ?.textContent,
    ).toBe(layout);
  });

  test("covers to choose wait for the pictures, which may not come", async () => {
    mediaFails = true;
    open();
    fireEvent.click((await rows()).getByRole("button", { name: /^Layout and cover/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Choose covers" }));
    expect(await screen.findByText(/^The pictures can't be read/)).toBeTruthy();
    // Asking again reads them, and the covers to choose come.
    mediaFails = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/^The pictures can't be read/)).toBeNull());
  });

  test("picks how the page opens, and its covers: chosen, made the card, taken off", async () => {
    open();
    fireEvent.click((await rows()).getByRole("button", { name: /^Layout and cover/ }));
    fireEvent.click(await screen.findByRole("radio", { name: "Beside" }));
    await waitFor(() => expect(doc()["top"]).toBe("side"));
    expect(await screen.findByText(/No covers chosen/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Choose covers" }));
    expect(
      (screen.getByRole("checkbox", { name: "Cover e.jpg" }) as HTMLInputElement).disabled,
    ).toBe(true);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Cover c.jpg" }));
    await waitFor(() => expect(doc()["covers"]).toEqual([3]));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Cover a.jpg" }));
    await waitFor(() => expect(doc()["covers"]).toEqual([3, 1]));
    fireEvent.click(await screen.findByRole("button", { name: "Make a.jpg the card" }));
    await waitFor(() => expect(doc()["covers"]).toEqual([1, 3]));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Cover c.jpg" }));
    await waitFor(() => expect(doc()["covers"]).toEqual([1]));
    fireEvent.click(await screen.findByRole("button", { name: "Take a.jpg off the covers" }));
    await waitFor(() => expect(doc()["covers"]).toBeUndefined());
    // The button went with the cover: the focus is on Done, which stays.
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Done"));
    fireEvent.click(await screen.findByRole("button", { name: "Done" }));
    expect(screen.queryByRole("list", { name: "Choose covers" })).toBeNull();
  });
});

describe("quick changes, one after another", { tags: ["sanity"] }, () => {
  test("two covers ticked before the first is written are both kept", async () => {
    open();
    fireEvent.click((await rows()).getByRole("button", { name: /^Layout and cover/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Choose covers" }));
    const first = await screen.findByRole("checkbox", { name: "Cover c.jpg" });
    fireEvent.click(first);
    fireEvent.click(screen.getByRole("checkbox", { name: "Cover a.jpg" }));
    await waitFor(() => expect(doc()["covers"]).toEqual([3, 1]));
  });

  test("two pictures ticked into a section before the first is written are both in it", async () => {
    put("title: Silence\nbody:\n  - section: Ana\n    who: [Crew|Ana]\n");
    open();
    fireEvent.click((await rows()).getByRole("button", { name: "Ana" }));
    fireEvent.click(await screen.findByRole("button", { name: "Pick by hand" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "In this section: a.jpg" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "In this section: g.jpg" }));
    await waitFor(() => expect(body()[0]?.["items"]).toEqual([1, 7]));
  });
});

/** The section Ana's row, as the file holds it now. */
const ana = (): Record<string, unknown> | undefined => body().find((r) => r["section"] === "Ana");

describe("a span typed for a section", { tags: ["sanity"] }, () => {
  test("is said and not written when it is no day or time, or ends before it starts", async () => {
    open();
    fireEvent.click((await rows()).getByRole("button", { name: "Ana" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add a rule" }));
    const from = await screen.findByLabelText("From");
    fireEvent.change(from, { target: { value: "Christmas" } });
    fireEvent.submit(from.closest("form") as HTMLFormElement);
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Give a day or a time/);
    expect(from.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(from, { target: { value: "2024-12-26" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2024-12-25" } });
    fireEvent.submit(from.closest("form") as HTMLFormElement);
    expect((await screen.findByRole("alert")).textContent).toBe("To is before From.");
    expect(ana()?.["from"]).toBeUndefined();
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2024-12-27" } });
    fireEvent.submit(from.closest("form") as HTMLFormElement);
    await waitFor(() => expect(String(ana()?.["from"])).toMatch(/^2024-12-26/));
  });
});

describe("the page's pictures, read once and again when they change", { tags: ["sanity"] }, () => {
  test("news of a changed file reads them again, once it settles", async () => {
    const heard = new Map<string, ((e: { data?: string }) => void)[]>();
    vi.stubGlobal(
      "EventSource",
      class {
        addEventListener(type: string, listener: (e: { data?: string }) => void): void {
          heard.set(type, [...(heard.get(type) ?? []), listener]);
        }
        close(): void {
          heard.clear();
        }
      },
    );
    let reads = 0;
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url.includes("/albums/media")) reads += 1;
      return real(url, init);
    });
    open();
    await rows();
    await waitFor(() => expect(reads).toBeGreaterThan(0));
    await settle();
    // Every card and screen of the page shares the one read.
    expect(reads).toBe(1);
    for (const tell of heard.get("changed") ?? []) tell({});
    for (const tell of heard.get("changed") ?? []) tell({});
    await waitFor(() => expect(reads).toBe(2), { timeout: 3000 });
  });

  test("a page with no picture ticked says so where covers are chosen", async () => {
    served = [];
    open();
    fireEvent.click((await rows()).getByRole("button", { name: /^Layout and cover/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Choose covers" }));
    expect(await screen.findByText("No picture is ticked for this page yet.")).toBeTruthy();
  });

  test("a section's title left empty is not written", async () => {
    open();
    fireEvent.click((await rows()).getByRole("button", { name: "Ana" }));
    const title = await screen.findByLabelText("Title");
    fireEvent.change(title, { target: { value: "  " } });
    fireEvent.blur(title);
    await settle();
    expect(ana()?.["section"]).toBe("Ana");
  });
});

describe("a page laid out by time", { tags: ["sanity"] }, () => {
  test("keeps its sections where their pictures' time puts them: no Move, on a card or a screen", async () => {
    expect(panel.keepsPlace(view({}))).toBe(true);
    expect(panel.keepsPlace(view({}, "software"))).toBe(false);
    open();
    fireEvent.click((await rows()).getByRole("button", { name: "Lockroy: more" }));
    expect(screen.getByRole("menuitem", { name: "Remove" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Move up" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Move down" })).toBeNull();
  });
});

describe("a picture's place and camera, for a section's rule", { tags: ["sanity"] }, () => {
  test("a place's own name and the camera count, read with the edits held", () => {
    const named = {
      ...pic("n.jpg", { location: "Port Lockroy", country: "Antarctica" }, "9"),
    } as Picture;
    expect(panel.itemOf(named).place).toEqual({
      town: undefined,
      state: undefined,
      country: "Antarctica",
      name: "Port Lockroy",
    });
    // A section by place takes it by that name.
    expect(panel.placesIn([named]).map((c) => c.value)).toContain("Port Lockroy");
    const shot = { ...named, cloud: { ...named.cloud, camera: "Canon EOS R8" } } as Picture;
    expect(panel.itemOf(shot)).toMatchObject({ camera: "Canon EOS R8" });
    // An edit held on this machine is what the rule reads, not the file's facts.
    const edited = { ...named, view: { ...named.facts, location: "Jougla Point" } } as Picture;
    expect(panel.placesIn([edited]).map((c) => c.value)).toEqual(
      expect.arrayContaining(["Jougla Point"]),
    );
    expect(panel.placesIn([edited]).map((c) => c.value)).not.toContain("Port Lockroy");
  });
});

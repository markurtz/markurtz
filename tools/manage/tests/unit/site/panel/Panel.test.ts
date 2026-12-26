// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The panel's frame: its screens, Back, Search, its three widths, its writes and their states.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement, useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Panel, type PanelKeys, type PanelProps } from "../../../../src/site/panel/Panel.tsx";
import type { Edit, NoPage, PageView } from "../../../../src/site/panel/api.ts";
import { Details } from "../../../../src/site/panel/Details.tsx";
import { useDock } from "../../../../src/site/panel/kit/dock.ts";
import {
  addBodyPart,
  addDetailsPart,
  addFoot,
  addRowCardPart,
  addListPart,
  addSectionPart,
  addRowTool,
  addScreen,
  editRows,
  type ToolProps,
  useRowChecks,
} from "../../../../src/site/panel/registry.ts";
import { useUnsaved } from "../../../../src/site/panel/unsaved.ts";

const PAGE: PageView = {
  address: "/a/",
  folder: "a",
  file: "a/page.yaml",
  stamp: "s1",
  title: "Antarctica",
  summary: "Ice.",
  doc: {},
  rows: [
    { id: "details", kind: "details", text: "Antarctica" },
    { id: "pictures", kind: "pictures", text: "", count: 2 },
    { id: "body.0", kind: "section", text: "Gear", anchor: "gear" },
  ],
};

/** The site's API as the panel sees it: one page, every page, and writes. */
interface Site {
  page: PageView | NoPage;
  reads: number;
  writes: { stamp: string; edits: Edit[] }[];
  /** How the next write answers: as written, a clash, refused, or not at all. */
  next: "ok" | "clash" | "refuse" | "throw";
  pagesFail: boolean;
  /** Pages listed beside the three, for a long list. */
  more: number;
  readFail: string | undefined;
}

const serve = (start: PageView | NoPage): Site => {
  const site: Site = {
    page: start,
    reads: 0,
    writes: [],
    next: "ok",
    pagesFail: false,
    more: 0,
    readFail: undefined,
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    // What a page's life holds is read beside the page: its own tests are in life/.
    if (url.includes("/life?")) return Response.json({ draft: false, makes: [], usedBy: [] });
    if (url.includes("/pages")) {
      if (site.pagesFail) return Response.json({ error: "no" }, { status: 500 });
      return Response.json([
        { address: "/", title: "Home" },
        { address: "/a/", title: "Antarctica" },
        { address: "/studio/", title: "Studio" },
        ...Array.from({ length: site.more }, (_, i) => ({
          address: `/blog/post-${i}/`,
          title: `Post ${i}`,
        })),
      ]);
    }
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body)) as { stamp: string; edits: Edit[] };
      site.writes.push(body);
      const now = site.next;
      site.next = "ok";
      if (now === "throw") throw new Error("offline");
      if (now === "refuse")
        return Response.json({ error: "a page needs a title" }, { status: 400 });
      if (now === "clash")
        return Response.json({ error: "changed", page: site.page }, { status: 409 });
      const was = site.page as PageView;
      const title = body.edits.find((e) => e.path[0] === "title")?.value;
      site.page = {
        ...was,
        stamp: `${was.stamp}+`,
        title: typeof title === "string" ? title : was.title,
      };
      return Response.json(site.page);
    }
    site.reads += 1;
    if (site.readFail) return Response.json({ error: site.readFail }, { status: 400 });
    return Response.json(site.page);
  });
  return site;
};

/** The panel, with a channel the test speaks on. */
const open = (over: Partial<PanelProps> = {}, container?: HTMLElement) => {
  const heard: ((file: string) => void)[] = [];
  // What the panel handed the toolbar's keys, as they'd call it.
  let given: PanelKeys | undefined;
  const keys = {
    back: (): boolean => given?.back() ?? false,
    search: (): void => given?.search(),
    get given() {
      return given;
    },
  };
  const props: PanelProps = {
    address: "/a/",
    onClose: vi.fn<() => void>(),
    onChanged: (h) => {
      heard.push(h);
      return () => heard.splice(heard.indexOf(h), 1);
    },
    onKeys: (k) => {
      given = k;
    },
    ...over,
  };
  const view = render(createElement(Panel, props), container ? { container } : {});
  return { view, props, keys, change: (file: string) => act(() => heard.forEach((h) => h(file))) };
};

const region = (): HTMLElement => screen.getByRole("region", { name: "Site manager" });
const status = (): HTMLElement => screen.getByRole("status");
/** The foot's own status, beside any a screen has. */
const footStatus = (): HTMLElement => region().querySelector(".status") as HTMLElement;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn<Element["scrollIntoView"]>();
  Element.prototype.setPointerCapture = vi.fn<Element["setPointerCapture"]>();
  vi.stubGlobal("innerWidth", 1440);
  // The outline on the site watches sizes, which jsdom never changes.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  document.body.replaceChildren();
});

describe("the page's list", { tags: ["smoke"] }, () => {
  test("a page named like the screen open on it has both in where the panel is", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    serve({ ...PAGE, title: "Go to a page" });
    open();
    await screen.findByRole("heading", { name: "Go to a page" });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() =>
      expect(region().querySelector(".crumbs")?.textContent).toBe("A/Go to a page/Go to a page"),
    );
    // Two that read the same are still two: React is given a key for each.
    expect(said.mock.calls.flat().join(" ")).not.toContain("same key");
    said.mockRestore();
  });

  test("names the page and lists what can change, with the heading focused", async () => {
    serve(PAGE);
    open();
    expect(screen.getByText("Reading the page…")).toBeTruthy();
    const heading = await screen.findByRole("heading", { name: "Antarctica" });
    expect(document.activeElement).toBe(heading);
    expect(region().querySelector(".crumbs b")?.textContent).toBe("Antarctica");
    const rows = within(screen.getByRole("region", { name: "What can change on this page" }))
      .getAllByRole("button")
      .filter((b) => !b.classList.contains("k-hint-button"));
    expect(rows.map((r) => r.textContent)).toEqual(["DetailsAntarctica", "Gear", "Pictures2"]);
    expect(region().style.width).toBe("480px");
  });

  test("a choice holding the focus as the page draws keeps it: the reload puts it back there", async () => {
    serve(PAGE);
    const box = document.createElement("input");
    box.type = "checkbox";
    document.body.append(box);
    box.focus();
    open();
    expect(await screen.findByRole("heading", { name: "Antarctica" })).toBeTruthy();
    expect(document.activeElement).toBe(box);
  });

  test("a page with no file says nothing here can change; a failed read says why", async () => {
    serve({ address: "/x/", file: undefined });
    const { view } = open({ address: "/x/" });
    expect(await screen.findByText("Nothing on this page can be edited here.")).toBeTruthy();
    view.unmount();
    const site = serve(PAGE);
    site.readFail = "bad address";
    open();
    expect(await screen.findByText("Couldn't read this page: bad address")).toBeTruthy();
  });

  test("a failure that isn't an Error still reads", async () => {
    vi.stubGlobal("fetch", () => Promise.reject("down"));
    open();
    expect(await screen.findByText("Couldn't read this page: down")).toBeTruthy();
  });

  test("a page with no title is named by its file", async () => {
    serve({ ...PAGE, title: "" });
    open();
    expect(await screen.findByRole("heading", { name: "a/page.yaml" })).toBeTruthy();
  });
});

describe("stepping into a row and back", { tags: ["smoke"] }, () => {
  test("a row opens its editor, outlined on the site; Back and Escape return", async () => {
    editRows(["details"], Details);
    const site = serve(PAGE);
    document.body.insertAdjacentHTML("afterbegin", `<main><h1>On the site</h1></main>`);
    const { keys } = open();
    fireEvent.click(await screen.findByRole("button", { name: /Details/ }));
    expect(await screen.findByRole("heading", { name: "Details" })).toBeTruthy();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(document.querySelector(".outline")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "South" } });
    expect(JSON.parse(sessionStorage.getItem("manage:place") ?? "{}").typing).toMatchObject({
      field: "title",
      unsaved: "South",
    });
    // Back writes the words typed inside the pause, and the row stepped back from takes the focus.
    fireEvent.click(screen.getByRole("button", { name: "Back to Antarctica" }));
    expect(await screen.findByRole("heading", { name: "South" })).toBeTruthy();
    expect(site.writes.map((w) => w.edits)).toEqual([[{ path: ["title"], value: "South" }]]);
    expect(document.activeElement?.textContent).toMatch(/^Details/);
    fireEvent.click(screen.getByRole("button", { name: "Gear" }));
    expect(
      await screen.findByText("This part is edited in a later version of the panel."),
    ).toBeTruthy();
    let back = false;
    act(() => {
      back = keys.back();
    });
    expect(back).toBe(true);
    expect(await screen.findByRole("heading", { name: "South" })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Gear");
    expect(keys.back()).toBe(false);
  });

  test("an editor's own screen has the panel's one Back, which steps back to the editor first", async () => {
    // A stand-in for Pictures: a grid, and a screen of its own that it tells the panel of.
    editRows(["pictures"], ({ inner }) => {
      const [one, setOne] = useState(false);
      useEffect(() => {
        inner?.(one ? { to: "Pictures", back: () => setOne(false) } : undefined);
      }, [one, inner]);
      useEffect(() => () => inner?.(undefined), [inner]);
      return one
        ? createElement("p", null, "Add pictures")
        : createElement("button", { type: "button", onClick: () => setOne(true) }, "Add");
    });
    serve(PAGE);
    const { keys } = open();
    fireEvent.click(await screen.findByRole("button", { name: /^Pictures/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Add" }));
    await screen.findByText("Add pictures");
    expect(screen.getAllByRole("button", { name: /^Back/ }).map((b) => b.ariaLabel)).toEqual([
      "Back to Pictures",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Back to Pictures" }));
    expect(await screen.findByRole("button", { name: "Add" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back to Antarctica" })).toBeTruthy();
    // Escape too: out of the editor's screen, then out of the row.
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByText("Add pictures");
    act(() => {
      expect(keys.back()).toBe(true);
    });
    expect(await screen.findByRole("button", { name: "Add" })).toBeTruthy();
    act(() => {
      expect(keys.back()).toBe(true);
    });
    expect(await screen.findByRole("heading", { name: "Antarctica" })).toBeTruthy();
  });

  test("a row taken out of the page elsewhere steps back to the list", async () => {
    const site = serve(PAGE);
    const { change } = open();
    fireEvent.click(await screen.findByRole("button", { name: "Gear" }));
    await screen.findByRole("heading", { name: "Gear" });
    site.page = { ...PAGE, rows: PAGE.rows.slice(0, 2) };
    change("a/page.yaml");
    expect(await screen.findByRole("heading", { name: "Antarctica" })).toBeTruthy();
  });

  test("hands the keys over while drawn and takes them back as it goes", async () => {
    serve(PAGE);
    const { view, keys } = open();
    await screen.findByRole("heading", { name: "Antarctica" });
    expect(keys.given).toBeDefined();
    view.unmount();
    expect(keys.given).toBeUndefined();
  });

  test("the screen is kept for a reload of the same page", async () => {
    serve(PAGE);
    const first = open();
    fireEvent.click(await screen.findByRole("button", { name: /Pictures/ }));
    await screen.findByRole("heading", { name: "Pictures" });
    first.view.unmount();
    open();
    expect(await screen.findByRole("heading", { name: "Pictures" })).toBeTruthy();
  });
});

describe("Search", { tags: ["smoke"] }, () => {
  test("lists every page, narrows as it's typed, and says when none match", async () => {
    serve(PAGE);
    const { keys } = open();
    await screen.findByRole("heading", { name: "Antarctica" });
    act(() => keys.search());
    expect(await screen.findByRole("heading", { name: "Go to a page" })).toBeTruthy();
    // Search is for typing: its box has the focus.
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Go to a page" }));
    const links = await screen.findAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/", "/a/", "/studio/"]);
    const box = screen.getByRole("searchbox", { name: "Go to a page" });
    fireEvent.change(box, { target: { value: "STUD" } });
    expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual(["Studio/studio/"]);
    fireEvent.change(box, { target: { value: "/a/" } });
    expect(screen.getAllByRole("link")).toHaveLength(1);
    fireEvent.change(box, { target: { value: "zzz" } });
    expect(screen.getByText("No page matches.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to Antarctica" }));
    expect(await screen.findByRole("heading", { name: "Antarctica" })).toBeTruthy();
  });

  test("by keyboard: ↓ steps into the results, ↑ back to the box, Enter opens the first", async () => {
    serve(PAGE);
    const { keys } = open();
    await screen.findByRole("heading", { name: "Antarctica" });
    act(() => keys.search());
    const links = await screen.findAllByRole("link");
    const box = screen.getByRole("searchbox", { name: "Go to a page" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(document.activeElement).toBe(links[0]);
    fireEvent.keyDown(links[0] as HTMLElement, { key: "ArrowDown" });
    expect(document.activeElement).toBe(links[1]);
    fireEvent.keyDown(links[1] as HTMLElement, { key: "ArrowDown" });
    fireEvent.keyDown(links[2] as HTMLElement, { key: "ArrowDown" });
    expect(document.activeElement).toBe(links[2]);
    fireEvent.keyDown(links[2] as HTMLElement, { key: "x" });
    fireEvent.keyDown(links[2] as HTMLElement, { key: "ArrowUp" });
    fireEvent.keyDown(links[1] as HTMLElement, { key: "ArrowUp" });
    fireEvent.keyDown(links[0] as HTMLElement, { key: "ArrowUp" });
    expect(document.activeElement).toBe(box);
    const opened = vi.fn<(e: Event) => void>((e) => e.preventDefault());
    links[0]?.addEventListener("click", opened);
    fireEvent.keyDown(box, { key: "x" });
    // Enter that picks a character being composed opens nothing.
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    expect(opened).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(opened).toHaveBeenCalledTimes(1);
    // With nothing found, the keys do nothing.
    fireEvent.change(box, { target: { value: "zzz" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(opened).toHaveBeenCalledTimes(1);
  });

  test("opens from the head, and a list that can't be read says why, not that none matches", async () => {
    const site = serve(PAGE);
    site.pagesFail = true;
    open();
    await screen.findByRole("heading", { name: "Antarctica" });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read the pages: no");
    expect(screen.queryByText("No page matches.")).toBeNull();
    // Back from Search, the focus goes to the Search button it came from.
    fireEvent.click(screen.getByRole("button", { name: "Back to Antarctica" }));
    await screen.findByRole("heading", { name: "Antarctica" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Search" }));
  });

  test("says how many it shows of those it found, when it shows only some", async () => {
    const site = serve(PAGE);
    site.more = 60;
    const { keys } = open();
    await screen.findByRole("heading", { name: "Antarctica" });
    act(() => keys.search());
    expect(await screen.findByText("Showing 50 of 63")).toBeTruthy();
    expect(screen.getAllByRole("link")).toHaveLength(50);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "post-1" } });
    expect(screen.getAllByRole("link")).toHaveLength(11);
    expect(screen.queryByText(/^Showing/)).toBeNull();
  });

  test("works on a page with no file too", async () => {
    serve({ address: "/x/", file: undefined });
    sessionStorage.setItem(
      "manage:place",
      JSON.stringify({ address: "/x/", screen: { name: "search" } }),
    );
    open({ address: "/x/" });
    expect(await screen.findByRole("button", { name: "Back to Site manager" })).toBeTruthy();
  });
});

describe("the head and the width", { tags: ["smoke"] }, () => {
  test("Close closes; the width button steps Panel, Wide, Full and is kept", async () => {
    serve(PAGE);
    const { props } = open();
    await screen.findByRole("heading", { name: "Antarctica" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(props.onClose).toHaveBeenCalled();
    const root = document.documentElement;
    expect(region().style.width).toBe("480px");
    expect(root.classList.contains("manage-docked")).toBe(true);
    expect(root.style.getPropertyValue("--manage-dock")).toBe("480px");
    fireEvent.click(screen.getByRole("button", { name: "Width: Panel" }));
    expect(region().style.width).toBe("960px");
    expect(root.dataset["manageDock"]).toBe("wide");
    fireEvent.click(screen.getByRole("button", { name: "Width: Wide" }));
    expect(region().style.width).toBe("1440px");
    expect(localStorage.getItem("manage:dock")).toBe(JSON.stringify("full"));
    fireEvent.click(screen.getByRole("button", { name: "Width: Full" }));
    expect(region().getAttribute("data-dock")).toBe("panel");
  });

  test("follows the window's width, and gives the site back its room when gone", async () => {
    serve(PAGE);
    const { view } = open();
    await screen.findByRole("heading", { name: "Antarctica" });
    vi.stubGlobal("innerWidth", 500);
    act(() => {
      globalThis.dispatchEvent(new Event("resize"));
    });
    expect(region().style.width).toBe("500px");
    view.unmount();
    expect(document.documentElement.classList.contains("manage-docked")).toBe(false);
    expect(document.documentElement.style.getPropertyValue("--manage-dock")).toBe("");
  });

  test("a window too narrow for the site beside it can set the panel aside, kept, and back", async () => {
    vi.stubGlobal("innerWidth", 600);
    serve(PAGE);
    open();
    await screen.findByRole("heading", { name: "Antarctica" });
    const root = document.documentElement;
    expect(root.style.getPropertyValue("--manage-dock")).toBe("600px");
    fireEvent.click(screen.getByRole("button", { name: /Pictures/ }));
    await screen.findByRole("heading", { name: "Pictures" });
    fireEvent.click(screen.getByRole("button", { name: "See the site" }));
    // The panel is out of sight, the site has the window, and the way back has the focus.
    expect(screen.queryByRole("region", { name: "Site manager" })).toBeNull();
    expect(root.style.getPropertyValue("--manage-dock")).toBe("0px");
    const back = screen.getByRole("button", { name: "Back to the panel" });
    expect(document.activeElement).toBe(back);
    fireEvent.click(back);
    // Back on the same screen, which was never left.
    expect(region()).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Pictures" })).toBeTruthy();
    expect(root.style.getPropertyValue("--manage-dock")).toBe("600px");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "See the site" }));
  });

  test("Escape with the panel set aside brings it back on the same screen, not closed", async () => {
    vi.stubGlobal("innerWidth", 600);
    serve(PAGE);
    const { keys, props } = open();
    await screen.findByRole("heading", { name: "Antarctica" });
    fireEvent.click(screen.getByRole("button", { name: /Pictures/ }));
    await screen.findByRole("heading", { name: "Pictures" });
    fireEvent.click(screen.getByRole("button", { name: "See the site" }));
    let back = false;
    act(() => {
      back = keys.back();
    });
    expect(back).toBe(true);
    expect(props.onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Pictures" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "See the site" }));
  });

  test("a window with room for the site beside the panel offers no way to set it aside", async () => {
    serve(PAGE);
    open();
    await screen.findByRole("heading", { name: "Antarctica" });
    expect(screen.queryByRole("button", { name: "See the site" })).toBeNull();
  });
});

/** The panel on a row whose editor hands the test its way to write. */
const editor = async () => {
  const site = serve(PAGE);
  let save: ((edits: readonly Edit[]) => void) | undefined;
  editRows(["pictures"], (p) => {
    save = p.save;
    return createElement("p", null, "editor");
  });
  const panel = open();
  fireEvent.click(await screen.findByRole("button", { name: /Pictures/ }));
  await screen.findByText("editor");
  return { site, panel, save: (edits: readonly Edit[]) => act(() => save?.(edits)) };
};

describe("writes", { tags: ["smoke"] }, () => {
  test("go one after another, each over the last one's version, and say so", async () => {
    const { site, save } = await editor();
    save([{ path: ["title"], value: "One" }]);
    save([{ path: ["title"], value: "Two" }]);
    await waitFor(() => expect(site.writes).toHaveLength(2));
    expect(site.writes.map((w) => w.stamp)).toEqual(["s1", "s1+"]);
    await waitFor(() => expect(status().textContent).toBe("Saved"));
    expect(status().dataset["status"]).toBe("saved");
  });

  test("a clash takes the file's page and says so; a refusal or a lost call says why", async () => {
    const { site, save } = await editor();
    site.next = "clash";
    save([]);
    await waitFor(() => expect(status().dataset["status"]).toBe("clash"));
    expect(status().textContent).toContain("The file changed outside the Site manager");
    site.next = "refuse";
    save([]);
    await waitFor(() => expect(status().textContent).toBe("Couldn't save: a page needs a title"));
    site.next = "throw";
    save([]);
    await waitFor(() => expect(status().textContent).toBe("Couldn't save: offline"));
  });

  test("a write that failed stays said while others are saved, until its own fact is written", async () => {
    const { site, save } = await editor();
    site.next = "throw";
    save([{ path: ["summary"], value: "Lost" }]);
    await waitFor(() => expect(status().textContent).toBe("Couldn't save: offline"));
    // Another fact is written: the foot doesn't go back to Saved over the one that wasn't.
    site.next = "ok";
    save([{ path: ["title"], value: "One" }]);
    await waitFor(() => expect(site.writes).toHaveLength(1));
    await waitFor(() => expect(status().dataset["status"]).toBe("failed"));
    expect(status().textContent).toBe("Couldn't save: offline");
    save([{ path: ["summary"], value: "Kept" }]);
    await waitFor(() => expect(status().textContent).toBe("Saved"));
  });

  test("a thrown non-Error still reads, and the foot shows Saving… meanwhile", async () => {
    const { save } = await editor();
    let free: (() => void) | undefined;
    vi.stubGlobal("fetch", () => new Promise((_, no) => (free = () => no("gone"))));
    save([]);
    await waitFor(() => expect(status().textContent).toBe("Saving…"));
    await act(async () => free?.());
    await waitFor(() => expect(status().textContent).toBe("Couldn't save: gone"));
  });

  test("a page that lost its file isn't written", async () => {
    const { site, panel, save } = await editor();
    site.page = { address: "/a/", file: undefined };
    panel.change("a/page.yaml");
    await screen.findByText("Nothing on this page can be edited here.");
    save([]);
    await act(async () => undefined);
    expect(site.writes).toHaveLength(0);
  });
});

describe("changes made elsewhere", { tags: ["smoke"] }, () => {
  test("its page file or media record reads the page again; other files don't", async () => {
    const site = serve(PAGE);
    const { change } = open();
    await screen.findByRole("heading", { name: "Antarctica" });
    const reads = site.reads;
    change("b/page.yaml");
    expect(site.reads).toBe(reads);
    site.page = { ...PAGE, title: "South" };
    change("a/page.yaml");
    expect(await screen.findByRole("heading", { name: "South" })).toBeTruthy();
    change("a/media.yaml");
    await waitFor(() => expect(site.reads).toBe(reads + 2));
  });

  test("on Home its media record is the content folder's; a page with no file reads on any change", async () => {
    const site = serve({ ...PAGE, address: "/", folder: "", file: "page.yaml" });
    const first = open({ address: "/" });
    await screen.findByRole("heading", { name: "Antarctica" });
    const reads = site.reads;
    first.change("media.yaml");
    await waitFor(() => expect(site.reads).toBe(reads + 1));
    first.view.unmount();
    site.page = { address: "/x/", file: undefined };
    const second = open({ address: "/x/" });
    await screen.findByText("Nothing on this page can be edited here.");
    const now = site.reads;
    second.change("anything.yaml");
    await waitFor(() => expect(site.reads).toBe(now + 1));
  });
});

/** A screen that says what it was given. */
const Shows = ({ address, page, go }: ToolProps) =>
  createElement(
    "div",
    null,
    createElement("p", null, `at ${address} ${page?.title ?? "no page"}`),
    createElement("button", { type: "button", onClick: () => go({ name: "page" }) }, "Done"),
  );
const Fails = () => createElement("p", null, useRowChecks("details").join("|") || "passes");

/** Presses a key where the focus is. */
const press = (key: string): void => {
  fireEvent.keyDown(document.activeElement as Element, { key });
};

describe("the head's menu, its screens and the foot", { tags: ["smoke"] }, () => {
  test("the menu opens on the first item, the arrows move, Escape gives back the focus", async () => {
    addScreen({ id: "history", name: "History", order: 2, Screen: Shows });
    addScreen({ id: "needs", name: "Needs you", order: 1, Screen: Shows });
    serve(PAGE);
    open();
    await screen.findByRole("heading", { name: "Antarctica" });
    const button = screen.getByRole("button", { name: "Menu" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    // Closed, there is no list in the page for the button to name.
    expect(button.hasAttribute("aria-controls")).toBe(false);
    fireEvent.click(button);
    const items = screen.getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(["Needs you", "History"]);
    expect(document.activeElement).toBe(items[0]);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(button.getAttribute("aria-controls") ?? "")).toBeTruthy();
    press("ArrowDown");
    expect(document.activeElement).toBe(items[1]);
    press("ArrowDown");
    expect(document.activeElement).toBe(items[0]);
    press("ArrowUp");
    expect(document.activeElement).toBe(items[1]);
    press("Home");
    expect(document.activeElement).toBe(items[0]);
    press("End");
    expect(document.activeElement).toBe(items[1]);
    press("x");
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true });
    const heard = vi.fn<() => void>();
    document.addEventListener("keydown", heard);
    act(() => {
      items[1]?.dispatchEvent(escape);
    });
    document.removeEventListener("keydown", heard);
    // Escape closed the menu only: the panel's own Escape never heard it.
    expect(heard).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button);
    // ↑ opens on the last item; Tab closes and leaves the focus to move on; a click shuts it too.
    fireEvent.keyDown(button, { key: "ArrowUp" });
    expect(document.activeElement?.textContent).toBe("History");
    press("Tab");
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.keyDown(button, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("Needs you");
    fireEvent.keyDown(button, { key: "Enter" });
    fireEvent.click(button);
    expect(screen.queryByRole("menu")).toBeNull();
    // A press outside it closes it; one inside doesn't.
    fireEvent.click(button);
    fireEvent.pointerDown(screen.getByRole("menu"));
    expect(screen.queryByRole("menu")).not.toBeNull();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  test("an item opens its screen with Back; it is kept for a reload, and goes when unknown", async () => {
    addScreen({ id: "history", name: "History", order: 2, Screen: Shows });
    serve(PAGE);
    const { view } = open();
    await screen.findByRole("heading", { name: "Antarctica" });
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "History" }));
    const heading = await screen.findByRole("heading", { name: "History" });
    expect(document.activeElement).toBe(heading);
    expect(screen.getByText("at /a/ Antarctica")).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem("manage:place") ?? "{}").screen).toEqual({
      name: "tool",
      tool: "history",
    });
    view.unmount();
    const { keys } = open();
    expect(await screen.findByRole("heading", { name: "History" })).toBeTruthy();
    let back = false;
    act(() => {
      back = keys.back();
    });
    expect(back).toBe(true);
    expect(await screen.findByRole("heading", { name: "Antarctica" })).toBeTruthy();
    // Back from a menu screen, the Menu button that opened it takes the focus again.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Menu" }));
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "History" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back to Antarctica" }));
    expect(await screen.findByRole("heading", { name: "Antarctica" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Menu" }));
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "History" }));
    fireEvent.click(await screen.findByRole("button", { name: "Done" }));
    expect(await screen.findByRole("heading", { name: "Antarctica" })).toBeTruthy();
    cleanup();
    sessionStorage.setItem(
      "manage:place",
      JSON.stringify({ address: "/a/", screen: { name: "tool", tool: "nothing" } }),
    );
    open();
    expect(await screen.findByRole("heading", { name: "Antarctica" })).toBeTruthy();
  });

  test("a screen opens on a page with no file, given no page", async () => {
    addScreen({ id: "history", name: "History", order: 2, Screen: Shows });
    serve({ address: "/x/", file: undefined });
    open({ address: "/x/" });
    await screen.findByText("Nothing on this page can be edited here.");
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "History" }));
    expect(await screen.findByText("at /x/ no page")).toBeTruthy();
  });

  test("a row's screen holds its kind's tools under its editor, and Details its parts", async () => {
    editRows(["details"], Details);
    addDetailsPart({
      id: "t",
      order: 1,
      Part: ({ page }) => createElement("p", null, `part of ${page.title}`),
    });
    addRowTool({
      id: "t",
      order: 1,
      kinds: ["details"],
      Part: ({ row }) => createElement("p", null, `tool for ${row.kind}`),
    });
    addDetailsPart({ id: "s", order: 0, Part: () => createElement("p", null, "first part") });
    addRowTool({
      id: "s",
      order: 0,
      kinds: ["details"],
      Part: () => createElement("p", null, "first tool"),
    });
    addRowTool({
      id: "u",
      order: 2,
      kinds: ["gear"],
      Part: () => createElement("p", null, "gear tool"),
    });
    serve(PAGE);
    open();
    fireEvent.click(await screen.findByRole("button", { name: /Details/ }));
    expect(await screen.findByText("part of Antarctica")).toBeTruthy();
    expect(screen.getByText("tool for details")).toBeTruthy();
    expect(screen.queryByText("gear tool")).toBeNull();
    const words = [...document.querySelectorAll("p")].map((p) => p.textContent);
    expect(words.indexOf("first part")).toBeLessThan(words.indexOf("part of Antarctica"));
    expect(words.indexOf("first tool")).toBeLessThan(words.indexOf("tool for details"));
  });

  test("the foot holds its parts beside the status; a row's screen reads its failed checks", async () => {
    addFoot({ id: "b", order: 2, Part: () => createElement("span", null, "second") });
    addFoot({
      id: "a",
      order: 1,
      Part: ({ page }) => createElement("span", null, `first ${page?.title}`),
    });
    editRows(["details"], Fails);
    serve({
      ...PAGE,
      failed: [
        { row: "details", message: "a page needs a title" },
        { row: "details", message: "a held mark", warn: true },
        { row: "details", message: "Course is still to fill in", warn: true, fill: true },
        { row: "body.0", message: "other" },
      ],
    });
    open();
    await screen.findByRole("heading", { name: "Antarctica" });
    const foot = region().querySelector(".foot-parts");
    expect(foot?.textContent).toBe("first Antarcticasecond");
    // A row a check fails on is marked on the list; one with only a held mark isn't.
    const details = screen.getByRole("button", { name: /Details/ });
    expect(details.hasAttribute("data-failed")).toBe(true);
    expect(details.textContent).toContain("Check fails");
    fireEvent.click(details);
    // Its screen lists why, a held mark apart, and not a fact to fill in (its field says so).
    const checks = await screen.findByRole("list", { name: "Checks on this part" });
    expect(
      [...checks.querySelectorAll("li")].map((l) => [l.textContent, l.hasAttribute("data-warn")]),
    ).toEqual([
      ["a page needs a title", false],
      ["a held mark", true],
    ]);
    expect(screen.getByText("a page needs a title|a held mark")).toBeTruthy();
    editRows(["details"], Details);
  });

  test("in a shadow root, as on the site, Back gives the focus to the part of the foot that opened", async () => {
    addScreen({ id: "opened", name: "Opened", order: 9, menu: false, Screen: Shows });
    addFoot({
      id: "opener",
      order: 3,
      Part: ({ go }) =>
        createElement(
          "button",
          { type: "button", onClick: () => go({ name: "tool", tool: "opened" }) },
          "Open it",
        ),
    });
    serve(PAGE);
    const host = document.createElement("div");
    document.body.append(host);
    const box = document.createElement("div");
    host.attachShadow({ mode: "open" }).append(box);
    const { keys } = open({}, box);
    const inside = within(box);
    await inside.findByRole("heading", { name: "Antarctica" });
    const button = inside.getByRole("button", { name: "Open it" });
    button.focus();
    fireEvent.click(button);
    await inside.findByRole("heading", { name: "Opened" });
    act(() => {
      keys.back();
    });
    await inside.findByRole("heading", { name: "Antarctica" });
    expect(host.shadowRoot?.activeElement).toBe(inside.getByRole("button", { name: "Open it" }));
  });
});

/** A screen that says the width it is drawn at. */
const Big = () => createElement("p", null, `At ${useDock()}`);
/** A Settings screen that opens Places. */
const Lists = ({ go }: ToolProps) =>
  createElement(
    "button",
    { type: "button", onClick: () => go({ name: "tool", tool: "places" }) },
    "Places",
  );

describe("screens Settings lists, and the width a screen reads", { tags: ["smoke"] }, () => {
  test("a screen Settings lists steps back to Settings, by Back and by Escape", async () => {
    addScreen({ id: "settings", name: "Settings", order: 4, Screen: Lists });
    addScreen({ id: "places", name: "Places", order: 5, menu: false, settings: true, Screen: Big });
    serve(PAGE);
    const { keys } = open();
    await screen.findByRole("heading", { name: "Antarctica" });
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(screen.queryByRole("menuitem", { name: "Places" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Settings" }));
    fireEvent.click(await screen.findByRole("button", { name: "Places" }));
    expect(await screen.findByRole("heading", { name: "Places" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to Settings" }));
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Places" }));
    await screen.findByRole("heading", { name: "Places" });
    act(() => {
      keys.back();
    });
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeTruthy();
    act(() => {
      keys.back();
    });
    expect(await screen.findByRole("heading", { name: "Antarctica" })).toBeTruthy();
  });

  test("a screen Settings lists, opened again after a reload, steps back to Settings", async () => {
    addScreen({ id: "settings", name: "Settings", order: 4, menu: false, Screen: Lists });
    addScreen({ id: "alone", name: "Alone", order: 6, settings: true, Screen: Shows });
    serve(PAGE);
    sessionStorage.setItem(
      "manage:place",
      JSON.stringify({ address: "/a/", screen: { name: "tool", tool: "alone" } }),
    );
    open();
    expect(await screen.findByRole("button", { name: "Back to Settings" })).toBeTruthy();
  });

  test("a screen reads the width it is drawn at", async () => {
    addScreen({ id: "big", name: "Big", order: 7, Screen: Big });
    serve(PAGE);
    open();
    await screen.findByRole("heading", { name: "Antarctica" });
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Big" }));
    expect(await screen.findByText("At panel")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Width: Panel" }));
    expect(screen.getByText("At wide")).toBeTruthy();
  });
});

/** A screen holding as many values unsaved as its box says. */
const Holds = () => {
  const [n, setN] = useState(0);
  useUnsaved(n);
  return createElement(
    "button",
    { type: "button", onClick: () => setN((was) => (was + 1) % 3) },
    `Holding ${n}`,
  );
};

describe("values a form holds unsaved", { tags: ["regression"] }, () => {
  test("the foot says how many fields aren't saved, never Saved, until they are", async () => {
    addScreen({ id: "holds", name: "Holds", order: 8, Screen: Holds });
    serve(PAGE);
    open();
    await screen.findByRole("heading", { name: "Antarctica" });
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Holds" }));
    const hold = await screen.findByRole("button", { name: "Holding 0" });
    expect(footStatus().textContent).toBe("Saved");
    fireEvent.click(hold);
    expect(footStatus().textContent).toBe("1 field not saved");
    expect(footStatus().dataset["status"]).toBe("refused");
    fireEvent.click(hold);
    expect(footStatus().textContent).toBe("2 fields not saved");
    fireEvent.click(hold);
    expect(footStatus().textContent).toBe("Saved");
    fireEvent.click(hold);
    // Leaving the screen lets its values go, and the foot with them.
    fireEvent.click(screen.getByRole("button", { name: "Back to Antarctica" }));
    await screen.findByRole("heading", { name: "Antarctica" });
    expect(footStatus().textContent).toBe("Saved");
  });
});

describe("a page the site can't draw", { tags: ["smoke"] }, () => {
  test("is said in the foot and marked on the row being edited, until the site draws it", async () => {
    serve(PAGE);
    let tell: ((problem: string | undefined) => void) | undefined;
    const stop = vi.fn<() => void>();
    const { view } = open({
      onProblem: (h) => {
        tell = h;
        return stop;
      },
    });
    await screen.findByRole("heading", { name: "Antarctica" });
    fireEvent.click(screen.getByRole("button", { name: "Gear" }));
    await screen.findByRole("heading", { name: "Gear" });
    act(() => tell?.("gear: no such saw"));
    expect(footStatus().textContent).toContain("(gear: no such saw)");
    expect(footStatus().dataset["status"]).toBe("refused");
    fireEvent.click(screen.getByRole("button", { name: "Back to Antarctica" }));
    await screen.findByRole("heading", { name: "Antarctica" });
    const marked = region().querySelectorAll("[data-failed]");
    expect([...marked].map((r) => r.textContent)).toEqual([expect.stringContaining("Gear")]);
    act(() => tell?.(undefined));
    expect(region().querySelector("[data-failed]")).toBeNull();
    expect(footStatus().dataset["status"]).toBe("idle");
    view.unmount();
    expect(stop).toHaveBeenCalledOnce();
  });
});

/** A row's editor of one field. */
const Words = () => createElement("input", { "aria-label": "Words" });

describe("the heading", { tags: ["smoke"] }, () => {
  test("never takes the focus from a field being typed in", async () => {
    // A row whose kind changes as it's read again, so its screen's heading is drawn anew.
    editRows(["note", "text"], Words);
    const site = serve({ ...PAGE, rows: [{ id: "body.0", kind: "note", text: "Hi" }] });
    sessionStorage.setItem(
      "manage:place",
      JSON.stringify({ address: "/a/", screen: { name: "row", row: "body.0" } }),
    );
    const { change } = open();
    const words = await screen.findByRole("textbox", { name: "Words" });
    words.focus();
    site.page = { ...PAGE, rows: [{ id: "body.0", kind: "text", text: "Hi" }] };
    change("a/page.yaml");
    await screen.findByRole("heading", { name: "Text" });
    expect(document.activeElement).toBe(words);
  });
});

describe("the first screen's seams, and the outline at Full", { tags: ["smoke"] }, () => {
  test("a section's card, the body and a locked row's card draw the parts given them", async () => {
    addSectionPart({
      id: "t-section",
      order: 1,
      Meta: ({ n, fallback }) => createElement("span", null, n === 0 ? "12 pictures" : fallback),
      Part: ({ n }) => createElement("p", null, `section part ${n}`),
    });
    addBodyPart({ id: "t-body", order: 1, Part: () => createElement("p", null, "body part") });
    addRowCardPart({
      id: "t-cook",
      order: 1,
      kinds: ["cook"],
      Part: ({ row }) => createElement("p", null, `cook part ${row.id}`),
    });
    serve({ ...PAGE, rows: [...PAGE.rows, { id: "cook", kind: "cook", text: "" }] });
    open();
    await screen.findByRole("heading", { name: "Antarctica" });
    const gear = screen.getByRole("article", { name: "Gear" });
    expect(within(gear).getByText("section part 0")).toBeTruthy();
    expect(within(gear).getByText("12 pictures")).toBeTruthy();
    expect(screen.getByText("body part")).toBeTruthy();
    const recipe = screen.getByRole("article", { name: "Recipe" });
    expect(within(recipe).getByText("cook part cook")).toBeTruthy();
  });

  test("at Full, the page opens as its outline beside its first row, with no Back", async () => {
    localStorage.setItem("manage:dock", JSON.stringify("full"));
    addListPart({ id: "t-list", order: 1, Part: () => createElement("p", null, "list part") });
    serve(PAGE);
    open();
    const outline = await screen.findByRole("navigation", { name: "The page" });
    expect(outline.querySelector("[data-open]")?.textContent).toContain("Details");
    // What stands above a page's rows stands above its outline.
    expect(within(outline).getByText("list part")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Details" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Back/ })).toBeNull();
  });

  test("at Full, an entry a list page lists is drawn in two as well, each side scrolling", async () => {
    localStorage.setItem("manage:dock", JSON.stringify("full"));
    serve({ ...PAGE, kind: "post" });
    open();
    await screen.findByRole("navigation", { name: "The page" });
    expect(region().querySelector(".screen")?.hasAttribute("data-split")).toBe(true);
    // The entry's own facts can't be read here: its heading stands in once that is known.
    await screen.findByRole("heading", { name: "Antarctica" });
    // A screen in one column is not.
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await screen.findAllByRole("link");
    expect(region().querySelector(".screen")?.hasAttribute("data-split")).toBe(false);
  });

  test("at Full, nothing is outlined on the site the panel covers", async () => {
    localStorage.setItem("manage:dock", JSON.stringify("full"));
    serve(PAGE);
    document.body.insertAdjacentHTML("afterbegin", `<main><h1>On the site</h1></main>`);
    open();
    await screen.findByRole("navigation", { name: "The page" });
    expect(screen.getByRole("heading", { name: "Details" })).toBeTruthy();
    expect(document.querySelector(".outline")).toBeNull();
  });

  test("at Full, a row's screen keeps the page's outline beside it, the row marked", async () => {
    localStorage.setItem("manage:dock", JSON.stringify("full"));
    serve(PAGE);
    open();
    fireEvent.click(await screen.findByRole("button", { name: /^Details/ }));
    const outline = await screen.findByRole("navigation", { name: "The page" });
    expect(outline.querySelector("[data-open]")?.textContent).toContain("Details");
    fireEvent.click(within(outline).getByRole("button", { name: "Gear" }));
    await waitFor(() =>
      expect(
        screen.getByRole("navigation", { name: "The page" }).querySelector("[data-open]"),
      ).toBeTruthy(),
    );
  });
});

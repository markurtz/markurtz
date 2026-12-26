// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The Facts row, and an entry's facts from its list: one form from the kind's rules, values the
// site would refuse held with the site's reason, the rest written at once.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createElement, useContext } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { parse } from "yaml";
import * as api from "../../../../../src/site/panel/api.ts";
import { EntryFacts, EntrySave } from "../../../../../src/site/panel/fields/EntryFacts.tsx";
import { Facts, FactsForm } from "../../../../../src/site/panel/fields/Facts.tsx";
import { siteWithOrgs } from "../../../../../src/site/panel/fields/orgs.ts";
import { specsOf } from "../../../../../src/site/panel/fields/spec.ts";
import { kindNamed } from "@markurtz/content/kinds";
import { PAUSE_MS } from "../../../../../src/site/panel/fields/typed.tsx";
import { UnsavedContext } from "../../../../../src/site/panel/unsaved.ts";
import type { EditorProps } from "../../../../../src/site/panel/registry.ts";
import { forgetOrgWords } from "../../../../../src/site/panel/fields/orgs.ts";
import * as entries from "../../../../../src/site/panel/structure/api.ts";

vi.mock("../../../../../src/site/panel/api.ts", async (real) => ({
  ...(await real<typeof api>()),
  readSettings: vi.fn<typeof api.readSettings>(),
  readPages: vi.fn<typeof api.readPages>(),
  readNames: vi.fn<typeof api.readNames>(),
  readPage: vi.fn<typeof api.readPage>(),
  writePage: vi.fn<typeof api.writePage>(),
  stagePicture: vi.fn<typeof api.stagePicture>(),
  readAlbumGear: vi.fn<typeof api.readAlbumGear>(),
}));
vi.mock("../../../../../src/site/panel/structure/api.ts", async (real) => ({
  ...(await real<typeof entries>()),
  readEntries: vi.fn<typeof entries.readEntries>(),
}));

/** An Experience entry, as the list reads it: a role's name by its folder. */
const role = (folder: string, title: string) => ({
  folder: `professional/experience/${folder}`,
  address: `/professional/experience/${folder}`,
  path: `/professional/experience/${folder}`,
  kind: "experience",
  title,
  facts: {},
});

const RAW = parse(
  readFileSync(
    resolve(import.meta.dirname, "../../../../../../../apps/web/src/content/site.yaml"),
    "utf8",
  ),
);

const DOC = {
  title: "Scaling",
  date: 2019,
  order: 1,
  tags: ["talk"],
  facts: { venue: "Ames", org: "personal" },
};

const TALK: api.PageView = {
  address: "/professional/speaking/scaling/",
  folder: "professional/speaking/scaling",
  file: "professional/speaking/scaling/page.yaml",
  stamp: "s1",
  title: "Scaling",
  summary: "",
  kind: "talk",
  doc: DOC,
  rows: [{ id: "facts", kind: "facts", text: "" }],
};

const props = (page: api.PageView = TALK): EditorProps => ({
  page,
  row: page.rows[0] as EditorProps["row"],
  save: vi.fn<EditorProps["save"]>(),
  typing: undefined,
  onTyping: vi.fn<EditorProps["onTyping"]>(),
});

beforeEach(() => {
  forgetOrgWords();
  vi.mocked(entries.readEntries).mockResolvedValue({
    kinds: ["experience"],
    entries: [role("washu", "Washington University in St. Louis")],
  } as unknown as Awaited<ReturnType<typeof entries.readEntries>>);
  vi.mocked(api.readSettings).mockResolvedValue({ raw: RAW, stamp: "x" });
  vi.mocked(api.readPages).mockResolvedValue([{ address: "/", title: "Home" }]);
  vi.mocked(api.readNames).mockResolvedValue(
    new Map([
      ["toolkit", new Map([["kreg jig", "Kreg Jig"]])],
      ["pictures", new Map([["home/01", "home/01"]])],
    ]),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

/** The option of a segmented control by its value. */
const pickOf = (group: HTMLElement, value: string): HTMLInputElement =>
  group.querySelector<HTMLInputElement>(`input[value="${value}"]`) as HTMLInputElement;

describe("the Facts row", { tags: ["smoke"] }, () => {
  test("says it is reading, then draws the kind's fields with the page's values", async () => {
    render(createElement(Facts, props()));
    expect(screen.getByText("Reading the settings…")).toBeTruthy();
    expect(await screen.findByLabelText<HTMLInputElement>("Venue")).toHaveProperty("value", "Ames");
    const org = screen.getByLabelText<HTMLSelectElement>("Organization");
    expect(org.value).toBe("personal");
    // Its choices read as each role's name, read with the settings; one with no entry as itself.
    expect(
      within(org).getByRole("option", { name: "Washington University in St. Louis" }),
    ).toBeTruthy();
    expect(within(org).getByRole("option", { name: "Personal" })).toBeTruthy();
    // An org with no role of its own reads as its id, written as a word.
    expect(within(org).getByRole("option", { name: "Burst" })).toBeTruthy();
  });

  test("a role's names that can't be read leave its ids as words, and are asked for again", async () => {
    forgetOrgWords();
    vi.mocked(entries.readEntries).mockClear().mockRejectedValueOnce(new Error("offline"));
    render(createElement(Facts, props()));
    const org = await screen.findByLabelText<HTMLSelectElement>("Organization");
    await waitFor(() => expect(entries.readEntries).toHaveBeenCalledTimes(1));
    expect(within(org).getByRole("option", { name: "Washu" })).toBeTruthy();
    cleanup();
    render(createElement(Facts, props()));
    await waitFor(() =>
      expect(
        within(screen.getByLabelText("Organization")).getByRole("option", {
          name: "Washington University in St. Louis",
        }),
      ).toBeTruthy(),
    );
  });

  test("writes a value the site takes at once, and takes out one emptied", async () => {
    const p = props();
    render(createElement(Facts, p));
    fireEvent.change(await screen.findByLabelText(/^Organization/), { target: { value: "washu" } });
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["facts", "org"], value: "washu" }]);
    const eventKind = screen.getByLabelText(/^The event link is/);
    fireEvent.change(eventKind, { target: { value: "event" } });
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["facts", "eventKind"], value: "event" }]);
    fireEvent.change(eventKind, { target: { value: "" } });
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["facts", "eventKind"], value: undefined }]);
  });

  test("holds a value the site would refuse with its reason, until it passes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const p = props();
    const told = vi.fn<(form: string, n: number) => void>();
    render(createElement(UnsavedContext.Provider, { value: told }, createElement(Facts, p)));
    const date = await screen.findByLabelText<HTMLInputElement>(/^Date/);
    fireEvent.change(date, { target: { value: "20x9" } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).not.toHaveBeenCalled();
    // The panel hears the value held, so its foot doesn't say Saved.
    expect(told).toHaveBeenLastCalledWith(expect.any(String), 1);
    expect(screen.getByRole("alert").textContent).toBe(
      "Not saved: a day, such as 2024-06-12, or a month or a year until the day is known",
    );
    expect(date.value).toBe("20x9");
    fireEvent.change(date, { target: { value: "2020" } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["date"], value: 2020 }]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(told).toHaveBeenLastCalledWith(expect.any(String), 0);
    // A rule's message in zod's own words is said in the site's.
    const at = screen.getByLabelText<HTMLInputElement>(/^Date/);
    fireEvent.change(at, { target: { value: "" } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(screen.getByRole("alert").textContent).not.toMatch(/Invalid input|expected/);
  });

  test("holds a needed field emptied, saying it is needed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const p = props({ ...TALK, doc: { ...DOC, facts: { venue: "Ames" } } });
    render(createElement(Facts, p));
    const venue = await screen.findByLabelText(/^Venue/);
    fireEvent.change(venue, { target: { value: "" } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).not.toHaveBeenCalled();
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toContain(
      "Not saved: Venue is needed.",
    );
  });

  test("a new draft's fact to fill in shows empty, and a guess can be kept as it is", async () => {
    const p = props({
      ...TALK,
      doc: { ...DOC, facts: { venue: "[confirm the venue]", org: "personal" } },
      toFill: [{ path: ["facts", "venue"] }, { path: ["facts", "org"], guess: "personal" }],
    });
    render(createElement(Facts, p));
    const venue = await screen.findByLabelText<HTMLInputElement>(/^Venue/);
    // Never the mark's own words in the field: To fill in stands above it.
    expect(venue.value).toBe("");
    expect(
      screen.getByText("1 fact to fill in · 1 guess to check before this draft can go live"),
    ).toBeTruthy();
    expect(screen.getByText("To fill in")).toBeTruthy();
    expect(screen.getByText("A guess")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep the guess for Organization" }));
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["facts", "org"], value: "personal" }]);
  });

  test("says why the settings can't be read, and when the page has no facts", async () => {
    vi.mocked(api.readSettings).mockRejectedValue(new Error("down"));
    render(createElement(Facts, props()));
    expect(await screen.findByText("down")).toBeTruthy();
    cleanup();
    vi.mocked(api.readSettings).mockRejectedValue("odd");
    render(createElement(Facts, props()));
    expect(await screen.findByText("odd")).toBeTruthy();
    cleanup();
    vi.mocked(api.readSettings).mockResolvedValue({ raw: RAW, stamp: "x" });
    render(createElement(Facts, props({ ...TALK, kind: undefined })));
    expect(await screen.findByText("This page has no facts to edit.")).toBeTruthy();
  });

  test("reads nothing more once it is gone", async () => {
    const done = Promise.withResolvers<api.SiteFile>();
    vi.mocked(api.readSettings).mockReturnValue(done.promise);
    render(createElement(Facts, props())).unmount();
    done.resolve({ raw: RAW, stamp: "x" });
    cleanup();
    const fail = Promise.withResolvers<api.SiteFile>();
    vi.mocked(api.readSettings).mockReturnValue(fail.promise);
    render(createElement(Facts, props())).unmount();
    fail.reject(new Error("late"));
    await Promise.resolve();
    expect(screen.queryByText("late")).toBeNull();
  });
});

describe("lines, links and words in the Facts row", { tags: ["smoke"] }, () => {
  const PROJECT: api.PageView = {
    ...TALK,
    address: "/lab/projects/stool/",
    kind: "project",
    doc: {
      title: "Stool",
      summary: "A stool.",
      date: 2024,
      order: 1,
      tags: [],
      facts: { type: "woodworking", gear: ["saw"], design: { plans: 2 } },
    },
  };

  test("a line added stays in the form unwritten until it is filled in", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const p = props({
      ...TALK,
      kind: "experience",
      doc: { title: "A", date: 2015, order: 1, facts: { titles: ["Engineer"], bullets: ["Led"] } },
    });
    render(createElement(Facts, p));
    const what = await screen.findByRole("group", { name: /^What I did/ });
    fireEvent.click(within(what).getByRole("button", { name: "Add a line" }));
    const line = screen.getByLabelText<HTMLInputElement>("What I did, line 2");
    expect(screen.queryByText(/Not saved/)).toBeNull();
    expect(p.save).not.toHaveBeenCalled();
    fireEvent.change(line, { target: { value: " built " } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).toHaveBeenLastCalledWith([
      { path: ["facts", "bullets"], value: ["Led", "built"] },
    ]);
  });

  test("gear is picked from Toolkit's names, and one Toolkit lacks is marked to take out", async () => {
    const p = props(PROJECT);
    render(createElement(Facts, p));
    expect(
      await screen.findByText("Toolkit has no such name, so the site can't build: remove it."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add from Toolkit" }));
    const list = screen.getByRole("list", { name: "Find on Toolkit" });
    fireEvent.click(within(list).getByRole("button", { name: "Kreg Jig" }));
    expect(p.save).toHaveBeenLastCalledWith([
      { path: ["facts", "gear"], value: ["saw", "Kreg Jig"] },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Add from Toolkit" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Festool" } });
    expect(
      screen.getByText("Toolkit has no such name. Add it on Toolkit's page first."),
    ).toBeTruthy();
  });

  test("a plans number the page's own files don't show is held, not written", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const p = props({ ...PROJECT, files: [1, 3] });
    render(createElement(Facts, p));
    const plans = await screen.findByLabelText<HTMLInputElement>(/^Plans/);
    expect(screen.getByRole("alert").textContent).toBe(
      "This page has no file 2 the site shows: add it under Pictures, or give a web address.",
    );
    fireEvent.change(plans, { target: { value: "4" } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/^Not saved: This page has no file 4/);
    fireEvent.change(plans, { target: { value: "3" } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["facts", "design"], value: { plans: 3 } }]);
    expect(screen.queryByText(/Not saved/)).toBeNull();
  });

  test("a site picture's key no picture has is held, not written", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const p = props();
    render(createElement(Facts, p));
    const key = await screen.findByLabelText<HTMLInputElement>(/^Or a site picture/);
    expect(key.list?.querySelectorAll("option")).toHaveLength(1);
    fireEvent.change(key, { target: { value: "home/0" } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(
      "Not saved: No picture the site shows has the key home/0: drop one in, or pick a key from the list.",
    );
    fireEvent.change(key, { target: { value: "home/01" } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["facts", "img"], value: "home/01" }]);
  });

  test("a change that breaks a rule across the facts is held, with the rule's reason", async () => {
    const p = props({ ...PROJECT, files: [2] });
    render(createElement(Facts, p));
    const design = await screen.findByRole("group", { name: /^Design/ });
    fireEvent.click(within(design).getByRole("button", { name: /^Remove / }));
    expect(p.save).not.toHaveBeenCalled();
    // Said where the change was made, and the focus goes on to the Add that took Remove's place.
    const add = screen.getByRole("button", { name: /^Add design/i });
    expect(document.activeElement).toBe(add);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Not saved: a project needs a build, a design or code");
    expect(add.getAttribute("aria-describedby")).toBe(alert.id);
    // Another change is written: it doesn't break the rule.
    // A short choice is a segmented control: its option picked.
    fireEvent.click(pickOf(screen.getByRole("radiogroup", { name: /^Type/ }), "3d-printing"));
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["facts", "type"], value: "3d-printing" }]);
  });

  test("a rule broken by hand is said, and other changes are still written", async () => {
    const p = props({
      ...PROJECT,
      doc: { ...PROJECT.doc, facts: { type: "woodworking" } },
    });
    render(createElement(Facts, p));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "a project needs a build, a design or code",
    );
    // A short choice is a segmented control: its option picked.
    fireEvent.click(pickOf(screen.getByRole("radiogroup", { name: /^Type/ }), "3d-printing"));
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["facts", "type"], value: "3d-printing" }]);
  });

  test("one either-or fact swapped for the other is written as one change, never half of it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const labels = (RAW as { labels: { software: Record<string, string[]> } }).labels.software;
    const p = props({
      ...TALK,
      address: "/professional/software/tool/",
      kind: "software",
      doc: {
        title: "Tool",
        summary: "A tool.",
        date: 2024,
        facts: {
          repo: "markurtz/tool",
          kind: labels["kind"]?.[0],
          role: labels["role"]?.[0],
          status: labels["status"]?.[0],
          org: "personal",
        },
      },
    });
    const told = vi.fn<(form: string, n: number) => void>();
    render(createElement(UnsavedContext.Provider, { value: told }, createElement(Facts, p)));
    // An owner beside a repo breaks the rule: held, with the rule's reason.
    fireEvent.change(await screen.findByLabelText(/^Account/), { target: { value: "markurtz" } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/^Not saved: software has a repo/);
    // The repo taken out: the two pass together, and go in one write. The repo alone gone, with
    // the owner still unwritten, would be a file the site refuses.
    fireEvent.change(screen.getByLabelText(/^Repository/), { target: { value: "" } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).toHaveBeenCalledTimes(1);
    expect(p.save).toHaveBeenLastCalledWith([
      { path: ["facts", "repo"], value: undefined },
      { path: ["facts", "owner"], value: "markurtz" },
    ]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(told).toHaveBeenLastCalledWith(expect.any(String), 0);
  });

  test("a change that would only pass with a value the file doesn't hold is held too", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const p = props();
    render(createElement(Facts, p));
    // An end before the start is refused and never written.
    fireEvent.change(await screen.findByLabelText(/^Until/), { target: { value: "2018" } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).not.toHaveBeenCalled();
    // The start moved before it: both are sound now, and both are written, so none stays unsaved.
    fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: "2017" } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).toHaveBeenCalledTimes(1);
    expect(p.save).toHaveBeenLastCalledWith([
      { path: ["date"], value: 2017 },
      { path: ["until"], value: 2018 },
    ]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a value held lets go once the file's own value changes outside the form", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const p = props();
    const told = vi.fn<(form: string, n: number) => void>();
    const drawn = (page: api.PageView) =>
      createElement(UnsavedContext.Provider, { value: told }, createElement(Facts, { ...p, page }));
    const view = render(drawn(TALK));
    const date = await screen.findByLabelText<HTMLInputElement>(/^Date/);
    fireEvent.change(date, { target: { value: "20x9" } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(told).toHaveBeenLastCalledWith(expect.any(String), 1);
    // The page read again with nothing changed at the field: the value typed stays.
    view.rerender(drawn({ ...TALK, doc: { ...DOC, title: "Scaling up" } }));
    expect(screen.getByLabelText<HTMLInputElement>(/^Date/).value).toBe("20x9");
    // The date put back another way (an Undo in Changes): the form shows the file's.
    view.rerender(drawn({ ...TALK, doc: { ...DOC, date: 2021 } }));
    expect(screen.getByLabelText<HTMLInputElement>(/^Date/).value).toBe("2021");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(told).toHaveBeenLastCalledWith(expect.any(String), 0);
  });

  test("Markdown is written as typed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const p = props({ ...TALK, kind: "experiment", doc: { title: "E", facts: {} } });
    render(createElement(Facts, p));
    fireEvent.change(await screen.findByLabelText(/^Setup/), {
      target: { value: "Tried *it*.  " },
    });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["facts", "setup"], value: "Tried *it*.  " }]);
  });

  test("a link to a file the page's own files don't show says so, and is held", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const p = props({
      ...TALK,
      kind: "research",
      files: [1, 3],
      doc: {
        title: "P",
        date: 2020,
        order: 1,
        tags: ["Paper"],
        facts: { venue: "V", links: { Paper: 2, Slides: 3 } },
      },
    });
    render(createElement(Facts, p));
    await screen.findByLabelText("Web address or file number, Links, line 1");
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toContain(
      "This page has no file 2 the site shows: add it under Pictures, or give a web address.",
    );
    fireEvent.change(screen.getByLabelText("Web address or file number, Links, line 1"), {
      target: { value: "4" },
    });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Web address or file number, Links, line 1"), {
      target: { value: "1" },
    });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).toHaveBeenLastCalledWith([
      { path: ["facts", "links"], value: { Paper: 1, Slides: 3 } },
    ]);
  });

  test("a link added stays unwritten until it has an address, and words are trimmed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const p = props({
      ...TALK,
      kind: "research",
      doc: {
        title: "P",
        date: 2020,
        order: 1,
        tags: ["Paper"],
        facts: { venue: "V", links: { Paper: "https://a.b" } },
      },
    });
    render(createElement(Facts, p));
    fireEvent.click(await screen.findByRole("button", { name: "Add a link" }));
    expect(p.save).not.toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLInputElement>("Label, Links, line 2").value).toBe("Link 2");
    fireEvent.change(screen.getByLabelText(/^Venue/), { target: { value: "  NeurIPS " } });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["facts", "venue"], value: "NeurIPS" }]);
  });

  test("a link's label is written without spaces around it, and the last link taken out writes none", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const p = props({
      ...TALK,
      kind: "research",
      doc: {
        title: "P",
        date: 2020,
        order: 1,
        tags: ["Paper"],
        facts: { venue: "V", links: { Paper: "https://a.b" } },
      },
    });
    render(createElement(Facts, p));
    fireEvent.change(await screen.findByLabelText("Label, Links, line 1"), {
      target: { value: " Docs " },
    });
    act(() => vi.advanceTimersByTime(PAUSE_MS));
    expect(p.save).toHaveBeenLastCalledWith([
      { path: ["facts", "links"], value: { Docs: "https://a.b" } },
    ]);
    fireEvent.click(screen.getByRole("button", { name: /^Remove: / }));
    expect(p.save).toHaveBeenLastCalledWith([{ path: ["facts", "links"], value: undefined }]);
  });
});

describe("an entry's facts from its list", { tags: ["smoke"] }, () => {
  test("are read by the entry's address and written one after another, saying how it went", async () => {
    vi.mocked(api.readPage).mockResolvedValue(TALK);
    const next = { ...TALK, stamp: "s2", doc: { ...DOC, facts: { venue: "Ames", org: "washu" } } };
    vi.mocked(api.writePage)
      .mockResolvedValueOnce({ ok: true, page: next })
      .mockResolvedValueOnce({ ok: false, clash: true, page: { ...next, stamp: "s3" } })
      .mockResolvedValueOnce({ ok: true, page: { ...next, stamp: "s4" } })
      .mockResolvedValueOnce({ ok: false, clash: false, message: "disk full" })
      .mockResolvedValueOnce({ ok: false, clash: true, page: { ...next, stamp: "s5" } })
      .mockRejectedValueOnce(new Error("offline"));
    const onTyping = vi.fn<(t: unknown) => void>();
    render(createElement(EntryFacts, { address: TALK.address, onTyping }));
    const org = await screen.findByLabelText<HTMLSelectElement>(/^Organization/);
    fireEvent.change(org, { target: { value: "washu" } });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(api.writePage).toHaveBeenLastCalledWith(TALK.address, "s1", [
      { path: ["facts", "org"], value: "washu" },
    ]);
    // The file changed beside the panel: the value goes once more, over the file as it is now.
    fireEvent.change(org, { target: { value: "burst" } });
    await waitFor(() =>
      expect(api.writePage).toHaveBeenLastCalledWith(TALK.address, "s3", [
        { path: ["facts", "org"], value: "burst" },
      ]),
    );
    expect(api.writePage).toHaveBeenCalledWith(TALK.address, "s2", expect.anything());
    fireEvent.change(org, { target: { value: "answers" } });
    expect(await screen.findByText(/disk full/)).toBeTruthy();
    expect(api.writePage).toHaveBeenLastCalledWith(TALK.address, "s4", expect.anything());
    // Its second go, over the file as it is now, can't be sent either: it says why.
    fireEvent.change(org, { target: { value: "burst" } });
    expect(await screen.findByText(/offline/)).toBeTruthy();
    // What an entry's screen draws outside a form writes nowhere.
    const { result } = renderHook(() => useContext(EntrySave));
    expect(result.current([])).toBeUndefined();
  });

  test("say why they can't be read, and when the entry has no page or no facts", async () => {
    vi.mocked(api.readPage).mockRejectedValue(new Error("gone"));
    render(createElement(EntryFacts, { address: "/a/" }));
    expect(await screen.findByText(/gone/)).toBeTruthy();
    cleanup();
    vi.mocked(api.readPage).mockRejectedValue("odd");
    render(createElement(EntryFacts, { address: "/a/" }));
    expect(await screen.findByText(/odd/)).toBeTruthy();
    cleanup();
    vi.mocked(api.readPage).mockResolvedValue({ address: "/a/", file: undefined });
    render(createElement(EntryFacts, { address: "/a/" }));
    expect(await screen.findByText("This page has no facts to edit.")).toBeTruthy();
    cleanup();
    vi.mocked(api.readPage).mockResolvedValue({ ...TALK, kind: undefined });
    render(createElement(EntryFacts, { address: "/a/" }));
    expect(await screen.findByText("This page has no facts to edit.")).toBeTruthy();
  });

  test("say they are saving, type without a panel around them, and stop once the entry is gone", async () => {
    vi.mocked(api.readPage).mockResolvedValue(TALK);
    const wrote = Promise.withResolvers<api.Wrote>();
    vi.mocked(api.writePage).mockReturnValueOnce(wrote.promise);
    render(createElement(EntryFacts, { address: TALK.address }));
    const venue = await screen.findByLabelText<HTMLInputElement>(/^Venue/);
    fireEvent.change(venue, { target: { value: "Boone" } });
    fireEvent.blur(venue);
    expect(await screen.findByText("Saving…")).toBeTruthy();
    // A second change waits for the first, which finds the entry gone.
    fireEvent.change(screen.getByLabelText(/^Organization/), { target: { value: "washu" } });
    wrote.resolve({ ok: false, clash: true, page: { address: TALK.address, file: undefined } });
    expect(await screen.findByText("This page has no facts to edit.")).toBeTruthy();
    await waitFor(() => expect(api.writePage).toHaveBeenCalledOnce());
  });

  test("shown for another entry, start again: nothing of the last entry shows over the next", async () => {
    const other = { ...TALK, address: "/professional/speaking/other/", title: "Other" };
    const slow = Promise.withResolvers<api.PageView>();
    vi.mocked(api.readPage).mockResolvedValueOnce(TALK).mockReturnValueOnce(slow.promise);
    vi.mocked(api.writePage).mockResolvedValue({ ok: true, page: TALK });
    const view = render(createElement(EntryFacts, { address: TALK.address }));
    fireEvent.change(await screen.findByLabelText(/^Organization/), { target: { value: "washu" } });
    expect(await screen.findByText("Saved")).toBeTruthy();
    view.rerender(createElement(EntryFacts, { address: other.address }));
    // The last entry's form and its Saved line are gone while the next is read.
    expect(screen.queryByText("Saved")).toBeNull();
    expect(screen.queryByLabelText(/^Venue/)).toBeNull();
    await act(async () => slow.resolve({ ...other, doc: { ...DOC, facts: { venue: "Boone" } } }));
    expect(screen.getByLabelText<HTMLInputElement>(/^Venue/).value).toBe("Boone");
  });

  test("a write that lands after its entry's screen is gone says nothing", async () => {
    vi.mocked(api.readPage).mockResolvedValue(TALK);
    const wrote = Promise.withResolvers<api.Wrote>();
    vi.mocked(api.writePage).mockReturnValueOnce(wrote.promise);
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const view = render(createElement(EntryFacts, { address: TALK.address }));
    const org = await screen.findByLabelText(/^Organization/);
    fireEvent.change(org, { target: { value: "washu" } });
    await screen.findByText("Saving…");
    // A second change is queued behind the first; the screen goes before either lands.
    fireEvent.change(org, { target: { value: "burst" } });
    view.unmount();
    vi.mocked(api.writePage).mockResolvedValueOnce({ ok: true, page: { ...TALK, stamp: "s3" } });
    await act(async () => wrote.resolve({ ok: true, page: { ...TALK, stamp: "s2" } }));
    // The queued write still goes, over the page as the first left it.
    await waitFor(() => expect(api.writePage).toHaveBeenCalledTimes(2));
    expect(api.writePage).toHaveBeenLastCalledWith(TALK.address, "s2", expect.anything());
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  test("write nothing for an entry with no file, and read nothing once gone", async () => {
    vi.mocked(api.readPage).mockResolvedValue(TALK);
    render(createElement(EntryFacts, { address: "/a/" })).unmount();
    await Promise.resolve();
    const fail = Promise.withResolvers<api.PageView>();
    vi.mocked(api.readPage).mockReturnValue(fail.promise);
    render(createElement(EntryFacts, { address: "/a/" })).unmount();
    fail.reject(new Error("late"));
    await Promise.resolve();
    expect(api.writePage).not.toHaveBeenCalled();
  });
});

describe("a picture dropped on the facts", { tags: ["smoke"] }, () => {
  test("is staged into the page's own media, on the Facts row and from a list", async () => {
    vi.mocked(api.stagePicture).mockResolvedValue({ n: 2, gaps: [] });
    vi.mocked(api.readPage).mockResolvedValue(TALK);
    vi.mocked(api.writePage).mockImplementation(async (_address, _stamp, edits) => ({
      ok: true,
      page: {
        ...TALK,
        stamp: "s2",
        doc: { ...DOC, facts: { ...DOC.facts, img: edits[0]?.value } },
      },
    }));
    const file = new File(["x"], "hall.jpg");
    render(createElement(Facts, props()));
    fireEvent.change(await screen.findByLabelText(/Drop a picture/), {
      target: { files: [file] },
    });
    expect(api.stagePicture).toHaveBeenLastCalledWith(TALK.address, file);
    cleanup();
    render(createElement(EntryFacts, { address: "/professional/speaking/other/" }));
    fireEvent.change(await screen.findByLabelText(/Drop a picture/), {
      target: { files: [file] },
    });
    expect(api.stagePicture).toHaveBeenLastCalledWith("/professional/speaking/other/", file);
    await screen.findByText("Picture 2 of this page's own");
  });
});

/** Antarctica's page as the site keeps it: its camera and lenses typed by hand. */
const ANTARCTICA: api.PageView = {
  address: "/studio/albums/antarctica/",
  folder: "studio/albums/antarctica",
  file: "studio/albums/antarctica/page.yaml",
  stamp: "a1",
  title: "Antarctica",
  summary: "",
  kind: "album",
  doc: parse(
    readFileSync(
      resolve(
        import.meta.dirname,
        "../../../../../../../apps/web/src/content/studio/albums/antarctica/page.yaml",
      ),
      "utf8",
    ),
  ) as api.PageView["doc"],
  rows: [{ id: "facts", kind: "facts", text: "" }],
};

describe("the facts form and the forms inside it", { tags: ["regression"] }, () => {
  test("is no form element, so a group's own form (an entry's Duplicate) submits by itself", async () => {
    const submitted = vi.fn<() => void>();
    const { container } = render(
      createElement(FactsForm, {
        fields: specsOf(kindNamed("talk"), await siteWithOrgs(RAW)),
        site: await siteWithOrgs(RAW),
        kind: "talk",
        doc: DOC,
        save: vi.fn<EditorProps["save"]>(),
        groups: [
          {
            id: "settings",
            label: "Settings",
            after: createElement(
              "form",
              {
                "aria-label": "Duplicate",
                onSubmit: (e: Event) => {
                  e.preventDefault();
                  submitted();
                },
              },
              createElement("button", { type: "submit" }, "Make the copy"),
            ),
          },
        ],
      }),
    );
    expect(container.querySelectorAll("form form")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Make the copy" }));
    expect(submitted).toHaveBeenCalledTimes(1);
  });
});

describe("an album's camera and lenses", { tags: ["regression"] }, () => {
  test("pictures that disagree with a typed fact show a guess beside it; only Accept writes it", async () => {
    vi.mocked(api.readAlbumGear).mockResolvedValue({ camera: "EOS R8 and Apple iPhone 15 Pro" });
    const p = props(ANTARCTICA);
    render(createElement(Facts, p));
    const accept = await screen.findByRole("button", { name: /^Accept / });
    expect(api.readAlbumGear).toHaveBeenCalledWith("studio/albums/antarctica");
    const chip = accept.closest(".k-fill") as HTMLElement;
    expect(chip.textContent).toContain("EOS R8 and Apple iPhone 15 Pro");
    expect(chip.textContent).toContain("Guess");
    // The typed fact stays in its field, and nothing is written until Accept.
    expect(screen.getByDisplayValue("Canon EOS R8")).toBeTruthy();
    expect(p.save).not.toHaveBeenCalled();
    fireEvent.click(accept);
    expect(p.save).toHaveBeenCalledWith([
      { path: ["facts", "camera"], value: "EOS R8 and Apple iPhone 15 Pro" },
    ]);
  });

  test("no guess where the pictures agree, where they can't be read, or on another kind of page", async () => {
    vi.mocked(api.readAlbumGear).mockResolvedValue({ camera: "Canon EOS R8" });
    render(createElement(Facts, props(ANTARCTICA)));
    await screen.findByDisplayValue("Canon EOS R8");
    await waitFor(() => expect(api.readAlbumGear).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: /^Accept / })).toBeNull();
    cleanup();
    vi.mocked(api.readAlbumGear).mockRejectedValue(new Error("offline"));
    render(createElement(Facts, props(ANTARCTICA)));
    await screen.findByDisplayValue("Canon EOS R8");
    expect(screen.queryByRole("button", { name: /^Accept / })).toBeNull();
    cleanup();
    vi.mocked(api.readAlbumGear).mockClear();
    render(createElement(Facts, props()));
    await screen.findByLabelText("Venue");
    expect(api.readAlbumGear).not.toHaveBeenCalled();
  });
});

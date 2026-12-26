// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// + New: a kind's form, its facts as menus, boxes or words, each problem at its field, and the site
// taken to the new draft once it is made.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { LONG_TITLE } from "../../../../../src/site/panel/Details.tsx";
import { WORDS } from "../../../../../src/site/panel/words.ts";
import type { NewForm } from "../../../../../src/site/panel/life/api.ts";
import { newScreenFor } from "../../../../../src/site/panel/life/New.tsx";
import { NEW_TITLE_KEY } from "../../../../../src/site/panel/life/parts.tsx";
import { keyWords, LIFE } from "../../../../../src/site/panel/life/words.ts";

const FORM: NewForm = {
  kind: "recipe",
  asks: ["course", "tags", "titles", "question"],
  choices: {
    course: {
      many: false,
      values: [
        { value: "main", words: "Mains" },
        { value: "side", words: "Sides" },
      ],
    },
    tags: {
      many: true,
      values: [
        { value: "grill", words: "Grill" },
        { value: "smoker", words: "Smoker" },
      ],
    },
  },
  lists: ["titles"],
  numbers: [],
  starts: {},
  suggests: {},
};

let sent: unknown[] = [];
let form: { status?: number; body: unknown } = { body: FORM };
let made: { status?: number; body: unknown } = { body: {} };
let went: string[] = [];

beforeEach(() => {
  sent = [];
  went = [];
  form = { body: FORM };
  sessionStorage.clear();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      sent.push(JSON.parse(String(init.body)));
      return Response.json(made.body, { status: made.status ?? 200 });
    }
    if (url !== "/_manage/api/site/new?kind=recipe") throw new Error(`asked ${url}`);
    return Response.json(form.body, { status: form.status ?? 200 });
  });
  vi.stubGlobal("location", { assign: (to: string) => went.push(to) });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = async () => {
  const Screen = newScreenFor("recipe");
  render(createElement(Screen, {} as Parameters<typeof Screen>[0]));
  return (await screen.findByLabelText(LIFE.newTitle)) as HTMLInputElement;
};

describe("newScreenFor", { tags: ["sanity"] }, () => {
  test("a refused draft whose first problem is a group of choices puts the focus on its first choice", async () => {
    made = { body: { ok: false, problems: { tags: "pick one" } } };
    const title = await open();
    fireEvent.change(title, { target: { value: "Buns" } });
    fireEvent.click(screen.getByRole("button", { name: LIFE.newGo }));
    expect(await screen.findByText("pick one")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Grill")));
    made = { body: {} };
  });

  test("sends a number fact as the number typed, and other words as they are to be refused", async () => {
    form = { body: { ...FORM, asks: ["question", "course"], numbers: ["question", "course"] } };
    made = { body: { ok: false, problems: {} } };
    const title = await open();
    fireEvent.change(title, { target: { value: "Buns" } });
    fireEvent.change(screen.getByLabelText(keyWords("question")), { target: { value: " 12 " } });
    fireEvent.click(screen.getByRole("button", { name: LIFE.newGo }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ facts: { question: 12 } });
    fireEvent.change(screen.getByLabelText(keyWords("question")), { target: { value: "1e3" } });
    fireEvent.click(screen.getByRole("button", { name: LIFE.newGo }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ facts: { question: "1e3" } });
    made = { body: {} };
  });

  test("names its screen by its kind, and says so while its form is read", async () => {
    expect(newScreenFor("recipe").displayName).toBe("Newrecipe");
    const Screen = newScreenFor("recipe");
    render(createElement(Screen, {} as Parameters<typeof Screen>[0]));
    expect(screen.getByText(LIFE.working)).toBeTruthy();
    await screen.findByLabelText(LIFE.newTitle);
  });

  test("a screen left before its form is read draws nothing more", async () => {
    const answers: ((r: Response) => void)[] = [];
    vi.stubGlobal("fetch", () => new Promise<Response>((r) => answers.push(r)));
    const Screen = newScreenFor("recipe");
    const { unmount } = render(createElement(Screen, {} as Parameters<typeof Screen>[0]));
    unmount();
    answers[0]?.(Response.json(FORM));
    await new Promise((r) => setTimeout(r, 0));
    expect(document.body.textContent).toBe("");
  });

  test("a form that can't be read says why", async () => {
    form = { status: 400, body: { error: "no kind gizmo" } };
    const Screen = newScreenFor("recipe");
    render(createElement(Screen, {} as Parameters<typeof Screen>[0]));
    expect(await screen.findByText(`${LIFE.failed}: no kind gizmo`)).toBeTruthy();
  });

  test("the title starts from Search's words and has focus; each fact is asked its way", async () => {
    sessionStorage.setItem(NEW_TITLE_KEY, "Biscuits");
    const title = await open();
    expect(title.value).toBe("Biscuits");
    expect(document.activeElement).toBe(title);
    const course = screen.getByLabelText(keyWords("course")) as HTMLSelectElement;
    expect([...course.options].map((o) => o.textContent)).toEqual([LIFE.choose, "Mains", "Sides"]);
    expect(screen.getByRole("group", { name: keyWords("tags") })).toBeTruthy();
    expect(screen.getByLabelText(keyWords("question")).tagName).toBe("INPUT");
    expect(screen.getByLabelText(LIFE.newSlug).getAttribute("aria-describedby")).toMatch(/-help$/);
  });

  test("a title past what a card holds says so as it is typed, and is still taken", async () => {
    const title = await open();
    fireEvent.change(title, { target: { value: "A".repeat(LONG_TITLE) } });
    expect(title.hasAttribute("aria-describedby")).toBe(false);
    fireEvent.change(title, { target: { value: "A".repeat(LONG_TITLE + 14) } });
    expect(screen.getByRole("status").textContent).toBe(WORDS.longTitle(LONG_TITLE + 14));
    expect(title.getAttribute("aria-describedby")).toMatch(/-long$/);
  });

  test("sends the title, the facts chosen and typed, and a slug when one is typed", async () => {
    made = {
      body: {
        ok: true,
        address: "/lab/recipes/biscuits/",
        folder: "lab/recipes/biscuits",
        shows: "/lab/recipes/biscuits/",
      },
    };
    sessionStorage.setItem(NEW_TITLE_KEY, "Biscuits");
    const title = await open();
    fireEvent.change(title, { target: { value: "Buttermilk biscuits" } });
    const course = screen.getByLabelText(keyWords("course"));
    fireEvent.change(course, { target: { value: "side" } });
    fireEvent.change(course, { target: { value: "" } });
    fireEvent.change(course, { target: { value: "side" } });
    fireEvent.click(screen.getByLabelText("Grill"));
    fireEvent.click(screen.getByLabelText("Smoker"));
    fireEvent.click(screen.getByLabelText("Grill"));
    fireEvent.change(screen.getByLabelText(keyWords("titles")), { target: { value: "Cook" } });
    const q = screen.getByLabelText(keyWords("question"));
    fireEvent.change(q, { target: { value: "Why?" } });
    fireEvent.change(q, { target: { value: "" } });
    fireEvent.change(screen.getByLabelText(LIFE.newSlug), { target: { value: " biscuits " } });
    fireEvent.click(screen.getByRole("button", { name: LIFE.newGo }));
    await waitFor(() => expect(went).toEqual(["/lab/recipes/biscuits/"]));
    expect(sent).toEqual([
      {
        kind: "recipe",
        title: "Buttermilk biscuits",
        slug: "biscuits",
        facts: { course: "side", tags: ["smoker"], titles: ["Cook"], question: undefined },
      },
    ]);
    expect(sessionStorage.getItem(NEW_TITLE_KEY)).toBeNull();
    // The panel opens the new page's Details there.
    expect(JSON.parse(sessionStorage.getItem("manage:place") ?? "{}")).toEqual({
      address: "/lab/recipes/biscuits/",
      screen: { name: "row", row: "details" },
    });
  });

  test("asks its date as its kind takes it, and opens a card-only entry's facts on its list", async () => {
    form = { body: { ...FORM, asks: [], date: "month", starts: { date: "2026-12" } } };
    made = { body: { ok: true, address: "/a/b/", folder: "a/b", shows: "/a/" } };
    await open();
    const date = screen.getByLabelText(LIFE.newDate) as HTMLInputElement;
    expect([date.type, date.value]).toEqual(["month", "2026-12"]);
    fireEvent.change(date, { target: { value: "2025-03" } });
    fireEvent.change(screen.getByLabelText(LIFE.newTitle), { target: { value: "B" } });
    fireEvent.click(screen.getByRole("button", { name: LIFE.newGo }));
    await waitFor(() => expect(went).toEqual(["/a/"]));
    expect(sent).toEqual([{ kind: "recipe", title: "B", facts: { date: "2025-03" } }]);
    expect(JSON.parse(sessionStorage.getItem("manage:place") ?? "{}")).toEqual({
      address: "/a/",
      screen: { name: "row", row: "entry:a/b" },
    });
  });

  test("a year is typed, and a kind that takes any day starts with today's", async () => {
    form = { body: { ...FORM, asks: [], date: "year", starts: { date: "2026" } } };
    await open();
    expect((screen.getByLabelText(LIFE.newDate) as HTMLInputElement).type).toBe("text");
    cleanup();
    form = { body: { ...FORM, asks: [], date: "day", starts: { date: 2026 } } };
    await open();
    expect((screen.getByLabelText(LIFE.newDate) as HTMLInputElement).value).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    );
    // Today is this machine's day: an evening in Chicago, though UTC is on the next day.
    cleanup();
    vi.stubEnv("TZ", "America/Chicago");
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T01:30:00Z") });
    try {
      await open();
      expect((screen.getByLabelText(LIFE.newDate) as HTMLInputElement).value).toBe("2026-12-23");
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    }
  });

  test("each problem shows at its field; others, and a failed call, at the form's foot", async () => {
    made = {
      body: {
        ok: false,
        problems: {
          title: "a page needs a title",
          course: "choose one",
          tags: "pick one",
          slug: "taken",
          url: "not an address",
          "": "the page as a whole",
        },
      },
    };
    const title = await open();
    fireEvent.click(screen.getByRole("button", { name: LIFE.newGo }));
    expect(await screen.findByText("a page needs a title")).toBeTruthy();
    expect(title.getAttribute("aria-invalid")).toBe("true");
    // The focus goes to the first problem, so a refusal is never silent.
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(screen.getByLabelText(keyWords("course")).getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("group", { name: keyWords("tags") }).getAttribute("aria-invalid")).toBe(
      "true",
    );
    expect(screen.getByLabelText(LIFE.newSlug).getAttribute("aria-describedby")).toMatch(
      /-problem$/,
    );
    expect(screen.getByRole("alert").textContent).toBe(
      `${keyWords("url")}: not an address · the page as a whole`,
    );
    made = { status: 500, body: { error: "disk full" } };
    fireEvent.click(screen.getByRole("button", { name: LIFE.newGo }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(`${LIFE.failed}: disk full`),
    );
    // With no field to blame, the words at the foot take the focus.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("alert")));
    expect(went).toEqual([]);
    // With the tool stopped it says so, and the button can be pressed again.
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    fireEvent.click(screen.getByRole("button", { name: LIFE.newGo }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(`${LIFE.failed}: offline`),
    );
    expect(screen.getByRole("button", { name: LIFE.newGo })).toHaveProperty("disabled", false);
  });

  test("with the tool stopped, the form that can't be read says why", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    const Screen = newScreenFor("recipe");
    render(createElement(Screen, {} as Parameters<typeof Screen>[0]));
    expect(await screen.findByText(`${LIFE.failed}: offline`)).toBeTruthy();
  });
});

describe("an album from its folder", { tags: ["sanity"] }, () => {
  const FOUND = {
    found: {
      title: "Patagonia",
      files: 12,
      videos: 2,
      first: "2025-01-04 10:00:00",
      last: "2025-01-06 18:00:00",
      towns: [{ town: "Ushuaia", country: "Argentina" }],
      cameras: ["Canon EOS R8"],
      lenses: [],
      tags: [],
    },
    title: "Patagonia",
    facts: { date: "2025-01-04", until: "2025-01-06", camera: "Canon EOS R8" },
  };
  let local: unknown;
  let picked: string[] | undefined;
  let reads: { status?: number; body: unknown };
  let saves: number;

  beforeEach(() => {
    local = { albums: {} };
    saves = 200;
    picked = ["/trips/patagonia"];
    reads = { body: FOUND };
    form = { body: { ...FORM, kind: "album", asks: [], folder: true, date: "day", starts: {} } };
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const body: unknown = init?.body ? JSON.parse(String(init.body)) : undefined;
      if (url.endsWith("/pick-folders"))
        return picked ? Response.json({ paths: picked }) : Response.json({}, { status: 500 });
      if (url.endsWith("/site/new/folder")) {
        sent.push(body);
        return Response.json(reads.body, { status: reads.status ?? 200 });
      }
      if (url.endsWith("/local") && init?.method === "PUT") {
        if (saves !== 200) return Response.json({ error: "refused" }, { status: saves });
        local = (body as { local: unknown }).local;
        return Response.json({});
      }
      if (url.endsWith("/local")) return Response.json({ local, stamp: "s" });
      if (init?.method === "POST") {
        sent.push(body);
        return Response.json(made.body, { status: made.status ?? 200 });
      }
      return Response.json(form.body);
    });
  });

  test("reads the folder, says what it found, and adds the folder once the album is made", async () => {
    made = {
      body: {
        ok: true,
        address: "/studio/albums/patagonia/",
        folder: "studio/albums/patagonia",
        shows: "/studio/albums/patagonia/",
      },
    };
    await open();
    fireEvent.click(screen.getByRole("button", { name: LIFE.pickFolder }));
    expect(await screen.findByText(LIFE.foundIn(FOUND.found))).toBeTruthy();
    expect(LIFE.foundIn(FOUND.found)).toMatch(
      /^10 pictures and 2 videos · .+ to .+ · Canon EOS R8 · Ushuaia$/,
    );
    expect((screen.getByLabelText(LIFE.newTitle) as HTMLInputElement).value).toBe("Patagonia");
    expect((screen.getByLabelText(LIFE.newDate) as HTMLInputElement).value).toBe("2025-01-04");
    fireEvent.click(screen.getByRole("button", { name: LIFE.newGo }));
    await waitFor(() => expect(went).toEqual(["/studio/albums/patagonia/"]));
    expect(sent).toEqual([
      { path: "/trips/patagonia" },
      { kind: "album", title: "Patagonia", facts: { ...FOUND.facts } },
    ]);
    expect(local).toEqual({
      albums: { "studio/albums/patagonia": [{ path: "/trips/patagonia", skip: [] }] },
    });
    // It opens the album's Pictures, to choose what goes up.
    expect(JSON.parse(sessionStorage.getItem("manage:place") ?? "{}")).toMatchObject({
      screen: { name: "row", row: "pictures" },
    });
  });

  test("a folder it has already is not added twice; one that can't be added is left to Pictures", async () => {
    made = {
      body: {
        ok: true,
        address: "/studio/albums/patagonia/",
        folder: "studio/albums/patagonia",
        shows: "/studio/albums/patagonia/",
      },
    };
    const had = { albums: { "studio/albums/patagonia": [{ path: "/trips/patagonia", skip: [] }] } };
    local = had;
    await open();
    fireEvent.click(screen.getByRole("button", { name: LIFE.pickFolder }));
    await screen.findByText(LIFE.foundIn(FOUND.found));
    fireEvent.click(screen.getByRole("button", { name: LIFE.newGo }));
    await waitFor(() => expect(went).toEqual(["/studio/albums/patagonia/"]));
    expect(local).toEqual(had);
    cleanup();
    went.length = 0;
    local = { albums: {} };
    saves = 500;
    await open();
    fireEvent.click(screen.getByRole("button", { name: LIFE.pickFolder }));
    await screen.findByText(LIFE.foundIn(FOUND.found));
    fireEvent.click(screen.getByRole("button", { name: LIFE.newGo }));
    await waitFor(() => expect(went).toEqual(["/studio/albums/patagonia/"]));
    expect(local).toEqual({ albums: {} });
  });

  test("a refused album whose folder is the problem puts the focus on the folder button", async () => {
    made = { body: { ok: false, problems: { folder: "this folder is an album already" } } };
    const title = await open();
    fireEvent.change(title, { target: { value: "Patagonia" } });
    fireEvent.click(screen.getByRole("button", { name: LIFE.newGo }));
    const said = await screen.findByText("this folder is an album already");
    const pick = screen.getByRole("button", { name: LIFE.pickFolder });
    expect(pick.getAttribute("aria-describedby")).toBe(said.id);
    await waitFor(() => expect(document.activeElement).toBe(pick));
    made = { body: {} };
  });

  test("a folder that can't be read says why; none chosen changes nothing", async () => {
    await open();
    picked = [];
    fireEvent.click(screen.getByRole("button", { name: LIFE.pickFolder }));
    await new Promise((r) => setTimeout(r, 0));
    // A picker that fails chooses nothing too.
    picked = undefined;
    fireEvent.click(screen.getByRole("button", { name: LIFE.pickFolder }));
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toEqual([]);
    picked = ["/gone"];
    reads = { status: 400, body: { error: "no folder at /gone" } };
    fireEvent.click(screen.getByRole("button", { name: LIFE.pickFolder }));
    expect(await screen.findByText("no folder at /gone")).toBeTruthy();
    // The tool stopped while reading it: said the same way, the button free again.
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      url.endsWith("/site/new/folder") ? Promise.reject(new Error("offline")) : real(url, init),
    );
    fireEvent.click(screen.getByRole("button", { name: LIFE.pickFolder }));
    expect(await screen.findByText("offline")).toBeTruthy();
    expect(screen.getByRole("button", { name: LIFE.pickFolder })).toHaveProperty("disabled", false);
    vi.stubGlobal("fetch", real);
    // Picked again, it says what the new one holds.
    reads = {
      body: {
        ...FOUND,
        found: { ...FOUND.found, files: 1, videos: 0, first: undefined, cameras: [], towns: [] },
      },
    };
    fireEvent.click(screen.getByRole("button", { name: LIFE.pickFolder }));
    expect(await screen.findByText("1 picture")).toBeTruthy();
    expect(screen.getByRole("button", { name: LIFE.pickAgain })).toBeTruthy();
    expect(
      LIFE.foundIn({
        ...FOUND.found,
        files: 0,
        videos: 0,
        first: undefined,
        cameras: [],
        towns: [],
      }),
    ).toBe("No pictures found");
  });
});

describe("keyWords", { tags: ["sanity"] }, () => {
  test("a fact's name, or its key with a capital", () => {
    expect(keyWords("org")).toBe("Organization");
    expect(keyWords("lenses")).toBe("Lenses");
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// + New: a kind's form, its facts as menus, boxes or words, each problem at its field, and the site
// taken to the new draft once it is made.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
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

  test("sends the title, the facts chosen and typed, and a slug when one is typed", async () => {
    made = { body: { ok: true, address: "/x/", folder: "x", shows: "/lab/recipes/biscuits/" } };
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
  });
});

describe("keyWords", { tags: ["sanity"] }, () => {
  test("a fact's name, or its key with a capital", () => {
    expect(keyWords("org")).toBe("Organization");
    expect(keyWords("lenses")).toBe("Lenses");
  });
});

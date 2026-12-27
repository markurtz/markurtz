// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

import { afterEach, describe, expect, test, vi } from "vitest";
import { redrawsOf } from "../../../../src/site/panel/redraw.ts";

/** A page as the dev server serves it: each part marked with where its source draws it. */
const served = (title: string, lede: string, tags = ["oak"], extra = ""): string =>
  `<title>${title}</title><header data-astro-source-file="Top" data-astro-source-loc="1:1">` +
  `<h1 data-astro-source-file="Top" data-astro-source-loc="2:1" class="title">${title}</h1>` +
  `<p data-astro-source-file="Top" data-astro-source-loc="3:1" ${extra}>${lede}</p></header>` +
  `<ul>${tags.map((t) => `<li data-astro-source-file="Tags" data-astro-source-loc="1:1">${t}</li>`).join("")}</ul>`;

/** A page of one part, as the dev server serves it. */
const one = (words: string): string => `<main><p data-astro-source-loc="1:1">${words}</p></main>`;

/** Redraws the page shown, from it served one way to it served another; whether it could. */
const redrawn = async (was: string, now: string): Promise<boolean> => {
  const pages = [was, now];
  const redraws = redrawsOf(document, async () => new Response(pages.shift()));
  await redraws.keep("/a/");
  return redraws.redraw("/a/");
};

/** The page as shown: as served, less the marks, with what the site's scripts added. */
const shown = (): void => {
  document.title = "Desk";
  document.body.innerHTML =
    '<header><canvas class="art"></canvas><h1 class="title ready">Desk</h1><p>Oak top.</p></header>' +
    "<ul><li>oak</li></ul><astro-dev-toolbar></astro-dev-toolbar>";
};

afterEach(() => {
  document.body.innerHTML = "";
});

describe("the page redrawn in place", { tags: ["smoke"] }, () => {
  test("puts only the innermost part that changed in place", async () => {
    shown();
    const [header, lede] = [document.querySelector("header"), document.querySelector("p")];
    const kept = [...(header?.children ?? [])];
    expect(await redrawn(served("Desk", "Oak top."), served("Desk", "Walnut top."))).toBe(true);
    // The parts round it are the same elements, not drawn anew.
    expect(document.querySelector("header")).toBe(header);
    expect([...(header?.children ?? [])]).toEqual(kept);
    expect(lede?.textContent).toBe("Walnut top.");
  });

  test("puts the words and attributes that changed in place, leaving what scripts drew", async () => {
    shown();
    const art = document.querySelector("canvas");
    const was = served("Desk", "Oak top.", ["oak"], 'class="lede" data-x="1"');
    const now = served("Walnut desk", "Walnut top.", ["walnut"], 'class="lede wide"');
    expect(await redrawn(was, now)).toBe(true);
    expect(document.title).toBe("Walnut desk");
    expect(document.querySelector("h1")?.textContent).toBe("Walnut desk");
    // Only attributes the site changed: the class a script added stays.
    expect(document.querySelector("h1")?.className).toBe("title ready");
    const lede = document.querySelector("p");
    expect(lede?.textContent).toBe("Walnut top.");
    expect(lede?.className).toBe("lede wide");
    expect(lede?.hasAttribute("data-x")).toBe(false);
    expect(document.querySelector("li")?.textContent).toBe("walnut");
    expect(document.querySelector("canvas")).toBe(art);
    expect(document.querySelector("astro-dev-toolbar")).not.toBeNull();
    // A change of attributes alone leaves the words.
    const then = served("Walnut desk", "Walnut top.", ["walnut"], 'class="lede"');
    expect(await redrawn(now, then)).toBe(true);
    expect(lede?.className).toBe("lede");
    expect(lede?.textContent).toBe("Walnut top.");
  });

  test("leaves the page when it changed shape or a changed part isn't shown", async () => {
    shown();
    const was = served("Desk", "Oak top.");
    const unmarked = served("Desk", "Ash top.").replaceAll(' data-astro-source-file="Tags"', "");
    for (const now of [served("Desk", "Ash top.", ["oak", "ash"]), "<p>bare</p>", unmarked])
      // oxlint-disable-next-line no-await-in-loop -- each serving against the same page, in turn
      expect(await redrawn(was, now)).toBe(false);
    expect(document.querySelector("p")?.textContent).toBe("Oak top.");
    document.querySelector("p")?.remove();
    expect(await redrawn(was, served("Desk", "Walnut top."))).toBe(false);
    expect(document.querySelector("h1")?.textContent).toBe("Desk");
    // The title alone stays when it didn't change.
    expect(await redrawn(was, was)).toBe(true);
    expect(document.title).toBe("Desk");
  });

  test("keeps the page as served once, then redraws against each serving", async () => {
    shown();
    const pages = [
      served("Desk", "Oak top."),
      served("Desk", "Walnut top."),
      served("Desk", "Ash top."),
    ];
    const ask = vi.fn<typeof fetch>(async () => new Response(pages.shift()));
    const redraws = redrawsOf(document, ask);
    await redraws.keep("/a/");
    await redraws.keep("/a/");
    expect(ask).toHaveBeenCalledOnce();
    expect(ask).toHaveBeenCalledWith("/a/", { headers: { accept: "text/html" } });
    expect(await redraws.redraw("/a/")).toBe(true);
    expect(document.querySelector("p")?.textContent).toBe("Walnut top.");
    expect(await redraws.redraw("/a/")).toBe(true);
    expect(document.querySelector("p")?.textContent).toBe("Ash top.");
  });

  test("a page asked for twice at once is kept once, and a redraw waits for it", async () => {
    shown();
    const pages = [served("Desk", "Oak top."), served("Desk", "Walnut top.")];
    const ask = vi.fn<typeof fetch>(async () => new Response(pages.shift()));
    const redraws = redrawsOf(document, ask);
    const kept = Promise.all([redraws.keep("/a/"), redraws.keep("/a/")]);
    // Asked for before the page is kept, it still has the page to compare with.
    expect(await redraws.redraw("/a/")).toBe(true);
    await kept;
    expect(ask).toHaveBeenCalledTimes(2);
    expect(document.querySelector("p")?.textContent).toBe("Walnut top.");
  });

  test("an older redraw that answers after a newer one is let be", async () => {
    shown();
    const answers: ((page: Response) => void)[] = [];
    const ask = vi.fn<typeof fetch>(
      () => new Promise<Response>((resolve) => void answers.push(resolve)),
    );
    const redraws = redrawsOf(document, ask);
    const kept = redraws.keep("/a/");
    answers[0]?.(new Response(served("Desk", "Oak top.")));
    await kept;
    const older = redraws.redraw("/a/");
    const newer = redraws.redraw("/a/");
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    answers[2]?.(new Response(served("Desk", "Ash top.")));
    expect(await newer).toBe(true);
    answers[1]?.(new Response(served("Desk", "Walnut top.")));
    expect(await older).toBe(false);
    expect(document.querySelector("p")?.textContent).toBe("Ash top.");
  });

  test("a note the tool put on the page is passed over, not written over", async () => {
    document.body.innerHTML = `<main><p data-manage-note="clients">Open</p><p>Oak.</p></main>`;
    expect(await redrawn(one("Oak."), one("Ash."))).toBe(true);
    expect([...document.querySelectorAll("p")].map((p) => p.textContent)).toEqual(["Open", "Ash."]);
  });

  test("redraws nothing without a page kept, or when the dev server can't draw it", async () => {
    shown();
    const never = redrawsOf(document, async () => new Response(served("Desk", "Walnut top.")));
    expect(await never.redraw("/a/")).toBe(false);
    const refused = redrawsOf(document, async () => new Response("no", { status: 500 }));
    await refused.keep("/a/");
    expect(await refused.redraw("/a/")).toBe(false);
    const down = redrawsOf(document, async () => {
      throw new TypeError("fetch failed");
    });
    expect(await down.redraw("/a/")).toBe(false);
    expect(document.querySelector("p")?.textContent).toBe("Oak top.");
  });

  test("works on the page's own document by default", async () => {
    shown();
    const pages = [served("Desk", "Oak top."), served("Desk", "Pine top.")];
    vi.stubGlobal("fetch", async () => new Response(pages.shift()));
    try {
      const redraws = redrawsOf();
      await redraws.keep("/a/");
      expect(await redraws.redraw("/a/")).toBe(true);
      expect(document.querySelector("p")?.textContent).toBe("Pine top.");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

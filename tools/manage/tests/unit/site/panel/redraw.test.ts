// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

import { afterEach, describe, expect, test, vi } from "vitest";
import { changesOf, matchShown, patch, redrawsOf } from "../../../../src/site/panel/redraw.ts";

/** A page as the dev server serves it: each part marked with where its source draws it. */
const served = (title: string, lede: string, tags = ["oak"], extra = ""): string =>
  `<title>${title}</title><header data-astro-source-file="Top" data-astro-source-loc="1:1">` +
  `<h1 data-astro-source-file="Top" data-astro-source-loc="2:1" class="title">${title}</h1>` +
  `<p data-astro-source-file="Top" data-astro-source-loc="3:1" ${extra}>${lede}</p></header>` +
  `<ul>${tags.map((t) => `<li data-astro-source-file="Tags" data-astro-source-loc="1:1">${t}</li>`).join("")}</ul>`;

const parse = (html: string): Document => new DOMParser().parseFromString(html, "text/html");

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
  test("finds only the innermost parts that changed, and none when the page changed shape", () => {
    const was = parse(served("Desk", "Oak top."));
    expect(changesOf(was, parse(served("Desk", "Oak top.")))).toEqual([]);
    const changed = changesOf(was, parse(served("Desk", "Walnut top.")));
    expect(changed?.map((c) => [c.key, c.index, c.now.textContent])).toEqual([
      ["Top#3:1", 0, "Walnut top."],
    ]);
    expect(changesOf(was, parse(served("Desk", "Oak top.", ["oak", "ash"])))).toBeUndefined();
    expect(changesOf(was, parse("<p>bare</p>"))).toBeUndefined();
    const unmarked = parse(
      served("Desk", "Oak top.").replaceAll(' data-astro-source-file="Tags"', ""),
    );
    expect(changesOf(was, unmarked)).toBeUndefined();
  });

  test("matches the page as served to the page as shown, past what scripts added", () => {
    shown();
    const was = parse(served("Desk", "Oak top."));
    const found = matchShown(was.body, document.body);
    const h1 = was.querySelector("h1") as Element;
    expect(found.get(h1)).toBe(document.querySelector("h1"));
    expect(found.get(was.querySelector("li") as Element)).toBe(document.querySelector("li"));
    // A served element the page doesn't show is left unmatched.
    const more = parse(`${served("Desk", "Oak top.")}<aside><b>x</b></aside>`);
    expect(
      matchShown(more.body, document.body).get(more.querySelector("aside") as Element),
    ).toBeUndefined();
  });

  test("puts the words and attributes that changed in place, leaving what scripts drew", () => {
    shown();
    const art = document.querySelector("canvas");
    const was = parse(served("Desk", "Oak top.", ["oak"], 'class="lede" data-x="1"'));
    const now = parse(served("Walnut desk", "Walnut top.", ["walnut"], 'class="lede wide"'));
    expect(patch(document, was, now)).toBe(true);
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
    const then = parse(served("Walnut desk", "Walnut top.", ["walnut"], 'class="lede"'));
    expect(patch(document, now, then)).toBe(true);
    expect(lede?.className).toBe("lede");
    expect(lede?.textContent).toBe("Walnut top.");
  });

  test("leaves the page when it changed shape or a changed part isn't shown", () => {
    shown();
    const was = parse(served("Desk", "Oak top."));
    expect(patch(document, was, parse(served("Desk", "Oak top.", ["oak", "ash"])))).toBe(false);
    document.querySelector("p")?.remove();
    expect(patch(document, was, parse(served("Desk", "Walnut top.")))).toBe(false);
    expect(document.querySelector("h1")?.textContent).toBe("Desk");
    // The title alone stays when it didn't change.
    expect(patch(document, was, parse(served("Desk", "Oak top.")))).toBe(true);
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

  test("a note the tool put on the page is passed over, not written over", () => {
    document.body.innerHTML = `<main><p data-manage-note="clients">Open</p><p>Oak.</p></main>`;
    const before = parse(`<main><p data-astro-source-loc="1:1">Oak.</p></main>`);
    const after = parse(`<main><p data-astro-source-loc="1:1">Ash.</p></main>`);
    expect(patch(document, before, after)).toBe(true);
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

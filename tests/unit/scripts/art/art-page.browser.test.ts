// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The page art (art-scripts map rows 3 to 9): every subject measures and mounts as a labelled
// picture with the field, the marker lines and the tip; a stage runs its loop (draw, work, set, hold,
// erase, blank); reduced motion shows the finished picture; hovering a card replays it; a page top
// plays once; a scroll card follows the scroll; a stage that throws is logged and the others still
// draw; the runtime loads once. In a real browser, because the runtime measures SVG.
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { SUBJECTS, art, artHost, loadSubjects, loadRuntime } from "../../../helpers/art-host";

/** Reduced motion, as both runtimes read it: a stub they are given before they load. */
let reduce = false;
const realMatchMedia = window.matchMedia.bind(window);
const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

const pageArt = () => art().PageArt as NonNullable<ReturnType<typeof art>["PageArt"]>;
const frame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()));
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
/** A host with its subject mounted. */
const mount = (
  k: string,
  attrs: Record<string, string> = {},
  size: [number, number] = [960, 480],
) => {
  const host = artHost({ "data-page-art-label": `Drawing of ${k}`, ...attrs }, ...size);
  return { host, st: pageArt().mount(host, k) };
};

beforeAll(async () => {
  window.matchMedia = (q: string) =>
    q.includes("reduced-motion")
      ? ({
          get matches() {
            return reduce;
          },
          addEventListener: () => undefined,
        } as unknown as MediaQueryList)
      : realMatchMedia(q);
  await loadSubjects();
  await loadRuntime("art-motion");
  await loadRuntime("art-page");
});

afterEach(() => {
  reduce = false;
  errors.mockClear();
});

describe("mount", { tags: ["sanity"] }, () => {
  test.each(SUBJECTS)(
    "%s mounts as a labelled picture with its field, marker lines and tip",
    (k) => {
      const { host, st } = mount(k);
      const svg = host.querySelector("svg") as SVGSVGElement;
      expect(st.k).toBe(k);
      expect(svg.getAttribute("role")).toBe("img");
      expect(svg.getAttribute("aria-label")).toBe(`Drawing of ${k}`);
      expect(svg.querySelector(".fld")).not.toBeNull();
      expect(svg.querySelector("path.tip")).not.toBeNull();
      const [x, y, w, h] = (svg.dataset["vb"] ?? "").split(" ").map(Number);
      expect([x, y].every(Number.isFinite)).toBe(true);
      expect((w as number) / (h as number)).toBeCloseTo(2, 1);
      expect(st.T["loop"]).toBe(pageArt().LOOP);
    },
  );

  test("a card's aspect gives a 5:3 frame, and a quote in a label is escaped", () => {
    const { host } = mount("blog", {
      "data-page-art-aspect": "1.6667",
      "data-page-art-label": 'The "blog"',
    });
    const svg = host.querySelector("svg") as SVGSVGElement;
    const [, , w, h] = (svg.dataset["vb"] ?? "").split(" ").map(Number);
    expect((w as number) / (h as number)).toBeCloseTo(1.6667, 2);
    expect(svg.getAttribute("aria-label")).toBe('The "blog"');
  });

  test("a host with no label gets an empty one", () => {
    const host = artHost();
    pageArt().mount(host, "code");
    expect(host.querySelector("svg")?.getAttribute("aria-label")).toBe("");
  });

  test("every subject belongs to a group with its motif", () => {
    expect(SUBJECTS.filter((k) => !pageArt().MOTIF[k])).toEqual([]);
  });
});

describe("init", { tags: ["sanity"] }, () => {
  test("mounts pictures as they near the screen, once each; an unknown subject is logged", async () => {
    const near = artHost({ "data-page-art": "studio" });
    const odd = artHost({ "data-page-art": "nowhere" });
    pageArt().init();
    pageArt().init(document.body);
    await vi.waitFor(() => expect(near.querySelector("svg")).not.toBeNull());
    expect(near.dataset["pageArtReady"]).toBe("1");
    expect(odd.querySelector("svg")).toBeNull();
    expect(errors).toHaveBeenCalledWith("[page-art]", "unknown subject nowhere");
  });

  test("a picture that fails to mount is logged", async () => {
    const host = artHost({ "data-page-art": "studio" });
    const rig = art().ArtMotion.rig;
    art().ArtMotion.rig = () => {
      throw new Error("no rig");
    };
    pageArt().init(document.body);
    await vi.waitFor(() => expect(errors).toHaveBeenCalled());
    art().ArtMotion.rig = rig;
    expect(host.querySelector(".fld")).toBeNull();
  });

  test("the runtime loads once, even if its script runs twice", async () => {
    const before = art().PageArt;
    await import(/* @vite-ignore */ `../../../../src/scripts/art/art-page.js?again=${Date.now()}`);
    expect(art().PageArt).toBe(before);
  });
});

describe("the clock", { tags: ["regression"] }, () => {
  test("a looping picture keeps drawing while on screen, and a hidden one waits", async () => {
    const { host } = mount("software");
    await wait(400);
    const a = host.querySelector("svg")?.innerHTML;
    await wait(400);
    expect(host.querySelector("svg")?.innerHTML).not.toBe(a);
    host.style.cssText = "position:absolute;top:9000px;width:960px;height:480px";
    await wait(200);
    host.remove();
    await frame();
  });

  test("a page top plays once and settles on the finished picture", async () => {
    const { host, st } = mount("studio", { "data-page-art-once": "" });
    const end = (st.T["set"] as number[])[1] as number;
    await wait(end + 300);
    const settled = host.querySelector("svg")?.innerHTML;
    await wait(300);
    expect(host.querySelector("svg")?.innerHTML).toBe(settled);
    host.remove();
  }, 15_000);

  test("hovering a card replays its picture; moving within the card does not", async () => {
    const card = document.createElement("article");
    document.body.append(card);
    const host = artHost({ "data-page-art-mode": "hover", "data-page-art-aspect": "1.6667" });
    card.append(host);
    const { st } = { st: pageArt().mount(host, "builds") };
    await wait(200);
    const rest = host.querySelector("svg")?.innerHTML;
    card.dispatchEvent(
      new PointerEvent("pointerover", { bubbles: true, relatedTarget: document.body }),
    );
    host.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await wait(300);
    expect(host.querySelector("svg")?.innerHTML).not.toBe(rest);
    host.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, relatedTarget: card }));
    document.body.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    await wait(((st.T["set"] as number[])[1] as number) + 200);
    card.remove();
  }, 15_000);

  test("a scroll card follows the page's scroll", async () => {
    document.body.style.height = "5000px";
    const { host } = mount("research", { "data-page-art-mode": "scroll" });
    await wait(200);
    const a = host.querySelector("svg")?.innerHTML;
    window.scrollTo(0, 300);
    window.dispatchEvent(new Event("scroll"));
    await wait(500);
    expect(host.querySelector("svg")?.innerHTML).not.toBe(a);
    window.dispatchEvent(new Event("scroll"));
    window.scrollTo(0, 0);
    document.body.style.height = "";
  });

  test("with reduced motion every picture shows its finished still", async () => {
    reduce = true;
    const loop = mount("designs");
    const once = mount("home", { "data-page-art-once": "" });
    const hover = mount("blog", { "data-page-art-mode": "hover" });
    await wait(300);
    const a = loop.host.querySelector("svg")?.innerHTML;
    await wait(300);
    expect(loop.host.querySelector("svg")?.innerHTML).toBe(a);
    expect(once.host.querySelector("path.tip")?.getAttribute("style")).toContain("hidden");
    expect(hover.host.querySelector("svg")).not.toBeNull();
  });

  test.each([
    ["a looping", {}],
    ["a hover", { "data-page-art-mode": "hover" }],
    ["a page-top", { "data-page-art-once": "" }],
  ])("%s stage that throws is logged and stops; the others still draw", async (_, attrs) => {
    const broken = mount("speaking", attrs);
    const fine = mount("about");
    await wait(100);
    const st = broken.st as unknown as { cfg: unknown };
    const cfg = st.cfg;
    st.cfg = null;
    window.dispatchEvent(new Event("scroll"));
    await wait(300);
    st.cfg = cfg;
    expect(errors).toHaveBeenCalledWith("[page-art]", expect.any(Error));
    expect(fine.host.querySelector("svg")).not.toBeNull();
  });

  test("while a test holds the clock, the page's own clock leaves the pictures alone", async () => {
    const { host } = mount("code");
    pageArt()["_test"](500);
    const held = host.querySelector("svg")?.innerHTML;
    window.dispatchEvent(new Event("scroll"));
    await wait(200);
    expect(host.querySelector("svg")?.innerHTML).toBe(held);
    pageArt()["_test"](null);
  });
});

describe("the loop, frame by frame", { tags: ["regression"] }, () => {
  test("a hidden picture, which has no place on screen, still steps through its loop", () => {
    const { host } = mount("studio");
    host.style.display = "none";
    for (let t = 0; t <= pageArt().LOOP; t += 200) pageArt()["_test"](t);
    pageArt()["_test"](null);
    expect(host.querySelector("path.tip")).not.toBeNull();
  });

  test.each(SUBJECTS)("%s draws, works, sets, holds, erases and blanks over one loop", (k) => {
    const { host } = mount(k);
    const tip = host.querySelector("path.tip") as SVGPathElement;
    const seen = new Set<string>();
    for (let t = 0; t <= pageArt().LOOP; t += 40) {
      pageArt()["_test"](t);
      seen.add(tip.style.visibility);
    }
    expect(seen).toEqual(new Set(["visible", "hidden"]));
    pageArt()["_test"](-1);
    expect(tip.style.visibility).toBe("hidden");
    pageArt()["_test"](null);
  });
});

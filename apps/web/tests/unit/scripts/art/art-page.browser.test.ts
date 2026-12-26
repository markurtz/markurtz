// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The page art: every subject measures and mounts as a picture
// hidden from screen readers, with the field, the marker lines and the tip; each host is set up
// once, and one that has left the page is skipped; a stage runs its loop (draw, work, set, hold,
// erase, blank); reduced motion shows the finished picture; hovering a card replays it; a page top
// plays once; a stage that throws is logged and the others still draw; the runtime loads once and
// listens to no scrolling. In a real browser, because the runtime measures SVG.
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { SUBJECTS, art, artHost, loadSubjects, loadRuntime } from "../../../helpers/art-host";

/** Reduced motion, as both runtimes read it: a stub they are given before they load. */
let reduce = false;
const realMatchMedia = window.matchMedia.bind(window);
const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

/** A subject no group lists. */
const UNGROUPED = "ungrouped";

const pageArt = () => art().PageArt as NonNullable<ReturnType<typeof art>["PageArt"]>;
const frame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()));
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
/** A host with its subject mounted. */
const mount = (
  k: string,
  attrs: Record<string, string> = {},
  size: [number, number] = [960, 480],
) => {
  const host = artHost(attrs, ...size);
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
  // A drawing added without a place in a group: the runtime reads the subjects as it loads.
  const scripts = (window as unknown as { ART_MOT: Record<string, unknown> }).ART_MOT;
  art().SUBJ[UNGROUPED] = art().SUBJ["home"] as string;
  scripts[UNGROUPED] = scripts["home"];
  await loadRuntime("art-motion");
  await loadRuntime("art-page");
});

afterEach(() => {
  reduce = false;
  errors.mockClear();
});

describe("a drawing no group lists", { tags: ["sanity"] }, () => {
  test("draws on the shared field with no motif, instead of throwing", () => {
    expect(pageArt().MOTIF[UNGROUPED]).toBeUndefined();
    const { st } = mount(UNGROUPED);
    expect(st.k).toBe(UNGROUPED);
    expect(st.svg.querySelectorAll("g path").length).toBeGreaterThan(0);
  });
});

describe("mount", { tags: ["sanity"] }, () => {
  test.each(SUBJECTS)(
    "%s mounts as a picture hidden from screen readers, with its field, marker lines and tip",
    (k) => {
      const { host, st } = mount(k);
      const svg = host.querySelector("svg") as SVGSVGElement;
      expect(st.k).toBe(k);
      expect(svg.getAttribute("aria-hidden")).toBe("true");
      expect(svg.hasAttribute("role")).toBe(false);
      expect(svg.hasAttribute("aria-label")).toBe(false);
      expect(svg.querySelector(".fld")).not.toBeNull();
      expect(svg.querySelector("path.tip")).not.toBeNull();
      const [x, y, w, h] = (svg.dataset["vb"] ?? "").split(" ").map(Number);
      expect([x, y].every(Number.isFinite)).toBe(true);
      expect((w as number) / (h as number)).toBeCloseTo(2, 1);
      expect(st.T["loop"]).toBe(pageArt().LOOP);
      // Taken off the page again, so the hosts later tests add sit on screen.
      host.remove();
    },
  );

  test("a card's aspect gives a 5:3 frame", () => {
    const { host } = mount("blog", { "data-page-art-aspect": "1.6667" });
    const svg = host.querySelector("svg") as SVGSVGElement;
    const [, , w, h] = (svg.dataset["vb"] ?? "").split(" ").map(Number);
    expect((w as number) / (h as number)).toBeCloseTo(1.6667, 2);
  });

  test("a label left on a host, with quotes and angle brackets, never reaches the picture", () => {
    const { host } = mount("software", { "data-page-art-label": 'A "b" <i>c</i>' });
    expect(host.querySelector("i")).toBeNull();
    expect(host.querySelector("svg")?.hasAttribute("aria-label")).toBe(false);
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
    await wait(100);
    expect(near.querySelectorAll("svg")).toHaveLength(1);
    expect(near.dataset["pageArtReady"]).toBe("1");
    expect(odd.querySelector("svg")).toBeNull();
    expect(errors).toHaveBeenCalledWith("[page-art]", "unknown subject nowhere");
  });

  test("a host inside another is set up once: the outer one's drawing replaces it", async () => {
    const outer = artHost({ "data-page-art": "studio" });
    outer.innerHTML = '<div data-page-art="blog" style="width:100px;height:50px"></div>';
    const inner = outer.firstElementChild as HTMLElement;
    const mounted: string[] = [];
    const rig = art().ArtMotion.rig;
    art().ArtMotion.rig = (svg) => {
      mounted.push((svg.parentElement as HTMLElement).dataset["pageArt"] ?? "");
      return rig(svg);
    };
    pageArt().init(document.body);
    await vi.waitFor(() => expect(outer.querySelector(".fld")).not.toBeNull());
    await wait(100);
    art().ArtMotion.rig = rig;
    expect(inner.isConnected).toBe(false);
    expect(mounted).toEqual(["studio"]);
  });

  test("setting up never writes a style attribute as text, which a strict CSP could block", async () => {
    const cssText = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, "cssText");
    const writes: string[] = [];
    Object.defineProperty(CSSStyleDeclaration.prototype, "cssText", {
      ...cssText,
      set(value: string) {
        writes.push(value);
        cssText?.set?.call(this, value);
      },
    });
    try {
      await import(
        /* @vite-ignore */ `../../../../src/scripts/art/art-page.js?fresh=${Date.now()}`
      );
      const before = art().PageArt;
      Reflect.deleteProperty(window, "PageArt");
      await import(
        /* @vite-ignore */ `../../../../src/scripts/art/art-page.js?strict=${Date.now()}`
      );
      expect(art().PageArt).not.toBe(before);
      mount("software");
    } finally {
      Object.defineProperty(
        CSSStyleDeclaration.prototype,
        "cssText",
        cssText as PropertyDescriptor,
      );
    }
    expect(writes).toEqual([]);
  });

  test("a subject is measured when its first picture is set up, and only once", async () => {
    const proto = SVGGraphicsElement.prototype;
    const getBBox = Object.getOwnPropertyDescriptor(proto, "getBBox") as PropertyDescriptor;
    const original = proto.getBBox;
    let measured = 0;
    Object.defineProperty(proto, "getBBox", {
      ...getBBox,
      value(this: SVGGraphicsElement) {
        // The measuring picture is the one parked off screen.
        if (this instanceof SVGSVGElement && this.style.left === "-9999px") measured += 1;
        return original.call(this);
      },
    });
    try {
      Reflect.deleteProperty(window, "PageArt");
      await import(
        /* @vite-ignore */ `../../../../src/scripts/art/art-page.js?measure=${Date.now()}`
      );
      expect(measured).toBe(0);
      mount("software").host.remove();
      expect(measured).toBe(1);
      mount("software").host.remove();
      expect(measured).toBe(1);
      mount("lab").host.remove();
      expect(measured).toBe(2);
    } finally {
      Object.defineProperty(SVGGraphicsElement.prototype, "getBBox", getBBox as PropertyDescriptor);
    }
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
    Object.assign(host.style, { position: "absolute", top: "9000px" });
    await wait(200);
    const away = host.querySelector("svg")?.innerHTML;
    await wait(400);
    expect(host.querySelector("svg")?.innerHTML).toBe(away);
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

  test.each(SUBJECTS)(
    "%s rests whole: it settles before its undraw starts, as a page top and as a card",
    (k) => {
      for (const [attrs, size] of [
        [{}, [960, 480]],
        [{ "data-page-art-aspect": "1.6667" }, [640, 384]],
      ] as const) {
        const { host, st } = mount(k, attrs, [...size]);
        const at = (name: string): number[] => st.T[name] as number[];
        expect(at("set")[1]).toBeLessThanOrEqual(at("eIn")[0] as number);
        expect(at("fn")[1]).toBeGreaterThan(at("fn")[0] as number);
        host.remove();
      }
    },
  );

  test("the Home monogram works in the theme's marker color, then rests unmoved and in ink", () => {
    const { host, st } = mount("home", { "data-page-art-once": "" });
    const fn = st.T["fn"] as number[];
    const inline = (): string =>
      [...host.querySelectorAll<SVGElement>("svg [style], svg [transform]")]
        .map((el) => `${el.getAttribute("style") ?? ""} ${el.getAttribute("transform") ?? ""}`)
        .join(" ");
    try {
      pageArt()["_test"](((fn[0] as number) + (fn[1] as number)) / 2);
      expect(inline()).toContain("var(--mk)");
      expect(inline()).not.toContain("--palette-art-glow");
      pageArt()["_test"]((st.T["set"] as number[])[1] as number);
      expect(inline()).not.toContain("color-mix");
      expect(inline()).not.toContain("matrix(");
    } finally {
      pageArt()["_test"](null);
      host.remove();
    }
  });

  test("a finished picture is not measured again on each frame it holds still", () => {
    const { host, st } = mount("software");
    const read = vi.spyOn(SVGGraphicsElement.prototype, "getScreenCTM");
    const rest = ((st.T["set"] as number[])[1] as number) + 50;
    try {
      pageArt()["_test"](rest);
      read.mockClear();
      pageArt()["_test"](rest + 16);
      pageArt()["_test"](rest + 32);
      expect(read).not.toHaveBeenCalled();
      // While it works, its joints move with it and are read.
      const fn = st.T["fn"] as number[];
      pageArt()["_test"](((fn[0] as number) + (fn[1] as number)) / 2);
      expect(read).toHaveBeenCalled();
    } finally {
      read.mockRestore();
      pageArt()["_test"](null);
      host.remove();
    }
  });

  test("a picture whose host has left the page is let go, and its host can be set up again", () => {
    const gone = mount("blog", { "data-page-art-mode": "hover" });
    const kept = mount("studio");
    const live = (): number => {
      try {
        return pageArt()["_test"](0).length;
      } finally {
        pageArt()["_test"](null);
      }
    };
    const before = live();
    gone.host.remove();
    // The runtime looks at the page again, as when a tab brings in another page.
    pageArt().init();
    expect(live()).toBeLessThan(before);
    expect(live()).toBeGreaterThan(0);
    expect(gone.host.dataset["pageArtReady"]).toBeUndefined();
    expect(kept.host.dataset["pageArtReady"]).toBe("1");
    kept.host.remove();
  });

  test("a picture beside a page's title, in a figure, replays when the figure is pointed at", async () => {
    const figure = document.createElement("figure");
    document.body.append(figure);
    const host = artHost({ "data-page-art-mode": "hover", "data-page-art-aspect": "1.6667" });
    figure.append(host);
    pageArt().mount(host, "projects");
    await wait(200);
    const rest = host.querySelector("svg")?.innerHTML;
    figure.dispatchEvent(
      new PointerEvent("pointerover", { bubbles: true, relatedTarget: document.body }),
    );
    await wait(300);
    expect(host.querySelector("svg")?.innerHTML).not.toBe(rest);
    figure.remove();
  });

  test("hovering a card replays its picture; moving within the card does not", async () => {
    const card = document.createElement("article");
    document.body.append(card);
    const host = artHost({ "data-page-art-mode": "hover", "data-page-art-aspect": "1.6667" });
    card.append(host);
    const { st } = { st: pageArt().mount(host, "projects") };
    await wait(200);
    const rest = host.querySelector("svg")?.innerHTML;
    card.dispatchEvent(
      new PointerEvent("pointerover", { bubbles: true, relatedTarget: document.body }),
    );
    host.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await wait(300);
    expect(host.querySelector("svg")?.innerHTML).not.toBe(rest);
    await wait(((st.T["set"] as number[])[1] as number) + 200);
    const done = host.querySelector("svg")?.innerHTML;
    host.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, relatedTarget: card }));
    await wait(300);
    expect(host.querySelector("svg")?.innerHTML).toBe(done);
    document.body.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    card.remove();
  }, 15_000);

  test("a picture that has finished stays put when the page scrolls", async () => {
    document.body.style.height = "5000px";
    const { host, st } = mount("research", { "data-page-art-once": "" });
    await wait(((st.T["set"] as number[])[1] as number) + 300);
    const settled = host.querySelector("svg")?.innerHTML;
    window.scrollTo(0, 300);
    window.dispatchEvent(new Event("scroll"));
    await wait(300);
    expect(host.querySelector("svg")?.innerHTML).toBe(settled);
    window.scrollTo(0, 0);
    document.body.style.height = "";
  }, 15_000);

  test("with reduced motion every picture shows its finished still", async () => {
    reduce = true;
    const loop = mount("lab");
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
    const st = broken.st as unknown as { r: unknown; vis: boolean };
    const r = st.r;
    st.r = null;
    if ("data-page-art-mode" in attrs)
      broken.host.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    await wait(300);
    st.r = r;
    expect(errors).toHaveBeenCalledWith("[page-art]", expect.any(Error));
    expect(st.vis).toBe(false);
    const stopped = broken.host.querySelector("svg")?.innerHTML;
    const drawing = fine.host.querySelector("svg")?.innerHTML;
    await wait(300);
    expect(broken.host.querySelector("svg")?.innerHTML).toBe(stopped);
    expect(fine.host.querySelector("svg")?.innerHTML).not.toBe(drawing);
  });

  test("while a test holds the clock, the page's own clock leaves the pictures alone", async () => {
    const { host } = mount("software");
    pageArt()["_test"](500);
    const held = host.querySelector("svg")?.innerHTML;
    await wait(200);
    expect(host.querySelector("svg")?.innerHTML).toBe(held);
    pageArt()["_test"](null);
  });
});

describe("the loop, frame by frame", { tags: ["regression"] }, () => {
  test("a hidden picture, which has no place on screen, still steps through its loop", () => {
    const { host } = mount("studio");
    host.style.display = "none";
    const frames = new Set<string>();
    for (let t = 0; t <= pageArt().LOOP; t += 200) {
      pageArt()["_test"](t);
      frames.add(host.querySelector("svg")?.innerHTML ?? "");
    }
    pageArt()["_test"](null);
    expect(frames.size).toBeGreaterThan(5);
  });

  test.each(SUBJECTS)("%s moves by its own motion while it works", (k) => {
    const { host, st } = mount(k);
    const [f0, f1] = st.T["fn"] as number[];
    const frames = new Set<string>();
    for (let i = 0; i <= 20; i++) {
      pageArt()["_test"]((f0 as number) + (((f1 as number) - (f0 as number)) * i) / 20);
      frames.add(host.querySelector("svg")?.innerHTML ?? "");
    }
    pageArt()["_test"](null);
    expect(frames.size).toBeGreaterThan(3);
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

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Photos as a timeline of moments (components map row 4): a jump line with enough moments, each
// moment a rail with its gallery and story, and the film first in the viewer set once uploaded.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { buildFilm, withMedia } from "../../helpers/builders";

/** An uploaded film (the real ones are all still to come). */
const FILM = { key: buildFilm().key };
import type { Moment } from "../../../src/lib/gallery";

const moment = (n: number, sub?: string): Moment => ({
  id: `day-${n}`,
  label: `Day ${n}`,
  ...(sub ? { sub } : {}),
  at: n / 3,
  items: [{ key: "studio/antarctica/01", n }],
});
const three = [moment(1, "Arrival"), moment(2), moment(3)];
const timeline = async (props: Record<string, unknown> = {}): Promise<HTMLElement> =>
  (await mountSample("PhotoTimeline.astro", props)).querySelector(".ptl") as HTMLElement;

describe("PhotoTimeline", { tags: ["sanity"] }, () => {
  test("three moments get a jump line; each is a rail with its gallery, label and story", async () => {
    const ptl = await timeline({ moments: three, story: ["First day."] });
    expect(ptl.querySelector(".tl-row--solo nav")).not.toBeNull();
    const rails = [...ptl.querySelectorAll("section[data-moment]")] as HTMLElement[];
    expect(rails.map((r) => r.id)).toEqual(["day-1", "day-2", "day-3"]);
    expect(rails[0]?.querySelector("small")?.textContent).toBe("Arrival");
    expect(rails[1]?.querySelector("small")).toBeNull();
    expect(rails[0]?.querySelector(".story")?.textContent?.trim()).toBe("First day.");
    expect(rails[1]?.querySelector(".story")).toBeNull();
    expect(rails[0]?.querySelector("ul.gallery")?.hasAttribute("data-gallery")).toBe(false);
  });

  test("fewer moments have no jump line; a film still to come is left out of the set", async () => {
    const ptl = await timeline({ moments: three.slice(0, 2) });
    expect(ptl.querySelector(".tl-row")).toBeNull();
    expect(ptl.hasAttribute("data-film")).toBe(false);
  });

  test("an uploaded film leads the set, with its page when the photos have links", async () => {
    withMedia({ films: [buildFilm()] });
    const ptl = await timeline({ film: FILM });
    expect(ptl.dataset["film"]).toMatch(/film/);
    expect(ptl.dataset["filmLink"]).toMatch(/\/film\/$/);
    expect((await timeline({ film: FILM, links: undefined })).hasAttribute("data-film-link")).toBe(
      false,
    );
  });

  test("with no film it has no film in its set", async () => {
    expect((await timeline({ film: null })).hasAttribute("data-film")).toBe(false);
  });
});

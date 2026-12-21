// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A photo's or film's About: its button hidden until the script shows it, a panel named by its
// heading with the caption, each fact under its name and a small map of its place.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("AboutPanel", { tags: ["sanity"] }, () => {
  test("a hidden button, and a panel with the caption, the facts and a map", async () => {
    const body = await mountSample("AboutPanel.astro");
    const open = body.querySelector("[data-about-open]") as HTMLButtonElement;
    expect(open.hidden).toBe(true);
    expect(open.dataset["aboutOpen"]).toBe("about");
    const dlg = body.querySelector("dialog#about") as HTMLDialogElement;
    expect(dlg.getAttribute("aria-labelledby")).toBe("about-h");
    expect(dlg.querySelector("#about-h")?.textContent).toBe("About this photo");
    expect(dlg.querySelector(".about-cap")?.textContent).toBe("Kayaks among the ice");
    const facts = [...dlg.querySelectorAll("dt")].map(
      (dt) => `${dt.textContent}: ${dt.nextElementSibling?.textContent}`,
    );
    expect(facts).toEqual([
      "Who: Ali",
      "What: Penguin",
      "Place: Port Lockroy, Antarctica",
      "Taken with: Canon EOS R8 · f/8",
      "Part of: Kayaking",
    ]);
    expect(dlg.querySelector("svg.pmap")?.getAttribute("aria-label")).toBe(
      "Port Lockroy, Antarctica",
    );
    // Wide enough to show the region around the town, not only the town.
    const view = dlg.querySelector("svg.pmap")?.getAttribute("viewBox")?.split(" ").map(Number);
    expect(view?.[2]).toBeGreaterThanOrEqual(16);
  });

  test("a film's says so; a bare one has only what it knows and no map", async () => {
    const body = await mountSample("AboutPanel.astro", {
      film: true,
      about: { tags: [], taken: [], place: { name: "Jordan" } },
    });
    expect(body.querySelector("#about-h")?.textContent).toBe("About this film");
    expect(body.querySelector(".about-cap")).toBeNull();
    expect([...body.querySelectorAll("dt")].map((d) => d.textContent)).toEqual(["Place"]);
    expect(body.querySelector("dd")?.textContent).toBe("Jordan");
    expect(body.querySelector("svg.pmap")).toBeNull();
  });
});

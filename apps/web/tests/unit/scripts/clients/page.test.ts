// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// How a time and a day read, and the toast: it goes with the view it was about, and shows over an
// open photo viewer.
import { describe, expect, test } from "vitest";
import { clock, findPortal } from "../../../../src/scripts/clients/page";
import { fakeWorker, openPortal, q, toast } from "../../../helpers/portal";

describe("clock", { tags: ["sanity"] }, () => {
  test("read as a person would say them", () => {
    expect(clock("2026-06-14T00:05:00")).toBe("12:05 AM");
    expect(clock("2026-06-14T15:30:00")).toBe("3:30 PM");
    expect(clock("2026-06-14")).toBe("12:00 AM");
  });
});

describe("findPortal", { tags: ["sanity"] }, () => {
  test("is nothing on a page that isn't the portal", () => {
    expect(findPortal()).toBeUndefined();
  });

  test("a word with no entry shows its key, and a blank with no value is left out", async () => {
    await openPortal(fakeWorker());
    const p = findPortal();
    expect(p?.t("nope")).toBe("nope");
    expect(p?.t("photos")).toBe(" photos");
  });
});

describe("the toast", { tags: ["sanity"] }, () => {
  test("goes when the view changes", async () => {
    await openPortal(fakeWorker());
    expect(toast()).toBe("Saved on this browser. Forget it from Studio.");
    q("[data-open-links]").click();
    expect(toast()).toBeUndefined();
  });

  test("shows inside the photo viewer while that is open", async () => {
    await openPortal(fakeWorker());
    const viewer = document.createElement("dialog");
    viewer.className = "pv";
    viewer.open = true;
    document.body.append(viewer);
    findPortal()?.toast("Link copied.");
    expect(viewer.querySelector("[data-toast]")?.textContent).toBe("Link copied.");
  });

  test("comes back to the page as the viewer closes, still saying what it said", async () => {
    await openPortal(fakeWorker());
    const p = findPortal();
    const viewer = document.createElement("dialog");
    viewer.className = "pv";
    viewer.open = true;
    document.body.append(viewer);
    p?.toast("Link copied.");
    viewer.open = false;
    viewer.dispatchEvent(new Event("close"));
    // Opening the viewer again replaces what it holds.
    viewer.innerHTML = "";
    expect(p?.root.contains(q("[data-toast]"))).toBe(true);
    expect(toast()).toBe("Link copied.");
  });
});

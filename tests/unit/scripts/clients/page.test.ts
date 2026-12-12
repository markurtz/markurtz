// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// How a time and a day read, and the toast: it goes with the view it was about, and shows over an
// open photo viewer.
import { describe, expect, test } from "vitest";
import { clock, day, findPortal } from "../../../../src/scripts/clients/page";
import { noFilters } from "../../../../src/scripts/clients/filter";
import { fakeWorker, openPortal, q, toast } from "../../../helpers/portal";

describe("clock and day", { tags: ["sanity"] }, () => {
  test("read as a person would say them", () => {
    expect(clock("2026-06-14T00:05:00")).toBe("12:05 AM");
    expect(clock("2026-06-14T15:30:00")).toBe("3:30 PM");
    expect(clock("2026-06-14")).toBe("12:00 AM");
    expect(day("2026-06-14T23:59:00Z")).toBe("Jun 14, 2026");
  });
});

describe("findPortal", { tags: ["sanity"] }, () => {
  test("is nothing on a page that isn't the portal", () => {
    expect(findPortal(noFilters())).toBeUndefined();
  });

  test("a word with no entry shows its key, and a blank with no value is left out", async () => {
    await openPortal(fakeWorker());
    const p = findPortal(noFilters());
    expect(p?.t("nope")).toBe("nope");
    expect(p?.t("photos")).toBe(" photos");
  });
});

describe("the toast", { tags: ["sanity"] }, () => {
  test("goes when the view changes", async () => {
    await openPortal(fakeWorker());
    expect(toast()).toBe("Saved on this browser. Forget it from Your photos.");
    q("[data-open-links]").click();
    expect(toast()).toBeUndefined();
  });

  test("shows inside the photo viewer while that is open", async () => {
    await openPortal(fakeWorker());
    const viewer = document.createElement("dialog");
    viewer.className = "pv";
    viewer.open = true;
    document.body.append(viewer);
    findPortal(noFilters())?.toast("Link copied.");
    expect(viewer.querySelector("[data-toast]")?.textContent).toBe("Link copied.");
  });
});

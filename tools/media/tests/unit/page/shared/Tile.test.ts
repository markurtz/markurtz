// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A tile: its thumbnail, name and marks, its shape, and how a click picks.
import { fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../src/page/api.ts";
import { pickOf, pictureThumb, Tile } from "../../../../src/page/shared/Tile.tsx";
import type { PickHow } from "../../../../src/page/store/store.ts";
import { cloudPicture, picture, stack, tidyPage, TRIP_MEDIA } from "../../../helpers/page.ts";

afterEach(tidyPage);

const [a] = TRIP_MEDIA.pictures as [Picture];

describe("a tile", { tags: ["smoke"] }, () => {
  test("picks by the keys held", () => {
    const none = { shiftKey: false, metaKey: false, ctrlKey: false };
    expect(pickOf(none)).toBe("one");
    expect(pickOf({ ...none, shiftKey: true })).toBe("range");
    expect(pickOf({ ...none, metaKey: true })).toBe("toggle");
    expect(pickOf({ ...none, ctrlKey: true })).toBe("toggle");
  });

  test("its thumbnail: the local file's, else the cloud's, and none for a plain file", () => {
    expect(pictureThumb(a)).toMatch(/^\/api\/thumb\?file=%2Fpics%2Ftrip%2Fa\.jpg/);
    const cloud = cloudPicture(4);
    expect(pictureThumb(cloud, "preview")).toContain("/api/albums/thumb?");
    expect(pictureThumb({ ...cloud, cloud: { ...cloud.cloud!, kind: "file" } })).toBeUndefined();
  });

  test("its marks, shape and clicks", () => {
    const onPick = vi.fn<(how: PickHow) => void>();
    const onOpen = vi.fn<() => void>();
    const film = {
      ...cloudPicture(5),
      mark: "new" as const,
      cloud: { ...cloudPicture(5).cloud!, kind: "video" as const },
    };
    render(
      createElement(Tile, {
        picture: film,
        selected: true,
        focused: true,
        size: 100,
        marks: {
          location: "site",
          selection: "included",
          sync: "blocked",
          kind: "new",
          why: ["no alt text"],
          changed: true,
          suggestion: true,
          siteEdit: false,
          issues: [{ id: "alt", name: "Alt text", kind: "missing", test: () => true }],
        },
        onPick,
        onOpen,
      }),
    );
    const tile = screen.getByRole("button", { pressed: true });
    expect(tile.style.width).toBe("150px");
    expect(tile.dataset["selection"]).toBe("included");
    expect(screen.getByText("Film")).toBeTruthy();
    expect(screen.getByText("Blocked")).toBeTruthy();
    expect(screen.getByText("✦")).toBeTruthy();
    expect(tile.querySelector(".mark-edit")).toBeTruthy();
    expect(tile.querySelector(".mark-count")?.textContent).toBe("1");
    expect(tile.querySelector(".tile-check")).toBeTruthy();
    // Its marks in words, read out and in its tip.
    expect(tile.querySelector(".cloud-mark")).toBeTruthy();
    const words =
      "Site only · Blocked (New): no alt text · Missing: alt text · Unsaved edits · Suggestion to review";
    expect(screen.getByText(words).className).toBe("vh");
    fireEvent.focus(tile);
    fireEvent.pointerEnter(tile);
    fireEvent.click(tile, { shiftKey: true });
    expect(onPick).toHaveBeenCalledWith("range");
    fireEvent.doubleClick(tile);
    expect(onOpen).toHaveBeenCalled();
  });

  test("an up to date picture shows no badge, and nothing waits", () => {
    render(
      createElement(Tile, {
        picture: a,
        selected: false,
        marks: {
          location: "both",
          selection: "included",
          sync: "current",
          kind: undefined,
          why: [],
          changed: false,
          suggestion: false,
          siteEdit: false,
          issues: [],
        },
        onPick: () => undefined,
      }),
    );
    expect(document.querySelector(".sync-badge")).toBeNull();
    expect(document.querySelector(".cloud-mark")).toBeNull();
    expect(document.querySelector(".waiting-marks")).toBeNull();
    expect(document.querySelector(".tile .vh")).toBeNull();
  });

  test("a skipped picture is dimmed and says so; a pending one names its change", () => {
    render(
      createElement(Tile, {
        picture: a,
        selected: false,
        marks: {
          location: "both",
          selection: "skipped",
          sync: "pending",
          kind: "removing",
          why: [],
          changed: false,
          suggestion: false,
          siteEdit: false,
          issues: [],
        },
        onPick: () => undefined,
      }),
    );
    const tile = screen.getByRole("button");
    expect(tile.dataset["selection"]).toBe("skipped");
    expect(tile.querySelector(".tile-selection")?.textContent).toBe("Skipped");
    expect(tile.querySelector(".sync-badge.pending")?.textContent).toBe("Removing");
    expect(screen.getByText("Skipped · Removing").className).toBe("vh");
  });

  test("a picture in a nested folder shows its own name, its path in the tip", () => {
    const nested = picture({
      ...stack("Day 07/IMG_0411.jpg", undefined),
      files: [
        { file: "/pics/trip/Day 07/IMG_0411.jpg", kind: "image", name: "Day 07/IMG_0411.jpg" },
      ],
    });
    render(createElement(Tile, { picture: nested, selected: false, onPick: () => undefined }));
    expect(document.querySelector(".name .truncate")?.textContent).toBe("IMG_0411.jpg");
  });

  test("a thumbnail that won't load shows the placeholder", () => {
    render(createElement(Tile, { picture: a, selected: false, onPick: () => undefined }));
    fireEvent.error(document.querySelector(".tile img") as HTMLImageElement);
    expect(screen.getByText("Preview not available")).toBeTruthy();
  });

  test("a 360 camera's own film is a film too", () => {
    const own = stack("VID_1.insv", undefined);
    const source = picture(
      { ...own, files: [{ file: own.id, kind: "source", name: "VID_1.insv" }] },
      "local",
    );
    render(createElement(Tile, { picture: source, selected: false, onPick: () => undefined }));
    expect(screen.getByText("Film")).toBeTruthy();
  });

  test("a picture with no thumbnail and no shape, unpicked", () => {
    const plain = cloudPicture(6);
    const { cloud: _c, width: _w, height: _h, ...bare } = plain;
    render(
      createElement(Tile, {
        picture: { ...bare, where: "local" },
        selected: false,
        size: 90,
        onPick: vi.fn<(how: PickHow) => void>(),
      }),
    );
    const tile = screen.getByRole("button", { pressed: false });
    expect(tile.querySelector(".no-preview")).toBeTruthy();
    expect(screen.getByText("Preview not available")).toBeTruthy();
    expect(tile.style.width).toBe("90px");
    expect(tile.hasAttribute("data-focus")).toBe(false);
  });
});

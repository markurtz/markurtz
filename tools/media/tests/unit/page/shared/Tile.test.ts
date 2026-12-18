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
        suggestion: true,
        changed: true,
        warning: "no alt text",
        status: "blocked",
        why: ["no alt text", "no place"],
        onPick,
        onOpen,
      }),
    );
    const tile = screen.getByRole("button", { pressed: true });
    expect(tile.style.width).toBe("150px");
    expect(tile.dataset["suggestion"]).toBe("true");
    expect(tile.dataset["changed"]).toBe("true");
    expect(screen.getByText("Film")).toBeTruthy();
    expect(screen.getByText("New")).toBeTruthy();
    expect(screen.getByText("Blocked").title).toBe("no alt text, no place");
    expect(screen.getByTitle("no alt text")).toBeTruthy();
    fireEvent.click(tile, { shiftKey: true });
    expect(onPick).toHaveBeenCalledWith("range");
    fireEvent.doubleClick(tile);
    expect(onOpen).toHaveBeenCalled();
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
    expect(tile.querySelector(".tile-none")).toBeTruthy();
    expect(tile.style.width).toBe("90px");
    expect(tile.hasAttribute("data-focus")).toBe(false);
  });
});

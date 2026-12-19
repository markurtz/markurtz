// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// What can be done to pictures in the cloud: the cover, the order, drafts, and removing them.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../src/page/api.ts";
import { ShellContext } from "../../../../src/page/shell/context.ts";
import { PictureActions } from "../../../../src/page/tools/PictureActions.tsx";
import { ANT, cloudPicture, showWith, testStore, TRIP_MEDIA } from "../../../helpers/page.ts";
import { useWindow, win } from "../../../helpers/window.ts";

useWindow();

/** Shows the actions for some pictures, in an album, with a toast that's heard. */
const actions = (pictures: readonly Picture[], album = ANT) => {
  const tell = vi.fn<(t: { text: string }) => void>();
  showWith(
    testStore(album),
    createElement(
      ShellContext.Provider,
      { value: { review: () => undefined, cloud: () => undefined, tell, jobs: [], writes: 0 } },
      createElement(PictureActions, { pictures }),
    ),
  );
  return tell;
};

/** The arrange route: a preview of what was asked, or the refusal given. */
const arranging = (refuse?: string): Array<Record<string, unknown>> => {
  const asked: Array<Record<string, unknown>> = [];
  win.routes["POST /cloud-edit/arrange"] = ({ body }) => {
    asked.push(body as Record<string, unknown>);
    return refuse
      ? [400, { error: refuse }]
      : [200, { id: "e1", title: "What changes", notes: ["IMG_9.jpg"], dev: false }];
  };
  win.routes["POST /cloud-edit/e1/run"] = () => [
    200,
    { title: "Done", written: 1, stamped: 0, failed: [], log: "C1" },
  ];
  return asked;
};

/** A cloud picture moved into another album. */
const inGallery = (p: Picture, album: string): Picture =>
  ({ ...p, cloud: { ...p.cloud, ref: { album, entry: p.cloud?.ref.entry } } }) as Picture;

const nine = cloudPicture(9);
const ten = { ...cloudPicture(10), cloud: { ...cloudPicture(10).cloud, draft: true } } as Picture;

describe("picture actions", { tags: ["sanity"] }, () => {
  test("arranges one picture: the cover, the order, drafts, and removing it", async () => {
    const asked = arranging();
    const tell = actions([nine]);
    fireEvent.click(screen.getByRole("button", { name: "Make it the cover" }));
    expect(await screen.findByText("IMG_9.jpg")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Set the cover" }));
    await waitFor(() => expect(tell).toHaveBeenCalledWith({ text: "Cover set" }));
    expect(asked.at(-1)).toEqual({ album: ANT, cover: "9" });

    fireEvent.click(screen.getByRole("button", { name: "Put first" }));
    fireEvent.click(await screen.findByRole("button", { name: "Put them first" }));
    await waitFor(() => expect(tell).toHaveBeenCalledWith({ text: "Order set" }));
    // The server keeps the rest in the order the site shows them.
    expect(asked.at(-1)).toEqual({ album: ANT, move: { entries: ["9"], to: "first" } });
    fireEvent.click(screen.getByRole("button", { name: "Put last" }));
    expect(await screen.findByText("Production")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(asked.at(-1)).toEqual({ album: ANT, move: { entries: ["9"], to: "last" } });

    fireEvent.click(screen.getByRole("button", { name: "Make drafts" }));
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: "Make drafts" })).toHaveLength(2),
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Make drafts" })[1] as HTMLElement);
    await waitFor(() => expect(tell).toHaveBeenCalledWith({ text: "Off the site" }));
    expect(asked.at(-1)).toEqual({ album: ANT, draft: { entries: ["9"], draft: true } });

    fireEvent.click(screen.getByRole("button", { name: "Remove from the album" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove IMG_9.jpg" }));
    await waitFor(() => expect(tell).toHaveBeenCalledWith({ text: "Removed" }));
    expect(asked.at(-1)).toEqual({ album: ANT, remove: ["9"], names: ["IMG_9.jpg"] });
  });

  test("puts drafts live, and removes a client gallery's pictures by name only", async () => {
    const asked = arranging();
    actions([ten]);
    expect(screen.queryByRole("button", { name: "Make it the cover" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put live" }));
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: "Put live" })).toHaveLength(2),
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Put live" })[1] as HTMLElement);
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0]).toEqual({ album: ANT, draft: { entries: ["10"], draft: false } });
  });

  test("in a client gallery, only removes, by the photos' own ids", async () => {
    const asked = arranging();
    const lee = "studio/clients/lee";
    actions([inGallery(nine, lee), inGallery(ten, lee)], lee);
    expect(screen.queryByRole("button", { name: "Put first" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove from the album" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove 2 pictures" }));
    await waitFor(() =>
      expect(asked).toEqual([
        { album: lee, remove: ["9", "10"], names: ["IMG_9.jpg", "IMG_10.jpg"] },
      ]),
    );
  });

  test("says why an arrangement is refused, and shows nothing for pictures not in the cloud", async () => {
    arranging("arrange one thing at a time");
    actions([nine, TRIP_MEDIA.pictures[0] as Picture]);
    fireEvent.click(screen.getByRole("button", { name: "Put first" }));
    expect(await screen.findByText("arrange one thing at a time")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make it the cover" })).toBeNull();
  });

  test("shows nothing with no album, or no picture of it", () => {
    actions([], ANT);
    expect(document.querySelector(".picture-actions")).toBeNull();
  });
});

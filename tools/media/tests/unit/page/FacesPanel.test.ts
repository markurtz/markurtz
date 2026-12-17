// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Faces in bulk: every name Lightroom's faces give, and a tag for every picture a face is in,
// previewed a picture at a time.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test } from "vitest";
import type { Face, Previewed } from "../../../src/page/api.ts";
import { FacesPanel } from "../../../src/page/FacesPanel.tsx";
import { type Call, fakeBrowser, type Routes, show, tidyPage } from "../../helpers/page.ts";

afterEach(tidyPage);

const FACES: Face[] = [
  { name: "Ana", untagged: ["/pics/a.jpg", "/pics/b.jpg"], tagged: 1, paths: ["Family|Ana"] },
  { name: "Cy", untagged: ["/pics/a.jpg"], tagged: 0, paths: [] },
  { name: "Bo", untagged: [], tagged: 2, paths: ["Bo"] },
];

const open = async (routes: Routes) => {
  const calls: Call[] = fakeBrowser(routes);
  const previews: Previewed[] = [];
  show(createElement(FacesPanel, { onPreview: (p: Previewed) => previews.push(p) }));
  const panel = document.querySelector("details") as HTMLDetailsElement;
  panel.open = true;
  fireEvent(panel, new Event("toggle"));
  return { calls, previews };
};

describe("faces", { tags: ["smoke"] }, () => {
  test("tags every picture of a face, by the path it goes by or another", async () => {
    const { calls, previews } = await open({
      "GET /faces": () => [200, FACES],
      "POST /faces/tag": () => [
        200,
        { id: "1", title: "Who › Family › Ana for 2 pictures of Ana" },
      ],
    });
    fireEvent.click(await screen.findByRole("button", { name: /^Ana/ }));
    expect(screen.getByText("2 to tag")).toBeTruthy();
    expect((screen.getByRole("combobox", { name: "Tag as" }) as HTMLInputElement).value).toBe(
      "Family|Ana",
    );
    expect(
      screen.getByText("A public picture that names someone under Who needs a model release."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Review 2 pictures" }));
    await waitFor(() => expect(previews).toHaveLength(1));
    expect(calls.at(-1)?.body).toEqual({ name: "Ana", tag: "who|Family|Ana" });
    // A face no path names yet is tagged by its own name, or by any tag in any group.
    fireEvent.click(screen.getByRole("button", { name: /^Cy/ }));
    const tag = screen.getByRole("combobox", { name: "Tag as" });
    expect((tag as HTMLInputElement).value).toBe("Cy");
    fireEvent.change(screen.getByRole("combobox", { name: "Group" }), {
      target: { value: "scene" },
    });
    expect(screen.queryByText(/model release/)).toBeNull();
    fireEvent.change(tag, { target: { value: " Guests|Cy " } });
    fireEvent.click(screen.getByRole("button", { name: "Review 1 picture" }));
    await waitFor(() => expect(previews).toHaveLength(2));
    expect(calls.at(-1)?.body).toEqual({ name: "Cy", tag: "scene|Guests|Cy" });
    fireEvent.change(tag, { target: { value: " " } });
    expect(
      (screen.getByRole("button", { name: "Review 1 picture" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    // A face on every picture it's in already has nothing left to tag.
    fireEvent.click(screen.getByRole("button", { name: /^Bo/ }));
    expect(screen.getByText("all tagged")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Every picture has it" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  test("says when there are no faces, and why a tag failed", async () => {
    const { calls } = await open({
      "GET /faces": () => [200, FACES.slice(1, 2)],
      "POST /faces/tag": () => [400, { error: "no picture of Cy is left to tag" }],
    });
    fireEvent.click(await screen.findByRole("button", { name: /^Cy/ }));
    fireEvent.click(screen.getByRole("button", { name: "Review 1 picture" }));
    expect(await screen.findByText("no picture of Cy is left to tag")).toBeTruthy();
    expect(calls.filter((c) => c.path === "/faces")).toHaveLength(1);
    tidyPage();
    await open({ "GET /faces": () => [200, []] });
    expect(await screen.findByText("Lightroom names no faces here.")).toBeTruthy();
    tidyPage();
    await open({ "GET /faces": () => [500, { error: "exiftool stopped" }] });
    expect(await screen.findByText("exiftool stopped")).toBeTruthy();
  });

  test("reads nothing until it's opened", async () => {
    const calls = fakeBrowser({ "GET /faces": () => [200, FACES] });
    show(createElement(FacesPanel, { onPreview: () => undefined }));
    expect(screen.getByText("Faces")).toBeTruthy();
    expect(calls).toEqual([]);
  });
});

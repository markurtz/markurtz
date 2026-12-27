// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Choose's bar on its own: how its menus name what they pick from.
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test } from "vitest";
import { ChooseBarView } from "../../../../../src/site/panel/pictures/Bar.tsx";
import { FIRST_CHOOSE } from "../../../../../src/site/panel/pictures/stages.ts";

afterEach(cleanup);

/** What the Folder menu says for these folders, each by its path. */
const named = (...folders: string[]): Record<string, string | null> => {
  render(
    createElement(ChooseBarView, {
      bar: { ...FIRST_CHOOSE, folder: folders[0] as string },
      onBar: () => undefined,
      counts: { all: 0, ticked: 0 } as Parameters<typeof ChooseBarView>[0]["counts"],
      cameras: [],
      tags: [],
      folders,
    }),
  );
  const { options } = screen.getByLabelText<HTMLSelectElement>("Folder");
  return Object.fromEntries([...options].slice(1).map((o) => [o.value, o.textContent]));
};

describe("the Folder menu", { tags: ["sanity"] }, () => {
  test("two folders with one name are told apart by the folder each is in", () => {
    expect(named("/DriveA/Day1", "/DriveB/Day1", "/DriveB/Day2", "/Day1")).toEqual({
      "/DriveA/Day1": "DriveA/Day1",
      "/DriveB/Day1": "DriveB/Day1",
      "/DriveB/Day2": "Day2",
      // Nothing above it to say: its own name.
      "/Day1": "Day1",
    });
    cleanup();
    expect(named("/")).toEqual({ "/": "/" });
  });
});

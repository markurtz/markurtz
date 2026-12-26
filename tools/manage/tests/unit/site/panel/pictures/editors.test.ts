// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A cell's editors, for a picture the workspace no longer has: one that left the album while its
// editor was open.
import { cleanup, render } from "@testing-library/react";
import { createElement as h } from "react";
import { afterEach, describe, expect, test } from "vitest";
import { EDITORS, EditorsProvider } from "../../../../../src/site/panel/pictures/editors.tsx";

afterEach(cleanup);

describe("a cell's editors", { tags: ["smoke"] }, () => {
  test("the time editor of a picture that is gone draws nothing", () => {
    const from = {
      picture: () => undefined,
      onHold: () => undefined,
      guesses: new Map(),
      around: [],
    };
    const { container } = render(
      h(
        EditorsProvider,
        { value: from },
        EDITORS.time("/f/gone.jpg", () => undefined),
      ),
    );
    expect(container.innerHTML).toBe("");
  });
});

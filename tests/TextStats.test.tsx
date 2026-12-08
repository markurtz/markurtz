// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// hello-agentic:demo-file: `mise run hello-agentic:strip` removes this file.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { TextStats } from "../src/components/TextStats";

describe("TextStats", () => {
  test("updates the counts as the text changes", async () => {
    const user = userEvent.setup();
    render(<TextStats />);
    expect(screen.getByTestId("words")).toHaveTextContent("0");
    await user.type(screen.getByLabelText("Text to analyze"), "the cat and the hat");
    expect(screen.getByTestId("words")).toHaveTextContent("5");
    expect(screen.getByRole("list", { name: "Most common words" })).toHaveTextContent("the: 2");
  });
});

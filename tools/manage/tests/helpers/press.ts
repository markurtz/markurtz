// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A screen draws a step's last result one turn before its buttons are free again, and a press in
// between is let go, as it should be. A test that presses on waits for the button first.
import { waitFor } from "@testing-library/react";
import { expect } from "vitest";

/** Whether a button can be pressed now: nothing it started, or shares a step with, is running. */
export const free = (button: Element): boolean =>
  !(button as HTMLButtonElement).disabled && button.getAttribute("aria-disabled") !== "true";

/**
 * The button, once it is free to press: `fireEvent.click(await freed(button))`. Given a way to
 * find it, it is looked for anew each time, for a screen that draws its buttons again.
 */
export const freed = async <T extends Element>(button: T | (() => T)): Promise<T> =>
  waitFor(() => {
    const now = typeof button === "function" ? button() : button;
    expect(free(now)).toBe(true);
    return now;
  });

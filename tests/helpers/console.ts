// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Captures what a command prints, so a test can read it and the run stays quiet (test pass N-035).
import { onTestFinished, vi } from "vitest";

/** What was printed, one string per call. */
export interface Printed {
  readonly log: string[];
  readonly error: string[];
  readonly warn: string[];
}

/** Captures console.log, console.error and console.warn until the test finishes. */
export const captureConsole = (): Printed => {
  const printed: Printed = { log: [], error: [], warn: [] };
  for (const level of ["log", "error", "warn"] as const) {
    const spy = vi
      .spyOn(console, level)
      .mockImplementation(
        (...args: unknown[]) => void printed[level].push(args.map(String).join(" ")),
      );
    onTestFinished(() => spy.mockRestore());
  }
  return printed;
};

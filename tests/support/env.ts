// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Environment variables for one test (test pass N-035): set or cleared until the test finishes.
import { onTestFinished, vi } from "vitest";

/** Sets each variable, or removes it for `undefined`, until the test finishes. */
export const withEnv = (vars: Readonly<Record<string, string | undefined>>): void => {
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
};

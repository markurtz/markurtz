// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A test fails when it prints an error it didn't ask for: React's warnings, an unhandled fetch,
// a stack a handler logged. A test that expects one spies on console.error itself, which takes
// the place of this guard for that test.
import { afterEach, beforeEach } from "vitest";

const original = console.error.bind(console);
let printed: string[] = [];

/** Stands in for console.error: still prints, and keeps what it printed for the check. */
const guard = (...args: unknown[]): void => {
  printed.push(args.map(String).join(" "));
  original(...args);
};

beforeEach(() => {
  printed = [];
  console.error = guard;
});

afterEach(() => {
  const seen = printed;
  printed = [];
  if (seen.length > 0) {
    throw new Error(`The test printed an error it didn't expect:\n${seen.join("\n")}`);
  }
});

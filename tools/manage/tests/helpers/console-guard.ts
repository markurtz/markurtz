// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A test fails when it prints an error it didn't ask for: React's warnings, an unhandled fetch,
// a stack a handler logged. A test that expects one spies on console.error and gives the spy
// something else to do (`mockImplementation`), which takes the place of this guard for that test:
// a spy that still calls through reaches the guard and fails the test. The guard is on only while
// a test runs, so what set-up or clean-up code prints is printed and nothing more.
import { format } from "node:util";
import { afterEach, beforeEach } from "vitest";

const real = console.error;
const original = real.bind(console);
let printed: string[] = [];

/** Stands in for console.error: still prints, and keeps what it printed for the check. */
const guard = (...args: unknown[]): void => {
  printed.push(format(...args));
  original(...args);
};

beforeEach(() => {
  printed = [];
  console.error = guard;
});

afterEach(() => {
  console.error = real;
  const seen = printed;
  printed = [];
  if (seen.length > 0) {
    throw new Error(`The test printed an error it didn't expect:\n${seen.join("\n")}`);
  }
});

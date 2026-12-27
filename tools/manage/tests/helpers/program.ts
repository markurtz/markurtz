// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A stand-in for a program this machine may not have, or that a test must not really run: put first
// on the path, so the code under test runs it as it runs the real one.
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { vi } from "vitest";
import { tempFolder } from "./temp.ts";

/**
 * Puts a shell script on the path as a program, till the test's stubbed environment is put back.
 *
 * @param body The script, which may use `$BIN`, its own folder.
 * @returns What it was given each time it ran: its arguments, by a space, a run a line.
 */
export const fakeProgram = (name: string, body: string): (() => string[]) => {
  const bin = tempFolder("manage-bin-");
  const file = join(bin, name);
  writeFileSync(file, `#!/bin/sh\nBIN="${bin}"\nprintf '%s\\n' "$*" >> "$BIN/asked"\n${body}\n`);
  chmodSync(file, 0o755);
  vi.stubEnv("PATH", `${bin}:${process.env["PATH"] ?? ""}`);
  return () =>
    existsSync(join(bin, "asked"))
      ? readFileSync(join(bin, "asked"), "utf8").split("\n").filter(Boolean)
      : [];
};

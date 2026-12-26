// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The files a whole-repo rule reads: what git tracks plus what is new and not ignored, without the
// files deleted from the working tree but not yet staged (git still lists those, and reading one
// would crash the rule in place of reporting).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

// The repo's files that exist, tracked or new, by path from the working folder, kept to the git
// pathspecs given. A `*` in one also crosses folders, so "apps/*/src/*" is every file under every
// app's src/. A folder with a glob in it needs that trailing "/*": git matches "apps/*/src"
// against whole paths only, which no file has.
export const trackedFiles = (...patterns: string[]): string[] => [
  ...new Set(
    execFileSync(
      "git",
      ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", ...patterns],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    )
      .split("\0")
      .filter((file) => file && existsSync(file)),
  ),
];

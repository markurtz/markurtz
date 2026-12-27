// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The tool's logs of JSON lines, read past what isn't theirs.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { readLines } from "../../../src/shared/lines.ts";
import { scratch } from "../../helpers/media.ts";

/** A log of numbers. */
const number = (line: unknown) => (typeof line === "number" ? line : undefined);

test(
  "gives the log's own entries, past a blank line, another's and one cut short",
  {
    tags: ["smoke"],
  },
  () => {
    const file = join(scratch(), "log.jsonl");
    expect(readLines(file, number)).toEqual([]);
    writeFileSync(file, '1\n\n"two"\n3\n{"cut');
    expect(readLines(file, number)).toEqual([1, 3]);
  },
);

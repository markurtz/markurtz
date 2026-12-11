// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
// The root verb runner under macOS's Bash 3.2: with no block to run it does nothing and passes,
// and it runs each block's task with the verb's flags.
import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { readIn } from "../../../helpers/fs";
import { runTask } from "../../../helpers/shell";

const TASK = ".config/mise/tasks/lib/verb.sh";
const BASH = existsSync("/bin/bash") ? "/bin/bash" : "bash";

describe("verb.sh", { tags: ["sanity"] }, () => {
  test("with no block to run, does nothing and passes", () => {
    const run = runTask(
      TASK,
      { mise: { out: "" } },
      { env: { usage_check: "true" }, args: ["task"], shell: BASH },
    );
    expect(run.stderr).toBe("");
    expect(run.code).toBe(0);
  });

  test("runs each named block's task with the verb's flags", () => {
    const run = runTask(
      TASK,
      { mise: {} },
      {
        env: { usage_block: "repo web", usage_check: "true" },
        args: ["task"],
        shell: BASH,
      },
    );
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "mise.log")).toBe(
      "run --quiet repo:task --check\nrun --quiet web:task --check\n",
    );
  });
});

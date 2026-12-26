// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// ts:setup installs the workspace's packages through the root, passes --lock on, and leaves
// --settings to the repo.
import { describe, expect, test } from "vitest";
import { taskRepo } from "../../../helpers/task-repo";

const TASK = ".mise/lib/ts/setup.sh";

describe("ts:setup", { tags: ["sanity"] }, () => {
  test("runs the root's setup, with --lock when asked, and nothing for --settings", () => {
    const plain = taskRepo(TASK, {}, { mise: 0 });
    expect(plain.run().code).toBe(0);
    expect(plain.asked("mise")).toEqual(["run --quiet //:node:setup"]);
    const lock = taskRepo(TASK, {}, { mise: 0 });
    lock.run({ usage_lock: "true" });
    expect(lock.asked("mise")).toEqual(["run --quiet //:node:setup --lock"]);
    const settings = taskRepo(TASK, {}, { mise: 0 });
    expect(settings.run({ usage_settings: "true", usage_lock: "true" }).code).toBe(0);
    expect(settings.asked("mise")).toEqual([]);
  });

  test("a failed install fails the task", () => {
    const { run } = taskRepo(TASK, {}, { mise: 1 });
    expect(run().code).toBe(1);
  });
});

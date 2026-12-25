// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// ts:scan checks the licenses of this project's own package at the root, by its name, and
// leaves --settings to the repo.
import { describe, expect, test } from "vitest";
import { taskRepo } from "../../../helpers/task-repo";

const TASK = ".mise/lib/ts/scan.sh";
const FILES = { "package.json": '{ "name": "@markurtz/sample" }' };

describe("ts:scan", { tags: ["sanity"] }, () => {
  test("tells the root's scan which package to read, and fails when it does", () => {
    const { run, asked } = taskRepo(TASK, FILES, { mise: 0 });
    expect(run().code).toBe(0);
    expect(asked("mise")).toEqual(["run --quiet //:node:scan --filter @markurtz/sample"]);
    const failing = taskRepo(TASK, FILES, { mise: 3 });
    expect(failing.run().code).toBe(3);
  });

  test("--settings is the repo's alone", () => {
    const { run, asked } = taskRepo(TASK, FILES, { mise: 0 });
    expect(run({ usage_settings: "true" }).code).toBe(0);
    expect(asked("mise")).toEqual([]);
  });
});

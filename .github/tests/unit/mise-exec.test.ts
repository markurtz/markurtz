// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A step that runs a tool through `mise exec` starts in a project's folder: each project's own
// .mise/ pins the tools it alone needs (OpenTofu in infra/), and the root's pins none of them, so
// from the root mise finds no version for the tool and the step fails.
import { describe, expect, test } from "vitest";
import { allSteps, where } from "../helpers/workflows";

describe("mise exec in workflow steps", { tags: ["smoke"] }, () => {
  test("every step that runs one names the project folder it runs in", () => {
    const steps = allSteps().filter((step) => /\bmise (exec|x)\b/.test(step.run ?? ""));
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.filter((step) => !step.workingDirectory).map(where)).toEqual([]);
  });
});

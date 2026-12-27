// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The content problem page is the dev server's alone: a build never gets the route.
import { describe, expect, test, vi } from "vitest";
import { PROBLEM_ROUTE, problemPage } from "../../../src/integrations/problem-page";

type Setup = (options: { command: string; injectRoute: (route: unknown) => void }) => void;
const setup = problemPage().hooks["astro:config:setup"] as unknown as Setup;

describe("the content problem page", { tags: ["sanity"] }, () => {
  test("is added to the dev server, and to no build", () => {
    const injectRoute = vi.fn<(route: unknown) => void>();
    setup({ command: "build", injectRoute });
    expect(injectRoute).not.toHaveBeenCalled();
    setup({ command: "dev", injectRoute });
    expect(injectRoute).toHaveBeenCalledWith(
      expect.objectContaining({ pattern: PROBLEM_ROUTE, prerender: false }),
    );
  });
});

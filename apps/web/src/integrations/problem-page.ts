// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The dev server's content problem page: a page whose content has a problem is drawn as this page,
 * at its own address (src/middleware.ts rewrites to it), so the dev server's own scripts and
 * toolbar load on it as on any page. Only the dev server has it; a build stops on the problem.
 *
 * @module
 */

import type { AstroIntegration } from "astro";

/** Where the dev server draws a content problem. */
export const PROBLEM_ROUTE = "/content-problem";

/** The integration that adds the problem page to the dev server alone. */
export const problemPage = (): AstroIntegration => ({
  name: "content-problem-page",
  hooks: {
    "astro:config:setup": ({ command, injectRoute }) => {
      if (command !== "dev") return;
      injectRoute({
        pattern: PROBLEM_ROUTE,
        entrypoint: new URL("content-problem.astro", import.meta.url),
        prerender: false,
      });
    },
  },
});

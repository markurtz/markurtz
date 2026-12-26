// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The one list of pages that are not public, and the rules that read it: no search on a private
// page, the strict policy, and no place in the sitemap.
import { describe, expect, test } from "vitest";
import { cspKindOf } from "../../../src/lib/layout";
import {
  EMBED_PATHS,
  PRIVATE_PATHS,
  QUIET_PATHS,
  isPrivate,
  isQuiet,
  unlisted,
} from "../../../src/lib/private-paths";
import { publicPaths, routes } from "../../../src/lib/routes";
import { hasSearch } from "../../../src/lib/search";

describe("the pages that are not public", { tags: ["sanity"] }, () => {
  test.each([
    ["studio/clients/", true, false, true],
    ["studio/clients/links/", true, false, true],
    ["s/", true, false, true],
    ["link-expired/", false, true, true],
    ["embed/studio/albums/antarctica/1/", false, false, true],
    ["studio/", false, false, false],
    ["studio/clientele/", false, false, false],
    ["search/", false, false, false],
    ["", false, false, false],
  ])("%j: private %j, quiet %j, unlisted %j", (path, priv, quiet, out) => {
    expect(isPrivate(path)).toBe(priv);
    expect(isQuiet(path)).toBe(quiet);
    expect(unlisted(path)).toBe(out);
  });

  test("every rule about a page reads the one list: search, the policy and the sitemap agree", () => {
    const listed = new Set(publicPaths());
    for (const folder of PRIVATE_PATHS) {
      expect(hasSearch(folder)).toBe(false);
      expect(cspKindOf(folder)).toBe("private");
    }
    for (const folder of QUIET_PATHS) {
      expect(hasSearch(folder)).toBe(true);
      expect(cspKindOf(folder)).toBe("quiet");
    }
    for (const folder of EMBED_PATHS) expect(cspKindOf(folder)).toBe("public");
    const hidden = routes.filter((r) => unlisted(r.path));
    expect(hidden.length).toBeGreaterThan(0);
    expect(hidden.filter((r) => listed.has(r.path))).toEqual([]);
    // A public page has search and, unless it is marked noindex, a place in the sitemap.
    for (const r of routes.filter((x) => !unlisted(x.path))) {
      expect(hasSearch(r.path)).toBe(true);
      expect(listed.has(r.path)).toBe(!r.noindex);
    }
  });
});

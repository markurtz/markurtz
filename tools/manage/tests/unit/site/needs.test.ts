// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Needs you across the site: failing checks, held marks and draft pictures, Home first, each on
// a row its page lists.
import { describe, expect, test } from "vitest";
import { pageChecks } from "../../../src/site/document.ts";
import { needsOf, needsPages } from "../../../src/site/needs.ts";
import { pageFolders } from "../../../src/site/document.ts";
import { RECORD, scratchRepo, TALK } from "../../helpers/repo.ts";

const SITE = "labels:\n  orgs: [mit]\n  talks:\n    kind: [talk]\n";
const GOOD_TALK =
  "title: A talk\ndate: 2026-10\ntags: [talk]\nfacts:\n  venue: A hall\n  org: mit\n";

describe("what needs you", { tags: ["smoke"] }, () => {
  test("failing checks, held marks and drafts, page by page, Home first", () => {
    const repo = scratchRepo({
      "page.yaml": "title: Mark Kurtz\nsummary: Hi ⟦there⟧.\n",
      "site.yaml": SITE,
      "about/page.yaml": "title: About\n",
      [`${TALK}/page.yaml`]: GOOD_TALK.replace("org: mit", "org: nobody"),
      [`${TALK}/media.yaml`]: RECORD(2)
        .replace("    alt: A hall\n", "    draft: true\n")
        .replace(/(name: a1\.jpg[\s\S]*?)(\n    license)/, "$1\n    draft: true$2"),
      "lab/page.yaml": "title: Lab\n",
      "lab/media.yaml": "files: [\n",
      "zoo/page.yaml": "title: Zoo\n",
      "zoo/media.yaml": "runs: []\n",
    });
    const needs = needsOf(repo.content, pageFolders(repo.content));
    expect(needs.map((n) => [n.address, n.title, n.row, n.kind])).toEqual([
      ["/", "Mark Kurtz", "details", "held"],
      ...needs.slice(1).map((n) => [n.address, n.title, n.row, n.kind]),
    ]);
    const talk = needs.filter((n) => n.address === `/${TALK}/`);
    expect(talk.find((n) => n.kind === "failed")?.message).toMatch(/unknown orgs label "nobody"/);
    expect(talk.filter((n) => n.kind === "draft").map((n) => n.message)).toEqual([
      "a0.jpg waits as a draft: it has no words",
      "a1.jpg waits as a draft",
    ]);
    // Only the pages asked about.
    expect(needsOf(repo.content, [TALK]).every((n) => n.address === `/${TALK}/`)).toBe(true);
    // A record that doesn't read is a failing check, not a draft.
    expect(needs.filter((n) => n.address === "/lab/").map((n) => n.kind)).toEqual(["failed"]);
    expect(needs.findIndex((n) => n.address === "/lab/")).toBeLessThan(
      needs.findIndex((n) => n.address === `/${TALK}/`),
    );
  });

  test("a page that is a draft, and an album with no pictures yet, each opening where to fix it", () => {
    const repo = scratchRepo({
      "site.yaml": SITE,
      "page.yaml": "title: Home\n",
      "lab/new/page.yaml": "title: New\ndraft: true\n",
      "studio/albums/empty/page.yaml": "title: Empty\n",
      "studio/albums/full/page.yaml": "title: Full\n",
      "studio/albums/full/media.yaml": RECORD(1),
      // A page that doesn't read is no draft; a record that doesn't read says nothing of it.
      "lab/torn/page.yaml": "title: [\n",
      "studio/albums/torn/page.yaml": "title: Torn\n",
      "studio/albums/torn/media.yaml": "files: [\n",
    });
    const needs = needsOf(repo.content, pageFolders(repo.content)).filter(
      (n) => n.kind === "page" || n.kind === "empty",
    );
    expect(needs.map((n) => [n.address, n.kind, n.row, n.message])).toEqual([
      ["/lab/new/", "page", "details", "A draft: not on the site yet"],
      ["/studio/albums/empty/", "empty", "pictures", "No pictures yet"],
    ]);
    expect(needsPages(repo.content, ["", "studio/albums/full"])).toEqual([
      { album: "home", address: "/", title: "Home" },
      { album: "studio/albums/full", address: "/studio/albums/full/", title: "Full" },
    ]);
  });

  test("a page's checks go on the rows it lists; a page that doesn't read has Details alone", () => {
    const repo = scratchRepo({
      "site.yaml": SITE,
      "page.yaml": "title: Home\nbody:\n  - text: See [old](/studio/albums/gone).\n",
      "studio/page.yaml": "title: Studio\n",
      "b/page.yaml": "title: [\n",
    });
    expect(pageChecks(repo.content, "").map((f) => f.row)).toEqual(["body.0"]);
    expect(pageChecks(repo.content, "b").map((f) => f.row)).toEqual(["details"]);
  });
});

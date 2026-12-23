// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Drafts: a build leaves out every page whose page.yaml says draft: true, and every address in a
// list that names one; the dev site shows them all.
// @vitest-environment node
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  DRAFTS_SHOWN,
  draftFolders,
  draftPaths,
  forgetDrafts,
  namesDraft,
} from "../../../../src/lib/content/drafts";
import { readFolders, readSiteFile } from "../../../../src/lib/content/short";
import { tempDir } from "@markurtz/testing/fs";

/** A copy of src/content/ with some pages marked as drafts. */
const withDrafts = (...folders: string[]): string => {
  const root = tempDir();
  cpSync("src/content", root, { recursive: true });
  for (const folder of folders) {
    const file = join(root, folder, "page.yaml");
    writeFileSync(file, `draft: true\n${readFileSync(file, "utf8")}`);
  }
  return root;
};

afterEach(forgetDrafts);

/** One kind's folders, read as a build does or, shown, as the dev site does. */
const read = (root: string, dir: string, kind: string, shown?: boolean) =>
  readFolders(root, dir, [kind], readSiteFile(root), undefined, undefined, shown);

describe("draftFolders", { tags: ["sanity"] }, () => {
  test("tests run as a build: drafts are left out", () => {
    expect(DRAFTS_SHOWN).toBe(false);
  });

  test("finds every draft's folder, of any kind, and none in templates or hidden folders", () => {
    const root = withDrafts("lab/recipes/guacamole", "professional/software/burstontv");
    mkdirSync(join(root, "lab", "_draft"));
    writeFileSync(join(root, "lab", "_draft", "page.yaml"), "title: T\ndraft: true\n");
    mkdirSync(join(root, ".hidden"));
    writeFileSync(join(root, ".hidden", "page.yaml"), "title: T\ndraft: true\n");
    mkdirSync(join(root, "lab", "broken"));
    writeFileSync(join(root, "lab", "broken", "page.yaml"), "title: [unclosed\n");
    expect([...draftFolders(root)].toSorted()).toEqual([
      "lab/recipes/guacamole",
      "professional/software/burstontv",
    ]);
  });

  test("reads a content folder once, until forgotten", () => {
    const root = withDrafts();
    expect(draftFolders(root).size).toBe(0);
    writeFileSync(join(root, "lab", "page.yaml"), "title: Lab\ndraft: true\n");
    expect(draftFolders(root).size).toBe(0);
    forgetDrafts();
    expect([...draftFolders(root)]).toEqual(["lab"]);
  });

  test("a content folder that isn't there has no drafts", () => {
    expect(draftFolders(join(tempDir(), "nowhere")).size).toBe(0);
  });
});

describe("draftPaths and namesDraft", { tags: ["sanity"] }, () => {
  test("a build names the drafts' page paths; the dev site none", () => {
    const root = withDrafts("lab/recipes/guacamole");
    expect(draftPaths(root)).toEqual(["lab/recipes/guacamole"]);
    expect(draftPaths(root, true)).toEqual([]);
  });

  test("an address names a draft by its folder, with or without a hash", () => {
    const drafts = new Set(["lab/recipes/guacamole"]);
    expect(namesDraft("/lab/recipes/guacamole", drafts)).toBe(true);
    expect(namesDraft("/lab/recipes/guacamole#steps", drafts)).toBe(true);
    expect(namesDraft("/lab/recipes/guacamole-2", drafts)).toBe(false);
    expect(namesDraft("/lab/recipes/guacamole", new Set())).toBe(false);
  });
});

describe("readFolders with drafts", { tags: ["sanity"] }, () => {
  test("a build reads no draft and drops addresses that name one", () => {
    const root = withDrafts("professional/software/burstontv");
    expect(read(root, "professional/software", "software").map((f) => f.id)).not.toContain(
      "burstontv",
    );
    const burst = read(root, "professional/experience", "experience").find((f) => f.id === "burst");
    expect(burst?.page["built"]).not.toContain("/professional/software/burstontv");
    expect(burst?.page["built"]).toContain("/professional/software/burst-ml-platform");
  });

  test("the dev site reads drafts and keeps every address", () => {
    const root = withDrafts("professional/software/burstontv");
    expect(read(root, "professional/software", "software", true).map((f) => f.id)).toContain(
      "burstontv",
    );
    const burst = read(root, "professional/experience", "experience", true).find(
      (f) => f.id === "burst",
    );
    expect(burst?.page["built"]).toContain("/professional/software/burstontv");
  });
});

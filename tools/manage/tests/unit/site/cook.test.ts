// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A page's Cooklang file: read beside its page.yaml, written whole over the version read.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readCook, writeCook } from "../../../src/site/cook.ts";
import { StaleError } from "../../../src/site/document.ts";
import { stampOf } from "../../../src/site/files.ts";
import { InputError } from "../../../src/shared/job.ts";
import { scratch } from "../../helpers/media.ts";

/** A content folder with a recipe, a project and a plain page. */
const content = (): string => {
  const at = scratch();
  const page = (folder: string, text: string) => {
    mkdirSync(join(at, folder), { recursive: true });
    writeFileSync(join(at, folder, "page.yaml"), text);
  };
  page("lab/recipes/biscuits", "title: Biscuits\nfacts:\n  course: bread\n");
  page("lab/projects/bench", "title: Bench\nfacts:\n  sub: builds\n");
  page("about", "title: About\n");
  page("empty", "");
  writeFileSync(
    join(at, "lab/recipes/biscuits/recipe.cook"),
    "---\nservings: 6\n---\n\nMix @flour{2%cups}.\n",
  );
  return at;
};

describe("a page's Cooklang file", { tags: ["smoke"] }, () => {
  test("is read by the page's address, and is empty while not written", () => {
    const at = content();
    expect(readCook(at, "/lab/recipes/biscuits/")).toEqual({
      address: "/lab/recipes/biscuits/",
      file: "lab/recipes/biscuits/recipe.cook",
      which: "recipe",
      text: "---\nservings: 6\n---\n\nMix @flour{2%cups}.\n",
      stamp: stampOf("---\nservings: 6\n---\n\nMix @flour{2%cups}.\n"),
    });
    expect(readCook(at, "/lab/projects/bench/")).toMatchObject({
      file: "lab/projects/bench/guide.cook",
      which: "guide",
      text: "",
      stamp: stampOf(""),
    });
  });

  test("is refused for an address with no page, or a kind with no Cooklang", () => {
    const at = content();
    expect(() => readCook(at, "/nowhere/")).toThrow(InputError);
    expect(() => readCook(at, "nowhere")).toThrow("nowhere isn't a page");
    expect(() => readCook(at, "/about/")).toThrow("/about/ has no Cooklang file");
    expect(() => readCook(at, "/empty/")).toThrow("/empty/ has no Cooklang file");
  });

  test("is written whole over the version read, ending in a new line", () => {
    const at = content();
    const was = readCook(at, "/lab/projects/bench/");
    const now = writeCook(at, "/lab/projects/bench/", was.stamp, "Cut @oak{2%boards}.");
    const file = join(at, "lab/projects/bench/guide.cook");
    expect(readFileSync(file, "utf8")).toBe("Cut @oak{2%boards}.\n");
    expect(now.text).toBe("Cut @oak{2%boards}.\n");
    expect(() => writeCook(at, "/lab/projects/bench/", was.stamp, "x")).toThrow(StaleError);
    // The same words write nothing; no words stay no words.
    expect(writeCook(at, "/lab/projects/bench/", now.stamp, now.text).stamp).toBe(now.stamp);
    expect(writeCook(at, "/lab/projects/bench/", now.stamp, "").text).toBe("");
    const fresh = content();
    writeCook(fresh, "/lab/projects/bench/", stampOf(""), "");
    expect(existsSync(join(fresh, "lab/projects/bench/guide.cook"))).toBe(false);
  });

  test("a recipe without its facts at the top is refused, the file left as it was", () => {
    const at = content();
    const was = readCook(at, "/lab/recipes/biscuits/");
    for (const text of [
      "",
      "Mix @flour{2%cups}.",
      "---\n- a list\n---\nMix.",
      "---\nservings: [8\n---\nMix.",
    ])
      expect(() => writeCook(at, "/lab/recipes/biscuits/", was.stamp, text)).toThrow(
        "lab/recipes/biscuits/recipe.cook needs its facts at the top, between --- lines, as the site reads them: nothing was written",
      );
    expect(readCook(at, "/lab/recipes/biscuits/").text).toBe(was.text);
    // Facts still to come, between the lines, are fine.
    expect(writeCook(at, "/lab/recipes/biscuits/", was.stamp, "---\n\n---\nMix.").text).toBe(
      "---\n\n---\nMix.\n",
    );
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A page's picks by fingerprint, made good once a send gives each picture its number.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { parse, parseDocument } from "yaml";
import { pinNumbers } from "../../../src/sync/picks.ts";
import type { ItemPlan } from "../../../src/sync/send.ts";
import { planSync, sendSync } from "../../../src/sync/send.ts";
import { photo, scratch } from "../../helpers/media.ts";
import { putRecord, siteCopy } from "../../helpers/site.ts";
import { tickAll } from "../../helpers/sync.ts";

const ANT = "studio/albums/antarctica";
const A = "a".repeat(64);
const B = "b".repeat(64);

let site = "";
/** The album's page document. */
let page = "";

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MANAGE_SITE", site);
  vi.stubEnv("MANAGE_DRIVER", "");
  page = join(site, "src/content", ANT, "page.yaml");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("picks by fingerprint", { tags: ["smoke"] }, () => {
  test("take their pictures' numbers wherever the page names them, and nothing else changes", async () => {
    writeFileSync(
      page,
      [
        "title: Antarctica",
        "top:",
        `  covers: ["${A}", 2]`,
        "sections:",
        "  - id: sea",
        "    rule:",
        `      items: [${B}, ${"c".repeat(64)}]`,
        "blocks:",
        "  - id: note",
        "    type: note",
        "    text: Ice.",
        "    at:",
        `      after: '${A}'`,
        "",
      ].join("\n"),
    );
    expect(
      await pinNumbers(
        ANT,
        new Map([
          [A, 7],
          [B, 8],
        ]),
      ),
    ).toBe(3);
    const now = readFileSync(page, "utf8");
    expect(now).toContain("covers: [7, 2]");
    expect(now).toContain(`items: [8, ${"c".repeat(64)}]`);
    expect(now).toContain("after: 7");
    expect(now).toContain("title: Antarctica");
    // Nothing to put in: the page isn't written again.
    writeFileSync(page, "title: Antarctica # mine\n");
    expect(await pinNumbers(ANT, new Map([[A, 7]]))).toBe(0);
    writeFileSync(page, `title: Antarctica # mine\nsummary: ${A}x\n`);
    expect(await pinNumbers(ANT, new Map([[A, 7]]))).toBe(0);
    expect(readFileSync(page, "utf8")).toBe(`title: Antarctica # mine\nsummary: ${A}x\n`);
  });

  test("in the short page form: covers at the top, a section's items, and where a note sits", async () => {
    writeFileSync(
      page,
      [
        "title: Antarctica",
        `covers: ["${A}", 2]`,
        "body:",
        "  - section: At sea",
        `    items: [${B}, 3]`,
        "  - note: Ice.",
        `    after: ${A}`,
        "",
      ].join("\n"),
    );
    expect(
      await pinNumbers(
        ANT,
        new Map([
          [A, 7],
          [B, 8],
        ]),
      ),
    ).toBe(3);
    expect(parse(readFileSync(page, "utf8"))).toEqual({
      title: "Antarctica",
      covers: [7, 2],
      body: [
        { section: "At sea", items: [8, 3] },
        { note: "Ice.", after: 7 },
      ],
    });
  });

  test("a client gallery, a page with no document, or nothing sent: nothing to do", async () => {
    expect(await pinNumbers("studio/clients/lee-party", new Map([[A, 1]]))).toBe(0);
    expect(await pinNumbers(ANT, new Map())).toBe(0);
    rmSync(page);
    expect(await pinNumbers(ANT, new Map([[A, 1]]))).toBe(0);
    mkdirSync(join(site, "src/content/studio/albums/none"), { recursive: true });
    expect(await pinNumbers("studio/albums/none", new Map([[A, 1]]))).toBe(0);
  });

  test("a cover pinned before its picture went up is pinned by its number once it has one", async () => {
    putRecord(site, ANT, { kind: "album" });
    const d = scratch();
    await photo(
      d,
      "a.jpg",
      { "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00" },
      { color: "#123456" },
    );
    tickAll(ANT, d);
    const plan = await planSync([d], { to: ANT, allowGaps: true });
    const fp = (plan.items[0] as ItemPlan).diff.steps[0]?.candidate?.fingerprint as string;
    const doc = parseDocument(readFileSync(page, "utf8"));
    doc.setIn(["top", "covers"], [fp]);
    writeFileSync(page, doc.toString());
    await sendSync(plan);
    expect(parseDocument(readFileSync(page, "utf8")).getIn(["top", "covers"], true)).toMatchObject({
      items: [{ value: 1 }],
    });
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The collected changes' routes: read what is kept, keep a new whole, refuse what isn't right.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { changesApiOf, changesFile, readChanges } from "../../../../src/app/changes/routes.ts";
import { type Collected, NOTHING } from "../../../../src/app/changes/types.ts";
import type { AppContext } from "../../../../src/app/server.ts";
import { scratch } from "../../../helpers/media.ts";

/** The routes, keeping their file in a scratch folder. */
const routes = () => {
  const localFile = join(scratch(), "settings.yaml");
  const app = changesApiOf({ localFile } as AppContext);
  return { app, file: changesFile(localFile) };
};

const COLLECTED: Collected = {
  changes: [
    {
      id: "set|alt|a",
      title: "Alt text: A seal for a.jpg",
      set: { alt: "A seal", who: ["Ana", "Bo"] },
      add: [],
      remove: [],
      targets: [
        {
          ref: { files: ["/pics/a.jpg"], cloud: { album: "x", entry: "1" }, fingerprint: "f" },
          was: { alt: "A penguin" },
        },
      ],
      source: "suggestion",
      reason: "Timeline",
    },
  ],
  verdicts: { "set|alt|a": "accepted" },
  kept: [{ ref: { files: ["/pics/b.jpg"] }, fact: "town", source: "suggested", reason: "GPS" }],
};

describe("the collected changes", { tags: ["smoke"] }, () => {
  test("are none at first, then what was kept, beside the settings", async () => {
    const { app, file } = routes();
    expect(file.endsWith("/changes.json")).toBe(true);
    expect(await (await app.request("/changes")).json()).toEqual(NOTHING);
    const put = await app.request("/changes", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(COLLECTED),
    });
    expect(await put.json()).toEqual(COLLECTED);
    expect(await (await app.request("/changes")).json()).toEqual(COLLECTED);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(COLLECTED);
  });

  test("refuse a change that isn't one", async () => {
    const { app } = routes();
    const put = await app.request("/changes", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...COLLECTED, verdicts: { x: "maybe" } }),
    });
    expect(put.ok).toBe(false);
  });

  test("name a kept file that can't be read", () => {
    const { file } = routes();
    writeFileSync(file, "{ not json");
    expect(() => readChanges(file)).toThrow(file);
    writeFileSync(file, JSON.stringify({ changes: "no" }));
    expect(() => readChanges(file)).toThrow(/changes/);
  });
});

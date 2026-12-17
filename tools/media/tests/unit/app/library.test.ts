// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The library in .env: two lines the app reads and writes, every other line left as it was.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readLibrary, writeLibrary } from "../../../src/app/library.ts";
import { InputError } from "../../../src/shared/job.ts";
import { scratch } from "../../helpers/media.ts";

describe("the library", { tags: ["smoke"] }, () => {
  test("is empty with no .env, or one that doesn't name it", () => {
    const d = scratch();
    expect(readLibrary(join(d, ".env"))).toEqual({ folders: [], timeline: [] });
    writeFileSync(join(d, ".env"), "OTHER=1\n");
    expect(readLibrary(join(d, ".env"))).toEqual({ folders: [], timeline: [] });
  });

  test("reads quoted, bare and exported lines, with ~ for the home folder", () => {
    const env = join(scratch(), ".env");
    writeFileSync(
      env,
      `export MEDIA_LIBRARY='/a:~/Pictures'\nMEDIA_TIMELINE = ~\nMEDIA_LIBRARYX=no\n`,
    );
    expect(readLibrary(env)).toEqual({
      folders: ["/a", join(homedir(), "Pictures")],
      timeline: [homedir()],
    });
  });

  test("writes its two lines and keeps every other", () => {
    const d = scratch();
    const env = join(d, ".env");
    const pics = join(d, "pics");
    const trips = join(d, "trips");
    mkdirSync(pics);
    mkdirSync(trips);
    const timeline = join(d, "Timeline.json");
    writeFileSync(timeline, "{}");
    writeFileSync(env, "# mine\nMEDIA_DRIVER=r2\nMEDIA_LIBRARY=/old\n");
    expect(writeLibrary({ folders: [pics, trips, pics], timeline: [timeline] }, env)).toEqual({
      folders: [pics, trips],
      timeline: [timeline],
    });
    expect(readFileSync(env, "utf8")).toBe(
      `# mine\nMEDIA_DRIVER=r2\nMEDIA_LIBRARY="${pics}:${trips}"\nMEDIA_TIMELINE="${timeline}"\n`,
    );
    expect(readLibrary(env)).toEqual({ folders: [pics, trips], timeline: [timeline] });
    writeLibrary({ folders: [pics], timeline: [] }, env);
    expect(readFileSync(env, "utf8")).toBe(`# mine\nMEDIA_DRIVER=r2\nMEDIA_LIBRARY="${pics}"\n`);
    writeLibrary({ folders: [], timeline: [] }, env);
    expect(readFileSync(env, "utf8")).toBe("# mine\nMEDIA_DRIVER=r2\n");
  });

  test("starts a .env, and empties one it held alone", () => {
    const d = scratch();
    const env = join(d, ".env");
    writeLibrary({ folders: [d], timeline: [] }, env);
    expect(readFileSync(env, "utf8")).toBe(`MEDIA_LIBRARY="${d}"\n`);
    writeLibrary({ folders: [], timeline: [] }, env);
    expect(readFileSync(env, "utf8")).toBe("");
    writeFileSync(env, "");
    writeLibrary({ folders: [d], timeline: [] }, env);
    expect(readFileSync(env, "utf8")).toBe(`MEDIA_LIBRARY="${d}"\n`);
  });

  test("refuses paths that aren't there, would break the line, or sit inside another", () => {
    const d = scratch();
    const env = join(d, ".env");
    const bad = (library: { folders: string[]; timeline: string[] }, message: string): void => {
      expect(() => writeLibrary(library, env)).toThrow(InputError);
      expect(() => writeLibrary(library, env)).toThrow(message);
    };
    bad({ folders: [join(d, "none")], timeline: [] }, "no such folder");
    bad({ folders: [], timeline: [d] }, "no such file");
    for (const c of [":", '"', "$", "\\", "`", "\n"])
      bad({ folders: [join(d, `a${c}b`)], timeline: [] }, "no colon, quote, $, backslash");
    bad({ folders: ["/"], timeline: [] }, "the whole disk");
    mkdirSync(join(d, "trip"));
    bad({ folders: [join(d, "trip"), d], timeline: [] }, "is inside");
  });
});

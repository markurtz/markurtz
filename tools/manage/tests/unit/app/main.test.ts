// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// How `manage` is started.
import { describe, expect, test } from "vitest";
import { launchOf, PORT, readers } from "../../../src/app/main.ts";

describe("starting the app", { tags: ["smoke"] }, () => {
  test("takes the dev bucket, a port and whether to open the browser", () => {
    expect(launchOf([])).toEqual({ dev: false, port: PORT, open: true, hot: false });
    expect(launchOf(["--dev", "--port", "6001", "--no-open"])).toEqual({
      dev: true,
      port: 6001,
      open: false,
      hot: false,
    });
    expect(launchOf(["--hot"]).hot).toBe(true);
  });

  test("refuses a flag it doesn't know, and a port that isn't one", () => {
    expect(() => launchOf(["--sync"])).toThrow("--sync");
    expect(() => launchOf(["--port", "web"])).toThrow('--port takes a port number, not "web"');
    expect(() => launchOf(["--port", "70000"])).toThrow("--port");
  });

  test("reads with half the cores' exiftools, from 2 to 6", () => {
    expect(readers(1)).toBe(2);
    expect(readers(10)).toBe(5);
    expect(readers(32)).toBe(6);
    expect(readers()).toBeGreaterThanOrEqual(2);
  });
});

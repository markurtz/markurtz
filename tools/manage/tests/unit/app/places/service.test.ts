// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The account name the place service asks with, as the local settings give it.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { accountSaved, placesOf } from "../../../../src/app/places/service.ts";
import { GeoNamesService } from "../../../../src/meta/online.ts";
import type { ExifTool } from "../../../../src/shared/exiftool.ts";
import { tempFolder } from "../../../helpers/temp.ts";
import { EMPTY, saveLocal } from "../../../helpers/settings.ts";

const ACCOUNT_MS = 3000;

let dir: string;
let file: string;
beforeEach(() => {
  dir = tempFolder("places-service-");
  file = join(dir, "settings.yaml");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe("the place service's account", { tags: ["sanity"] }, () => {
  test("the settings' name, else MANAGE_GEONAMES; none while lookups are off; read again after a few seconds", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const net = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({}));
    vi.stubEnv("MANAGE_GEONAMES", "from-env");
    const { online } = placesOf({} as ExifTool, file);
    let n = 0;
    /** The account name a lookup asks with, if it asks. */
    const account = async (): Promise<string | undefined> => {
      net.mockClear();
      n += 1;
      if ((await online?.search(`town ${n}`)) === "off") return undefined;
      const [url] = net.mock.calls[0] as [string];
      return new URL(url).searchParams.get("username") ?? undefined;
    };
    saveLocal(EMPTY, file);
    expect(await account()).toBe("from-env");
    saveLocal({ ...EMPTY, places: { account: "mark" } }, file);
    // Within a few seconds the name read last stands.
    expect(await account()).toBe("from-env");
    vi.advanceTimersByTime(ACCOUNT_MS + 1);
    expect(await account()).toBe("mark");
    saveLocal({ ...EMPTY, places: { account: "mark", off: true } }, file);
    vi.advanceTimersByTime(ACCOUNT_MS + 1);
    expect(await account()).toBeUndefined();
    vi.stubEnv("MANAGE_GEONAMES", "");
    saveLocal(EMPTY, file);
    vi.advanceTimersByTime(ACCOUNT_MS + 1);
    expect(await account()).toBeUndefined();
    // A save says so, and the name is read again at once.
    saveLocal({ ...EMPTY, places: { account: "saved" } }, file);
    expect(await account()).toBeUndefined();
    accountSaved(file);
    expect(await account()).toBe("saved");
  });

  test("the gazetteer asks the service first, and keeps its answers beside the settings", () => {
    const places = placesOf({} as ExifTool, file);
    expect(places.online).toBeInstanceOf(GeoNamesService);
    expect(places.online?.state()).toBe("off");
  });
});

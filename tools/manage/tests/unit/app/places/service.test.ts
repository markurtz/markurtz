// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The account name the place service asks with, as the local settings give it.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { EMPTY, saveLocal } from "../../../../src/app/albums/local.ts";
import {
  ACCOUNT_MS,
  accountOf,
  accountSaved,
  placesOf,
} from "../../../../src/app/places/service.ts";
import { GeoNamesService } from "../../../../src/meta/online.ts";
import type { ExifTool } from "../../../../src/shared/exiftool.ts";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "places-service-"));
  file = join(dir, "settings.yaml");
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("the place service's account", { tags: ["sanity"] }, () => {
  test("the settings' name, else MEDIA_GEONAMES; none while lookups are off; read again after a few seconds", () => {
    vi.stubEnv("MEDIA_GEONAMES", "from-env");
    let now = 0;
    const account = accountOf(file, () => now);
    saveLocal(EMPTY, file);
    expect(account()).toBe("from-env");
    saveLocal({ ...EMPTY, places: { account: "mark" } }, file);
    // Within a few seconds the name read last stands.
    expect(account()).toBe("from-env");
    now += ACCOUNT_MS + 1;
    expect(account()).toBe("mark");
    saveLocal({ ...EMPTY, places: { account: "mark", off: true } }, file);
    now += ACCOUNT_MS + 1;
    expect(account()).toBeUndefined();
    vi.stubEnv("MEDIA_GEONAMES", "");
    saveLocal(EMPTY, file);
    now += ACCOUNT_MS + 1;
    expect(account()).toBeUndefined();
    // A save says so, and the name is read again at once.
    saveLocal({ ...EMPTY, places: { account: "saved" } }, file);
    expect(account()).toBeUndefined();
    accountSaved(file);
    expect(account()).toBe("saved");
  });

  test("the gazetteer asks the service first, and keeps its answers beside the settings", () => {
    const places = placesOf({} as ExifTool, file);
    expect(places.online).toBeInstanceOf(GeoNamesService);
    expect(places.online?.state()).toBe("off");
  });
});

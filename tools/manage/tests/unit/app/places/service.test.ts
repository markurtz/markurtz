// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The account name the place service asks with, as the local settings give it.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { EMPTY, saveLocal } from "../../../../src/app/albums/local.ts";
import { accountOf, accountSaved, placesOf } from "../../../../src/app/places/service.ts";
import { GeoNamesService } from "../../../../src/meta/online.ts";
import type { ExifTool } from "../../../../src/shared/exiftool.ts";
import { tempFolder } from "../../../helpers/temp.ts";

const ACCOUNT_MS = 3000;

let dir: string;
let file: string;
beforeEach(() => {
  dir = tempFolder("places-service-");
  file = join(dir, "settings.yaml");
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("the place service's account", { tags: ["sanity"] }, () => {
  test("the settings' name, else MANAGE_GEONAMES; none while lookups are off; read again after a few seconds", () => {
    vi.stubEnv("MANAGE_GEONAMES", "from-env");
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
    vi.stubEnv("MANAGE_GEONAMES", "");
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

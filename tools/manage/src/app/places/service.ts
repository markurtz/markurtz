// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's places: the gazetteer, with its answers kept beside the settings, and the place
 * service it asks first.
 *
 * @module
 */

import { dirname, join } from "node:path";
import { GeoNamesService } from "../../meta/online.ts";
import { Gazetteer } from "../../meta/places.ts";
import type { ExifTool } from "../../shared/exiftool.ts";
import { readLocal } from "../albums/local.ts";

/** How long the account name read from the settings is trusted: Settings may change it. */
export const ACCOUNT_MS = 3000;

/** Each settings file's readers, to tell when a save changed the account. */
const forgets = new Map<string, Set<() => void>>();

/** The account in a settings file was just saved: every reader of it reads it again at once. */
export const accountSaved = (localFile: string): void => {
  for (const forget of forgets.get(localFile) ?? []) forget();
};

/**
 * The GeoNames account name to ask with: the local settings' (or MANAGE_GEONAMES's), none while
 * the settings turn lookups off. Read again at most every few seconds.
 */
export const accountOf = (
  localFile: string,
  now: () => number = Date.now,
): (() => string | undefined) => {
  let read: { at: number; account: string | undefined } | undefined;
  const forget = (): void => {
    read = undefined;
  };
  let known = forgets.get(localFile);
  if (!known) forgets.set(localFile, (known = new Set()));
  known.add(forget);
  return () => {
    if (!read || now() - read.at > ACCOUNT_MS) {
      const own = readLocal(localFile).places;
      read = {
        at: now(),
        account: own?.off ? undefined : (own?.account ?? process.env["MANAGE_GEONAMES"]),
      };
    }
    return read.account || undefined;
  };
};

/** The folder the places kept on this machine live in: beside the settings, never committed. */
export const placesDir = (localFile: string): string => join(dirname(localFile), "places");

/**
 * The gazetteer, its answers kept beside the settings so a launch starts with the places it knew,
 * and the place service, on while the local settings name a GeoNames account and don't turn it off.
 */
export const placesOf = (tool: ExifTool, localFile: string): Gazetteer => {
  const places = new Gazetteer(tool, join(placesDir(localFile), "lookups.json"));
  places.online = new GeoNamesService({
    account: accountOf(localFile),
    file: join(placesDir(localFile), "names.json"),
  });
  return places;
};

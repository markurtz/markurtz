// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Studio's map, drawn by the site: Natural Earth's public domain country outlines
 * (src/assets/map/countries.json, cut down from the 1:50m set), in Miller's projection, as SVG paths
 * simplified for each view. Only the parts of a country with a pin are tinted, so a week in Paris
 * doesn't color French Guiana. Inside them, the states, provinces and other first-level regions with
 * photos are shaded by how many (src/assets/map/regions.json, Natural Earth's 1:10m set cut down to
 * about 15 km). Nothing is fetched from another site, at build or in the browser.
 *
 * @module
 */

import outlines from "../assets/map/countries.json";
import regions from "../assets/map/regions.json";
import {
  countryPaths as paths,
  regionPaths as shades,
  type CountryPath,
  type Outline,
  type RegionOutline,
  type RegionPath,
  type Spot,
  type View,
} from "./map-shapes";
import type { Pin } from "./places";

export * from "./map-shapes";

/**
 * The country outlines for a view, simplified to about half a pixel.
 *
 * @param view What the map shows.
 * @param px The map's width on screen, in pixels.
 * @param visited Pins by the site's country name: a polygon with one inside it is tinted.
 */
export const countryPaths = (
  view: View,
  px: number,
  visited: ReadonlyMap<string, readonly Pin[]>,
): CountryPath[] => paths(view, px, visited, outlines as unknown as Outline[]);

/**
 * The regions with photos in them, for a view, shaded by how many.
 *
 * @param view What the map shows.
 * @param px The map's width on screen, in pixels.
 * @param spots The places, each with its number of photos.
 */
export const regionPaths = (view: View, px: number, spots: readonly Spot[]): RegionPath[] =>
  shades(view, px, spots, regions as unknown as RegionOutline[]);

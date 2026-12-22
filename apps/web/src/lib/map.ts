// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Studio's map, drawn by the site: Natural Earth's public domain country outlines
 * (src/assets/map/countries.json, cut down from the 1:50m set), in Miller's projection, as SVG paths
 * simplified for each view. Only the parts of a country with a pin are tinted, so a week in Paris
 * doesn't color French Guiana. Nothing is fetched from another site, at build or in the browser.
 *
 * @module
 */

import outlines from "../assets/map/countries.json";
import { countryPaths as paths, type CountryPath, type Outline, type View } from "./map-shapes";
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

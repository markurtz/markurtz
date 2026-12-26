// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site's one `{name}` filler. It imports nothing, so the build and the browser's scripts share
 * it.
 *
 * @module
 */

/**
 * Fills a template's `{name}` slots.
 *
 * @param text The template, such as "Built at {value}".
 * @param values The value for each name.
 * @param blank Leaves a slot with no value out; without it the slot stays as written.
 */
export const fillSlots = (
  text: string,
  values: Readonly<Record<string, string | number>>,
  blank = false,
): string =>
  text.replace(/\{(\w+)\}/g, (slot, name: string) => String(values[name] ?? (blank ? "" : slot)));

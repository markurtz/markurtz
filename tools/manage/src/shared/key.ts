// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * This launch's key, as the browser holds it: a SameSite=Strict cookie the server sets once the
 * address `manage` printed is opened. Everything the tool serves asks for it.
 *
 * @module
 */

import { timingSafeEqual } from "node:crypto";

/** The cookie the launch key lives in. */
export const KEY_COOKIE = "media_key";

/** Whether two secrets are the same, in time that doesn't tell how much of them matched. */
export const sameSecret = (a: string, b: string): boolean =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

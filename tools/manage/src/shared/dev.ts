// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The one guard on writes that reach the live site while Dev is on. Public pictures, their host
 * and the site's records have no dev copy, and Publish goes to main, so with Dev on each of these
 * writes is refused where it happens: an upload to or removal from the public host, a record
 * written, a Publish. A route needn't remember to ask; client galleries, which have a dev bucket,
 * never come this way.
 *
 * @module
 */

import { InputError } from "./job.ts";

/** Whether Dev is on now: the app's switch, read at each write. Off until the app says. */
let devOn: () => boolean = () => false;

/**
 * Has the guard follow a Dev switch.
 *
 * @returns A function that puts back the switch followed before.
 */
export const followDev = (on: () => boolean): (() => void) => {
  const before = devOn;
  devOn = on;
  return () => {
    devOn = before;
  };
};

/** Whether Dev is on now. */
export const isDev = (): boolean => devOn();

/**
 * Refuses a write to the live site while Dev is on.
 *
 * @param what What the write would do, such as `uploading home/01/400-ab.webp`.
 * @throws InputError with Dev on.
 */
export const refuseInDev = (what: string): void => {
  if (devOn())
    throw new InputError(
      `Dev is on, and ${what} would change the live site, which has no dev copy. Switch Dev off to do it.`,
    );
};

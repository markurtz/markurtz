// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The lengths of time the Worker gives in Retry-After when a client link has asked too much, in
 * seconds. The portal reads the same numbers to say whether to try again in a minute, an hour or
 * tomorrow, so the two can never disagree.
 *
 * @module
 */

/** A burst held back: try again in a minute. */
export const MINUTE_S = 60;
/** Too many in an hour: try again in an hour. */
export const HOUR_S = 60 * MINUTE_S;
/** Too many in a day: try again tomorrow. */
export const DAY_S = 24 * HOUR_S;

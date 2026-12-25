// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The response headers the site's files and the client Worker's answers must send alike.
 *
 * @module
 */

/**
 * HSTS for a year, subdomains included (media, dev and the portal), and not yet preloaded. Each
 * zone's own setting says the same (infra/security.tf).
 */
export const HSTS = "max-age=31536000; includeSubDomains";

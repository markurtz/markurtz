// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site's full response header set (N-095, N-117), for a host or proxy that can send headers.
 * GitHub Pages cannot, so 0.1.0 carries only the CSP, as a meta tag; this file is what the domain's
 * host will send. `headersFile()` writes it in the `_headers` format that Cloudflare Pages and
 * Netlify read.
 *
 * @module
 */

import { csp } from "../src/lib/layout";

/** One path pattern and the headers it gets. */
export interface HeaderRule {
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** Headers every response gets: HTTPS only, no MIME sniffing, and no powerful browser features. */
const COMMON = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Content-Type-Options": "nosniff",
  "Permissions-Policy":
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
} as const;

/** The rules, most general first; a host applies every rule whose path matches. */
export const headerRules = (): HeaderRule[] => [
  {
    path: "/*",
    headers: {
      ...COMMON,
      "Content-Security-Policy": `${csp()}; frame-ancestors 'none'`,
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Cross-Origin-Opener-Policy": "same-origin",
      "X-Frame-Options": "DENY",
    },
  },
  {
    // Embeds may be framed anywhere and are never indexed (N-144).
    path: "/embed/*",
    headers: {
      ...COMMON,
      "Content-Security-Policy":
        "default-src 'none'; img-src 'self' https:; media-src 'self' https:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors *",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex",
      "Cache-Control": "public, max-age=3600",
    },
  },
  { path: "/_astro/*", headers: { "Cache-Control": "public, max-age=31536000, immutable" } },
  { path: "/media/*", headers: { "Cache-Control": "public, max-age=86400" } },
];

/** The rules in the `_headers` format; the embed rule detaches the frame headers it relaxes. */
export const headersFile = (): string =>
  `${headerRules()
    .map(({ path, headers }) => {
      const detach =
        path === "/embed/*" ? ["  ! X-Frame-Options", "  ! Cross-Origin-Opener-Policy"] : [];
      return [path, ...detach, ...Object.entries(headers).map(([k, v]) => `  ${k}: ${v}`)].join(
        "\n",
      );
    })
    .join("\n\n")}\n`;

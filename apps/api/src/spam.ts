// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The spam check, behind one interface (N-147): Cloudflare Turnstile in production, and a test
 * driver that accepts the token "pass" everywhere else.
 *
 * @module
 */

import type { Config } from "./config.ts";

/** What every spam driver offers. */
export interface SpamCheck {
  /** Whether the visitor's token shows a person. */
  verify(token: string, ip?: string): Promise<boolean>;
}

/** Accepts only the token "pass", so tests can fail the check on purpose. */
export const testSpam = (): SpamCheck => ({ verify: async (token) => token === "pass" });

/** Accepts everything; for a local run with no form token. */
export const offSpam = (): SpamCheck => ({ verify: async () => true });

/** Asks Turnstile whether the token is good. */
export const turnstileSpam = (secret: string, doFetch: typeof fetch = fetch): SpamCheck => ({
  async verify(token, ip) {
    if (!token) return false;
    const body = new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) });
    const res = await doFetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
    });
    if (!res.ok) return false;
    return ((await res.json()) as { success?: boolean }).success === true;
  },
});

/** The driver the settings name. */
export const spamFor = (config: Config): SpamCheck =>
  config.SPAM_DRIVER === "turnstile" && config.TURNSTILE_SECRET
    ? turnstileSpam(config.TURNSTILE_SECRET)
    : config.SPAM_DRIVER === "off"
      ? offSpam()
      : testSpam();

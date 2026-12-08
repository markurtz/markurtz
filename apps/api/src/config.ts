// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The API's settings, read once from the environment and checked with Zod (N-147). A missing or
 * malformed value stops the server at start with a message naming it.
 *
 * @module
 */

import { z } from "zod";

const url = z.url({ protocol: /^https?$/ });

/** The environment the API reads; every key is listed in DEVELOPING.md under Environment. */
export const configSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(8080),
    /** The site's public address, with its sub-path, such as https://markurtz.github.io/markurtz/. */
    SITE_URL: url.default("https://markurtz.github.io/markurtz/"),
    /** The one origin allowed to call the API from a browser; defaults to SITE_URL's origin. */
    SITE_ORIGIN: url.optional(),
    /** Where the content files are; the image copies them to /app/content. */
    CONTENT_DIR: z.string().default("content"),
    /** console prints mail instead of sending it; only production uses resend (N-092). */
    EMAIL_DRIVER: z.enum(["console", "resend"]).default("console"),
    RESEND_API_KEY: z.string().optional(),
    CONTACT_TO: z.email().optional(),
    /** The sender Resend sends as, on a domain verified there. */
    CONTACT_FROM: z.string().optional(),
    /** test accepts the token "pass"; off skips the check (local only). */
    SPAM_DRIVER: z.enum(["turnstile", "test", "off"]).default("test"),
    TURNSTILE_SECRET: z.string().optional(),
  })
  .superRefine((c, ctx) => {
    if (c.EMAIL_DRIVER === "resend") {
      if (!c.RESEND_API_KEY)
        ctx.addIssue({
          code: "custom",
          path: ["RESEND_API_KEY"],
          message: "EMAIL_DRIVER=resend needs RESEND_API_KEY",
        });
      if (!c.CONTACT_TO)
        ctx.addIssue({
          code: "custom",
          path: ["CONTACT_TO"],
          message: "EMAIL_DRIVER=resend needs CONTACT_TO",
        });
      if (!c.CONTACT_FROM)
        ctx.addIssue({
          code: "custom",
          path: ["CONTACT_FROM"],
          message: "EMAIL_DRIVER=resend needs CONTACT_FROM",
        });
    }
    if (c.SPAM_DRIVER === "turnstile" && !c.TURNSTILE_SECRET)
      ctx.addIssue({
        code: "custom",
        path: ["TURNSTILE_SECRET"],
        message: "SPAM_DRIVER=turnstile needs TURNSTILE_SECRET",
      });
  })
  .transform((c) => {
    const site = c.SITE_URL.endsWith("/") ? c.SITE_URL : `${c.SITE_URL}/`;
    return { ...c, SITE_URL: site, SITE_ORIGIN: c.SITE_ORIGIN ?? new URL(site).origin };
  });

/** The checked settings. */
export type Config = z.infer<typeof configSchema>;

/**
 * Reads the settings.
 *
 * @throws When a value is missing or malformed, naming each one.
 */
export const readConfig = (env: Record<string, string | undefined> = process.env): Config => {
  const result = configSchema.safeParse(env);
  if (!result.success)
    throw new Error(
      `The API's settings are not valid:\n${result.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n")}`,
    );
  return result.data;
};

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `POST /contact` (N-148): takes JSON from the site's script or a plain form post from a browser
 * without JavaScript, checks it, asks the spam check, and mails it to Mark. A filled trap field
 * answers success and sends nothing. A form post is answered with a redirect back to the page it
 * came from, on the site only.
 *
 * @module
 */

import { Hono, type Context } from "hono";
import { z } from "zod";
import type { Config } from "../config.ts";
import type { Mailer } from "../email.ts";
import type { SpamCheck } from "../spam.ts";

/** What a message must look like; the messages match the form's own checks. */
export const messageSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(200, "That name is too long."),
  email: z
    .string()
    .trim()
    .max(254, "That email address is too long.")
    .pipe(z.email("Enter a full email address, like name@example.com.")),
  message: z
    .string()
    .trim()
    .min(10, "Write a little more, at least 10 characters.")
    .max(5000, "That message is too long; keep it under 5,000 characters."),
});

/** How many messages one address may send in a window. */
const LIMIT = { count: 5, windowMs: 10 * 60 * 1000 } as const;

/** Counts recent messages per address, in memory: one Cloud Run instance is enough for a personal site. */
export const rateLimiter = (now: () => number = Date.now) => {
  const seen = new Map<string, number[]>();
  return (key: string): boolean => {
    const t = now();
    const recent = (seen.get(key) ?? []).filter((x) => t - x < LIMIT.windowMs);
    if (recent.length >= LIMIT.count) {
      seen.set(key, recent);
      return false;
    }
    seen.set(key, [...recent, t]);
    return true;
  };
};

/** The return address a form post may go back to: a page on the site, else the site's home. */
export const safeReturn = (value: unknown, siteUrl: string): string => {
  try {
    const url = new URL(String(value ?? ""));
    const site = new URL(siteUrl);
    if (url.origin === site.origin && url.pathname.startsWith(site.pathname))
      return `${url.origin}${url.pathname}`;
  } catch {
    /* not an address */
  }
  return siteUrl;
};

/** Reads a JSON body or a form post into plain fields. */
const fields = async (c: Context): Promise<{ form: boolean; data: Record<string, string> }> => {
  const type = c.req.header("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    return {
      form: false,
      data: Object.fromEntries(
        Object.entries(body).map(([k, v]) => [k, typeof v === "string" ? v : ""]),
      ),
    };
  }
  const body = await c.req.parseBody().catch(() => ({}));
  const data = Object.fromEntries(
    Object.entries(body).map(([k, v]) => [k, typeof v === "string" ? v : ""]),
  );
  // The site's script posts FormData but asks for JSON back.
  return { form: !(c.req.header("accept") ?? "").includes("application/json"), data };
};

/** The contact route. */
export const contact = (deps: {
  config: Config;
  mailer: Mailer;
  spam: SpamCheck;
  limit?: (key: string) => boolean;
}): Hono => {
  const limit = deps.limit ?? rateLimiter();
  return new Hono().post("/", async (c) => {
    const { form, data } = await fields(c);
    const back = safeReturn(data["return"], deps.config.SITE_URL);
    const answer = (status: 200 | 400 | 403 | 429 | 502, error?: string) =>
      form
        ? c.redirect(`${back}#${error ? "contact-error" : "contact-sent"}`, 303)
        : c.json(error ? { ok: false, error } : { ok: true }, status);
    // A bot that fills the hidden field is told it worked.
    if (data["website"]) return answer(200);
    const parsed = messageSchema.safeParse(data);
    if (!parsed.success)
      return answer(400, parsed.error.issues[0]?.message ?? "Check the form and try again.");
    const ip = (c.req.header("x-forwarded-for") ?? "").split(",")[0]?.trim() || "unknown";
    if (!limit(ip))
      return answer(429, "That's a lot of messages at once. Try again in a few minutes.");
    const token = data["cf-turnstile-response"] ?? data["token"] ?? "";
    if (!(await deps.spam.verify(token, ip === "unknown" ? undefined : ip)))
      return answer(403, "The spam check didn't pass. Try again.");
    const { name, email, message } = parsed.data;
    try {
      await deps.mailer.send({
        to: deps.config.CONTACT_TO ?? "mark@localhost",
        from: deps.config.CONTACT_FROM ?? "site@localhost",
        replyTo: email,
        subject: `Site message from ${name}`,
        text: `${message}\n\nFrom: ${name} <${email}>\nPage: ${back}`,
      });
    } catch {
      return answer(502, "I couldn't send that just now.");
    }
    return answer(200);
  });
};

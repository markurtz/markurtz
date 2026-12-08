// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The API: three routes behind the security headers and a CORS rule that admits only the site
 * (N-147, N-150). The drivers and content come in from outside, so tests build the app with fakes.
 *
 * @module
 */

import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import type { Config } from "./config.ts";
import type { Content } from "./content.ts";
import type { Mailer } from "./email.ts";
import { contact } from "./routes/contact.ts";
import { health } from "./routes/health.ts";
import { oembed } from "./routes/oembed.ts";
import type { SpamCheck } from "./spam.ts";

/** What the app needs. */
export interface Deps {
  readonly config: Config;
  readonly content: Content;
  readonly mailer: Mailer;
  readonly spam: SpamCheck;
  readonly limit?: (key: string) => boolean;
}

/** Builds the app. */
export const createApp = (deps: Deps): Hono => {
  const app = new Hono();
  app.use(
    secureHeaders({
      strictTransportSecurity: "max-age=63072000; includeSubDomains; preload",
      xContentTypeOptions: "nosniff",
      referrerPolicy: "strict-origin-when-cross-origin",
      xFrameOptions: "DENY",
      crossOriginResourcePolicy: "cross-origin",
      contentSecurityPolicy: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    }),
  );
  app.use(
    "/contact",
    cors({
      origin: deps.config.SITE_ORIGIN,
      allowMethods: ["POST"],
      allowHeaders: ["content-type", "accept"],
      maxAge: 86400,
    }),
  );
  app.use("/oembed", cors({ origin: "*", allowMethods: ["GET"] }));
  app.route("/health", health());
  app.route("/contact", contact(deps.limit ? { ...deps, limit: deps.limit } : deps));
  app.route("/oembed", oembed(deps));
  app.notFound((c) => c.json({ error: "Not found." }, 404));
  app.onError((error, c) => {
    console.error(error);
    return c.json({ error: "Something went wrong." }, 500);
  });
  return app;
};

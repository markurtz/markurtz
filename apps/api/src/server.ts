// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Starts the API on $PORT (Cloud Run sets it): reads the settings and content once, picks the
 * drivers, and serves.
 *
 * @module
 */

import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { readConfig } from "./config.ts";
import { readContent } from "./content.ts";
import { mailerFor } from "./email.ts";
import { spamFor } from "./spam.ts";

const config = readConfig();
const app = createApp({
  config,
  content: readContent(config.CONTENT_DIR),
  mailer: mailerFor(config),
  spam: spamFor(config),
});
const server = serve({ fetch: app.fetch, port: config.PORT }, (info) =>
  console.log(`API listening on :${info.port}`),
);
// Cloud Run sends SIGTERM before it stops an instance.
process.on("SIGTERM", () => server.close(() => process.exit(0)));

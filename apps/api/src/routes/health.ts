// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `GET /health`: answers 200 while the service runs, for Cloud Run and the deploy check (N-099).
 *
 * @module
 */

import { Hono } from "hono";

/** The health route. */
export const health = (): Hono => new Hono().get("/", (c) => c.json({ ok: true }));

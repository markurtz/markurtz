// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// `manage` as a person starts it, for the end-to-end tests: on a free port, with the address it
// prints.
import { type ChildProcess, spawn } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";

const MANAGE = join(import.meta.dirname, "../../bin/manage");

/** A started Site manager: the site at `site`, the way in at `start`, the media window at `window`. */
export interface Launched {
  readonly app: ChildProcess;
  readonly site: string;
  readonly start: string;
  readonly window: string;
}

/** A port nothing is listening on. */
export const freePort = (): Promise<number> =>
  new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => done(port));
    });
  });

/** What the test runner sets for its own modules, which a person's shell doesn't. */
const RUNNER_ENV = new Set(["NODE_ENV", "MODE", "DEV", "PROD", "SSR", "BASE_URL", "TEST"]);

/** Starts `manage` and gives the addresses it opens, key and all, once it prints them. */
export const launch = async (given: NodeJS.ProcessEnv): Promise<Launched> => {
  const port = await freePort();
  // As a person's shell starts it: under the test runner's VITEST, Astro's dev server serves none
  // of the site's pages, and under its MODE=test (and NODE_ENV, DEV, PROD...) the site isn't in
  // development mode, so it sends its CSP, which turns away the dev server's styles.
  const env = Object.fromEntries(
    Object.entries(given).filter(([name]) => !name.startsWith("VITEST") && !RUNNER_ENV.has(name)),
  );
  return new Promise((done, fail) => {
    const app = spawn(MANAGE, ["--no-open", "--port", String(port)], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let said = "";
    const hear = (chunk: Buffer): void => {
      said += chunk.toString();
      const start = /http:\/\/127\.0\.0\.1:\d+\/_manage\/start\?key=\S+/.exec(said)?.[0];
      if (!start) return;
      const key = new URL(start).searchParams.get("key") ?? "";
      const site = `http://127.0.0.1:${port}`;
      done({ app, site, start, window: `${site}/_manage/?key=${key}` });
    };
    app.stdout.on("data", hear);
    app.stderr.on("data", hear);
    app.once("exit", (code) => fail(new Error(`manage stopped (${code}): ${said}`)));
  });
};

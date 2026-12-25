// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The whole portal on this machine, as it runs on Cloudflare: the client Worker and the site's
// Worker in the real Workers runtime, with the routes, bucket, KV namespace and rate limiter they
// have there, all local and gone when it closes. The site is a build in a folder.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { importSecret, newLinkId, signToken } from "@markurtz/media-contract/token";
import { createTestHarness, experimental_readRawConfig, type TestHarness } from "wrangler";
import type { Env } from "../../apps/api/src/index";

/** The local signing secret: for tests only. */
const SECRET = "test-secret-test-secret-test-secret-0123";
/** The client Worker's folder, apps/api/, wherever the tests run from. */
const API_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../apps/api");
/** The date both Workers run as of, from the client Worker's config. */
const CONFIG = resolve(API_DIR, "wrangler.jsonc");

export interface Portal {
  /** Where it answers, with no path. */
  readonly url: URL;
  /** The client Worker's real bucket, KV namespace and limiter, to put test files in. */
  readonly env: Env;
  readonly harness: TestHarness;
  /** Mints a client link to a gallery: its id, its token, and the address a client opens. */
  link(gallery: string, download: boolean): Promise<{ id: string; token: string; href: string }>;
}

/**
 * Starts the portal.
 *
 * @param site The folder of the built site.
 */
export const startPortal = async (site: string): Promise<Portal> => {
  const { env: _, $schema: __, ...api } = experimental_readRawConfig({ config: CONFIG }).rawConfig;
  const harness = createTestHarness({
    workers: [
      {
        config: {
          name: "markurtz-site",
          compatibility_date: api.compatibility_date as string,
          assets: {
            directory: resolve(site),
            html_handling: "auto-trailing-slash",
            not_found_handling: "404-page",
          },
        },
      },
      {
        config: {
          ...api,
          main: resolve(API_DIR, api.main as string),
          vars: { SIGNING_SECRET: SECRET },
          routes: ["localhost/clients/api/*", "localhost/s/*"].flatMap((pattern) => [
            pattern,
            pattern.replace("localhost", "127.0.0.1"),
          ]),
        },
      },
    ],
  });
  const { url } = await harness.listen();
  const env = await harness.getWorker<Env>(api.name as string).getEnv();
  const key = await importSecret(SECRET);
  return {
    url,
    env,
    harness,
    async link(gallery, download) {
      const id = newLinkId();
      const token = await signToken(
        { id, gallery, kind: "client", download, shareOne: true, shareSets: true },
        key,
      );
      return { id, token, href: new URL(`/studio/clients/#${token}`, url).href };
    },
  };
};

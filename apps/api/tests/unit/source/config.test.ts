// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The client Worker's config. Its KV bindings: each environment names its own real namespace, the
// ids OpenTofu made (infra/clients.tf, output links_namespace_ids). A placeholder would deploy a
// Worker that can't read or write a link, and production deploys the release tag's own config.
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { experimental_readRawConfig, unstable_readConfig } from "wrangler";

interface Kv {
  readonly binding: string;
  readonly id: string;
}

const FILE = resolve(import.meta.dirname, "../../../wrangler.jsonc");

const raw = experimental_readRawConfig({ config: FILE }).rawConfig as {
  kv_namespaces?: Kv[];
  env?: { dev?: { kv_namespaces?: Kv[] } };
  observability?: { enabled?: boolean; logs?: { enabled?: boolean; invocation_logs?: boolean } };
};

const ids = {
  production: raw.kv_namespaces?.find((kv) => kv.binding === "LINKS")?.id,
  dev: raw.env?.dev?.kv_namespaces?.find((kv) => kv.binding === "LINKS")?.id,
};

describe("the client Worker's KV namespaces", { tags: ["smoke"] }, () => {
  test("are real namespace ids, one per environment", () => {
    for (const id of Object.values(ids)) {
      expect(id).toMatch(/^[0-9a-f]{32}$/);
      expect(id).not.toMatch(/^0+$/);
    }
    expect(ids.production).not.toBe(ids.dev);
  });
});

/** The config a deploy to each environment sends: what the file says, with what dev takes over. */
const deployed = {
  production: unstable_readConfig({ config: FILE }),
  dev: unstable_readConfig({ config: FILE, env: "dev" }),
};

describe.each(Object.entries(deployed))(
  "the client Worker in %s",
  { tags: ["smoke"] },
  (_, config) => {
    // Every log entry carries its request's whole address, and a share's address is its token.
    test("keeps no logs", () => {
      expect(raw.observability?.enabled).toBe(false);
      expect(config.observability).toEqual({
        enabled: false,
        logs: { enabled: false, invocation_logs: false },
      });
    });

    // Either address would answer outside markurtz.com, where the site's headers don't reach.
    test("has no workers.dev address and no preview addresses", () => {
      expect(config.workers_dev).toBe(false);
      expect(config.preview_urls).toBe(false);
    });

    test("has both rate limiters", () => {
      expect(config.ratelimits.map((limit) => limit.name).toSorted()).toEqual([
        "LIMITER",
        "LINK_LIMITER",
      ]);
    });
  },
);

describe("the client Worker's rate limiters", { tags: ["smoke"] }, () => {
  // A namespace two limiters share is one count: dev's refusals would hold production back.
  test("each count in a namespace of their own", () => {
    const spaces = Object.values(deployed).flatMap((config) =>
      config.ratelimits.map((limit) => limit.namespace_id),
    );
    expect(spaces).toHaveLength(4);
    expect(new Set(spaces).size).toBe(4);
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The client Worker's KV bindings: each environment names its own real namespace, the ids OpenTofu
// made (infra/clients.tf, output links_namespace_ids). A placeholder would deploy a Worker that
// can't read or write a link, and production deploys the release tag's own config.
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { experimental_readRawConfig } from "wrangler";

interface Kv {
  readonly binding: string;
  readonly id: string;
}

const raw = experimental_readRawConfig({
  config: resolve(import.meta.dirname, "../../wrangler.jsonc"),
}).rawConfig as { kv_namespaces?: Kv[]; env?: { dev?: { kv_namespaces?: Kv[] } } };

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

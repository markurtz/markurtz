// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The client Worker's config. Its KV bindings: each environment names its own real namespace, the
// ids OpenTofu made (infra/clients.tf, output links_namespace_ids). A placeholder would deploy a
// Worker that can't read or write a link, and production deploys the release tag's own config.
// What the config and the account's OpenTofu files (infra/) both name is compared here: the
// Workers, their buckets, their KV namespaces and the paths the client Worker answers.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { HSTS } from "@markurtz/media-contract/headers";
import { describe, expect, test } from "vitest";
import { experimental_readRawConfig, unstable_readConfig } from "wrangler";
import { call, makeEnv } from "../../helpers/fakes";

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

/** One of the account's OpenTofu files, as text. */
const infra = (file: string): string =>
  readFileSync(resolve(import.meta.dirname, "../../../../../infra", file), "utf8");

/** Every `name = "text"` in one `{ … }` of an OpenTofu file. */
const fields = (block: string): Record<string, string> =>
  Object.fromEntries(
    [...block.matchAll(/(\w+)\s*=\s*"([^"]*)"/g)].map(([, key, value]) => [key, value]),
  );

/** A local map of environments in an OpenTofu file: each environment's fields. */
const envsOf = (text: string, local: string): Record<string, Record<string, string>> => {
  const body = new RegExp(String.raw`\n  ${local} = \{\n([\s\S]*?)\n  \}`).exec(text)?.[1] ?? "";
  return Object.fromEntries(
    [...body.matchAll(/^\s*(\w+)\s*=\s*\{([^}]*)\}/gm)].map(([, env, block]) => [
      env,
      fields(block ?? ""),
    ]),
  );
};

const ENVS = ["production", "dev"] as const;
const clients = envsOf(infra("clients.tf"), "client_envs");
const sites = envsOf(infra("site.tf"), "site_envs");
/** The site Worker's own config, which the client Worker binds by name. */
const site = {
  production: unstable_readConfig({ config: resolve(FILE, "../../web/wrangler.jsonc") }),
  dev: unstable_readConfig({ config: resolve(FILE, "../../web/wrangler.jsonc"), env: "dev" }),
};

describe("the Workers' config and the account's files", { tags: ["smoke"] }, () => {
  test("the account's files name both environments, each in full", () => {
    expect(Object.keys(clients).toSorted()).toEqual(ENVS.toSorted());
    expect(Object.keys(sites).toSorted()).toEqual(ENVS.toSorted());
    for (const env of ENVS) {
      expect(Object.keys(clients[env] ?? {}).toSorted()).toEqual(["bucket", "host", "worker"]);
      expect(Object.keys(sites[env] ?? {}).toSorted()).toEqual(["host", "worker"]);
    }
  });

  test.each(ENVS)("%s: the client Worker is the one the account gives its routes", (env) => {
    expect(deployed[env].name).toBe(clients[env]?.["worker"]);
  });

  test.each(ENVS)("%s: its bucket is the one the account keeps private", (env) => {
    expect(deployed[env].r2_buckets).toEqual([
      expect.objectContaining({ binding: "PHOTOS", bucket_name: clients[env]?.["bucket"] }),
    ]);
    // The same bucket is the one imported, so the state and the Worker hold one bucket.
    expect(infra("imports.tf")).toContain(
      `to = cloudflare_r2_bucket.clients["${env}"]\n  id = "\${var.account_id}/${clients[env]?.["bucket"]}/default"`,
    );
  });

  test.each(ENVS)("%s: its KV namespace is the one the account owns", (env) => {
    // imports.tf takes each namespace over by its id; a typo in either file binds the Worker to
    // a namespace OpenTofu doesn't own, and every link fails with all else passing.
    const owned = /for_each = \{([^}]*)\}\n\s*to\s*=\s*cloudflare_workers_kv_namespace\.links/.exec(
      infra("imports.tf"),
    )?.[1];
    expect(Object.keys(fields(owned ?? "")).toSorted()).toEqual(ENVS.toSorted());
    expect(ids[env]).toBe(fields(owned ?? "")[env]);
  });

  test.each(ENVS)("%s: the site it hands pages to is the site on its own host", (env) => {
    expect(site[env].name).toBe(sites[env]?.["worker"]);
    expect(deployed[env].services).toEqual([
      expect.objectContaining({ binding: "SITE", service: sites[env]?.["worker"] }),
    ]);
    expect(clients[env]?.["host"]).toBe(sites[env]?.["host"]);
  });

  test("the paths the account routes to the client Worker are the ones it answers", async () => {
    const paths = /client_paths = \[([^\]]*)\]/.exec(infra("clients.tf"))?.[1] ?? "";
    const routed = [...paths.matchAll(/"([^"]*)"/g)].map(([, path]) => path);
    expect(routed).toEqual(["clients/api/*", "s/*"]);
    const env = makeEnv();
    // Under each routed path the Worker has an answer of its own; anywhere else, only "Not found".
    const session = await call(env, "/clients/api/session", { method: "POST" });
    expect(session.status).toBe(403);
    expect((await call(env, "/s/")).status).toBe(302);
    for (const path of ["/", "/clients/", "/clients/apis/session", "/studio/"]) {
      // oxlint-disable-next-line no-await-in-loop -- one at a time
      const other = await call(env, path, { method: path === "/" ? "GET" : "POST" });
      expect([path, other.status]).toEqual([path, 404]);
    }
  });

  test("each zone's own HSTS setting says what the Worker and the site send", () => {
    const zone = infra("security.tf");
    const age = /max_age\s*=\s*(\d+)/.exec(zone)?.[1];
    expect(/include_subdomains\s*=\s*(\w+)/.exec(zone)?.[1]).toBe("true");
    expect(/preload\s*=\s*(\w+)/.exec(zone)?.[1]).toBe("false");
    expect(HSTS).toBe(`max-age=${age}; includeSubDomains`);
  });
});

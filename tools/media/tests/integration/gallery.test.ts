// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Revoking a link through the real wrangler, on a KV namespace kept in a temp folder: wrangler has
// its own rules about what it will write, which a stand-in can't show.
import { execFileSync } from "node:child_process";
import { describe, expect, test } from "vitest";
import { newLinkId } from "@markurtz/media-contract/token";
import { tempDir } from "../../../../tests/helpers/fs";
import { revokeLink, targetFromEnv } from "../../src/gallery";
import { localStorage } from "../../src/storage";

describe("media:gallery", { tags: ["regression"] }, () => {
  test("a revoked link is on the list the Worker reads", () => {
    const dir = tempDir();
    const kv = (args: readonly string[]): string =>
      execFileSync(
        "pnpm",
        [
          "--dir",
          "apps/api",
          "exec",
          "wrangler",
          "kv",
          "key",
          ...args,
          "--binding",
          "LINKS",
          "--local",
          "--persist-to",
          dir,
          "--env",
          "",
        ],
        { encoding: "utf8", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } },
      );
    const env = { CLIENT_SIGNING_SECRET: "test-secret-test-secret-test-secret-0123" };
    const t = targetFromEnv(false, env, localStorage(dir), kv);
    const id = newLinkId();
    revokeLink(t, id);
    const listed = JSON.parse(kv(["list", "--prefix", "revoked:"])) as { name: string }[];
    expect(listed.map((k) => k.name)).toEqual([`revoked:${id}`]);
  }, 60_000);
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The client links' KV through the real wrangler, on a namespace kept in a temp folder: wrangler
// has its own rules about what it writes and prints, which the local KV file stands in for.
import { execFileSync } from "node:child_process";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { newLinkId } from "@markurtz/media-contract/token";
import { tempDir } from "@markurtz/testing/fs";
import { clientFromEnv } from "../../src/shared/client.ts";

/**
 * Puts a pnpm first on the path that runs the real one, with wrangler's `--remote` made a
 * namespace in this folder: the one thing about the command that a test can't leave as it is.
 */
const onThisMachine = (dir: string): void => {
  const bin = tempDir();
  const pnpm = execFileSync("sh", ["-c", "command -v pnpm"], { encoding: "utf8" }).trim();
  writeFileSync(
    join(bin, "pnpm"),
    `#!/bin/sh
for a in "$@"; do
  shift
  if [ "$a" = --remote ]; then set -- "$@" --local --persist-to "${dir}"; else set -- "$@" "$a"; fi
done
exec "${pnpm}" "$@"
`,
  );
  chmodSync(join(bin, "pnpm"), 0o755);
  vi.stubEnv("PATH", `${bin}:${process.env["PATH"] ?? ""}`);
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the client links' KV", { tags: ["regression"] }, () => {
  test("a revoked link is on the list the Worker reads, and the local KV answers the same", async () => {
    onThisMachine(tempDir());
    const real = clientFromEnv(false, {
      MANAGE_DRIVER: "r2",
      R2_ACCOUNT_ID: "x",
      R2_ACCESS_KEY_ID: "x",
      R2_SECRET_ACCESS_KEY: "x",
      R2_CLIENT_BUCKET: "x",
      CLIENT_SIGNING_SECRET: "x",
    }).kv;
    const local = clientFromEnv(false, { MANAGE_CLIENT_DIR: tempDir() }).kv;
    const id = newLinkId();
    /* oxlint-disable no-await-in-loop -- one after the other */
    for (const kv of [real, local]) {
      await kv(["put", `revoked:${id}`, "1"]);
      const listed = JSON.parse(await kv(["list", "--prefix", "revoked:"])) as { name: string }[];
      expect(listed.map((k) => k.name)).toEqual([`revoked:${id}`]);
      expect((await kv(["get", `revoked:${id}`])).trim()).toBe("1");
      // With no prefix, every key is listed; with another's, none.
      const all = JSON.parse(await kv(["list"])) as { name: string }[];
      expect(all.map((k) => k.name)).toEqual([`revoked:${id}`]);
      expect(JSON.parse(await kv(["list", "--prefix", "share:"]))).toEqual([]);
    }
    /* oxlint-enable no-await-in-loop */
    expect((await real(["get", "revoked:none"])).trim()).toBe(await local(["get", "revoked:none"]));
  }, 60_000);
});

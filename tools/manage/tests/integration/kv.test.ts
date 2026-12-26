// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The client links' KV through the real wrangler, on a namespace kept in a temp folder: wrangler
// has its own rules about what it writes and prints, which the local KV file stands in for.
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { newLinkId } from "@markurtz/media-contract/token";
import { tempDir } from "@markurtz/testing/fs";
import { fileKv, wranglerKv } from "../../src/shared/client.ts";

describe("the client links' KV", { tags: ["regression"] }, () => {
  test("a revoked link is on the list the Worker reads, and the local KV answers the same", async () => {
    const real = wranglerKv(false, ["--local", "--persist-to", tempDir()]);
    const local = fileKv(join(tempDir(), "kv.json"));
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
    expect((await real(["get", "revoked:none"])).trim()).toBe(local(["get", "revoked:none"]));
  }, 60_000);
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Client galleries end to end, through bin/media as Mark runs it, against the dev bucket, KV
// namespace and client Worker only: send a sample gallery, open its link on dev.markurtz.com,
// revoke the link, see the Worker refuse it, then remove the gallery. Run by hand before a
// release, with MEDIA_E2E=1 and the dev keys in .env (`mise run test --block media --e2e`). It
// never runs in CI or on the production bucket: galleries refuse CI, and every command here
// passes --dev.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { clientFromEnv } from "../../src/shared/client.ts";
import { photo, scratch } from "../helpers/media.ts";
import { siteCopy } from "../helpers/site.ts";

const BIN = resolve("tools/media/bin/media");
/** How long the Worker may keep a revoked link working: its KV reads are cached for a minute. */
const REVOKE_WAIT_MS = 120_000;
const POLL_MS = 5_000;

/** Runs bin/media on the dev bucket, failing the test when the command does. */
const media = (site: string, cwd: string, ...words: string[]): string => {
  const r = spawnSync(BIN, [...words, "--dev", "--yes"], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, MEDIA_DRIVER: "r2", MEDIA_SITE: site },
  });
  if (r.status !== 0) throw new Error(`media ${words.join(" ")} failed:\n${r.stderr}`);
  return r.stdout;
};

/** Opens a client link the way the client page does, giving the Worker's status. */
const open = async (link: string): Promise<number> => {
  const url = new URL(link);
  const res = await fetch(new URL("/clients/api/session", url.origin), {
    method: "POST",
    headers: { authorization: `Bearer ${url.hash.slice(1)}` },
  });
  return res.status;
};

describe("client galleries on dev", { tags: ["regression", "on_weekly"] }, () => {
  test("a sample gallery's link opens, stops once revoked, and the gallery is removed", async () => {
    // The bucket the commands used: the dev one, whatever MEDIA_DRIVER this shell has.
    const client = clientFromEnv(true, { ...process.env, MEDIA_DRIVER: "r2" });
    expect(client.dev).toBe(true);
    const id = `e2e-${Date.now().toString(36)}`;
    const path = `studio/clients/${id}`;
    const site = siteCopy();
    const folder = join(scratch(), id);
    mkdirSync(folder);
    await photo(folder, "a1.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 15:00:00" });
    await photo(
      folder,
      "a2.jpg",
      { "ExifIFD:DateTimeOriginal": "2026:06:14 19:00:00" },
      { color: "#4f3b1d" },
    );
    try {
      media(site, folder, "sync", ".", "--to", "gallery", id);
      const made = JSON.parse(
        media(site, folder, "catalog", "link", path, "--expires", "1", "--json"),
      );
      const { id: link, url } = made as { id: string; url: string };
      expect(await open(url)).toBe(200);

      media(site, folder, "catalog", "revoke", link);
      const deadline = Date.now() + REVOKE_WAIT_MS;
      let status = await open(url);
      while (status === 200 && Date.now() < deadline) {
        // oxlint-disable-next-line no-await-in-loop -- polls until the cached read expires
        await new Promise((done) => setTimeout(done, POLL_MS));
        // oxlint-disable-next-line no-await-in-loop -- one request per poll
        status = await open(url);
      }
      expect(status).not.toBe(200);
    } finally {
      media(site, folder, "catalog", "remove", path);
    }
    expect(await client.storage.list(`galleries/${id}/`)).toEqual([]);
  }, 300_000);
});

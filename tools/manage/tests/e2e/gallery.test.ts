// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Client galleries end to end, through the app's jobs, against the dev bucket, KV namespace and
// client Worker only: send a sample gallery, open its link on dev.markurtz.com, revoke the link,
// see the Worker refuse it, then remove the gallery. Run by hand before a release, with
// MANAGE_E2E=1 and the dev keys in .env (`mise run test --block manage --e2e`). It never runs in CI
// or on the production bucket: galleries refuse CI, and every job here runs with dev.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { linkGallery, revokeLink } from "../../src/catalog/links.ts";
import { removeItem } from "../../src/catalog/remove.ts";
import { clientFromEnv } from "../../src/shared/client.ts";
import { photo, scratch } from "../helpers/media.ts";
import { siteCopy } from "../helpers/site.ts";
import { syncNow, tickAll } from "../helpers/sync.ts";

/** How long the Worker may keep a revoked link working: its KV reads are cached for a minute. */
const REVOKE_WAIT_MS = 120_000;
const POLL_MS = 5_000;
const DEV = { dev: true } as const;

/** Opens a client link the way the client page does, giving the Worker's status. */
const open = async (link: string): Promise<number> => {
  const url = new URL(link);
  const res = await fetch(new URL("/clients/api/session", url.origin), {
    method: "POST",
    headers: { authorization: `Bearer ${url.hash.slice(1)}` },
  });
  return res.status;
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("client galleries on dev", { tags: ["regression", "on_weekly"] }, () => {
  test("a sample gallery's link opens, stops once revoked, and the gallery is removed", async () => {
    vi.stubEnv("MANAGE_DRIVER", "r2");
    const client = clientFromEnv(true);
    expect(client.dev).toBe(true);
    const id = `e2e-${Date.now().toString(36)}`;
    const path = `studio/clients/${id}`;
    vi.stubEnv("MANAGE_SITE", siteCopy());
    const folder = join(scratch(), id);
    mkdirSync(folder);
    await photo(folder, "a1.jpg", { "ExifIFD:DateTimeOriginal": "2026:06:14 15:00:00" });
    await photo(
      folder,
      "a2.jpg",
      { "ExifIFD:DateTimeOriginal": "2026:06:14 19:00:00" },
      { color: "#4f3b1d" },
    );
    // Only ticked files go up.
    tickAll(path, folder);
    try {
      await syncNow([folder], { to: path }, DEV);
      const { id: link, url } = await linkGallery(path, { days: 1 }, DEV);
      expect(await open(url as string)).toBe(200);

      await revokeLink(link, DEV);
      const deadline = Date.now() + REVOKE_WAIT_MS;
      let status = await open(url as string);
      while (status === 200 && Date.now() < deadline) {
        // oxlint-disable-next-line no-await-in-loop -- polls until the cached read expires
        await new Promise((done) => setTimeout(done, POLL_MS));
        // oxlint-disable-next-line no-await-in-loop -- one request per poll
        status = await open(url as string);
      }
      expect(status).not.toBe(200);
      await removeItem(path, { ...DEV, confirm: [path] });
      expect(await client.storage.list(`galleries/${id}/`)).toEqual([]);
    } finally {
      // What a step that failed left there, so the failure shown is its own.
      const left = await client.storage.list(`galleries/${id}/`);
      await Promise.all(left.map((key) => client.storage.delete(key)));
    }
  }, 300_000);
});

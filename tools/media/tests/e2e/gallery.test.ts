// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The gallery tool end to end, against the dev bucket, KV namespace and client Worker only: make a
// sample gallery, open its link on dev.markurtz.com, revoke the link, see the Worker refuse it, then
// remove the gallery. Run by hand before a release, with MEDIA_E2E=1 and the dev keys in .env
// (`mise run media:test --e2e`). It never runs in CI or on the production bucket: the gallery tool
// refuses CI, and this only builds the dev target.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { importSecret, verifyToken } from "@markurtz/media-contract/token";
import { tempDir } from "../../../../tests/helpers/fs";
import { makeGallery, mint, removeGallery, revokeLink, targetFromEnv } from "../../src/gallery";
import { photo } from "../helpers/photos";

/** How long the Worker may keep a revoked link working: its KV reads are cached for a minute. */
const REVOKE_WAIT_MS = 120_000;
const POLL_MS = 5_000;

/** Opens a client link the way the client page does, giving the Worker's status. */
const open = async (link: string): Promise<number> => {
  const url = new URL(link);
  const token = url.hash.slice(1);
  const res = await fetch(new URL("/clients/api/session", url.origin), {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  return res.status;
};

describe("media:gallery on dev", { tags: ["regression", "on_weekly"] }, () => {
  test("a sample gallery's link opens, stops once revoked, and the gallery is removed", async () => {
    const t = targetFromEnv(true);
    expect(t.dev).toBe(true);
    const id = `e2e-${Date.now().toString(36)}`;
    const folder = join(tempDir(), id);
    mkdirSync(folder);
    await photo(folder, "a1.jpg", { time: "2026:06:14 15:00:00" }, 800);
    await photo(folder, "a2.jpg", { time: "2026:06:14 19:00:00" }, 800);
    writeFileSync(
      join(folder, "gallery.yaml"),
      `id: ${id}\ntitle: End-to-end sample\ndate: 2026-06-14\nparts:\n  - title: Sample\n    from: a1.jpg\n`,
    );
    try {
      await makeGallery(t, folder);
      const link = await mint(t, id, { download: false, days: 1 });
      expect(await open(link)).toBe(200);

      const claims = await verifyToken(new URL(link).hash.slice(1), await importSecret(t.secret));
      if (!claims) throw new Error("The minted link doesn't verify with the dev secret");
      revokeLink(t, claims.id);
      const deadline = Date.now() + REVOKE_WAIT_MS;
      let status = await open(link);
      while (status === 200 && Date.now() < deadline) {
        // oxlint-disable-next-line no-await-in-loop -- polls until the cached read expires
        await new Promise((done) => setTimeout(done, POLL_MS));
        // oxlint-disable-next-line no-await-in-loop -- one request per poll
        status = await open(link);
      }
      expect(status).not.toBe(200);
    } finally {
      await removeGallery(t, id);
    }
    expect(await t.storage.list(`galleries/${id}/`)).toEqual([]);
  }, 300_000);
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What the Worker keeps about links in KV: the revoked list, and shares as records that stop
// opening once deleted and are listed over as many pages as KV gives.
import { newLinkId } from "@markurtz/media-contract/token";
import { describe, expect, test, vi } from "vitest";
import { deleteShare, listShares, liveRecord, putShare, READ_TTL, revoke } from "../../src/links";
import { fakeKv } from "../helpers/fakes";

const PARENT = newLinkId();
const NOW = Date.parse("2026-06-30T12:00:00Z");
const at = (minutes: number): string => new Date(NOW + minutes * 60_000).toISOString();
const put = (kv: KVNamespace, id: string, made: string) =>
  putShare(kv, PARENT, id, { photos: null, download: false, made }, ["p1", "p2", "p3", "p4"]);
const share = (id: string) =>
  ({ id, gallery: "sample", kind: "share", download: false, parent: PARENT }) as const;

describe("liveRecord", { tags: ["sanity"] }, () => {
  test("a share is live while it has a record and neither it nor its client link is revoked", async () => {
    const kv = fakeKv();
    const [a, b] = [newLinkId(), newLinkId()];
    await put(kv, a, at(0));
    expect((await liveRecord(kv, share(a))).live).toBe(true);
    expect((await liveRecord(kv, share(b))).live).toBe(false);
    await revoke(kv, a);
    expect((await liveRecord(kv, share(a))).live).toBe(false);
  });
});

describe("listShares", { tags: ["sanity"] }, () => {
  test("gives every live share over several pages, newest first, with three photos each", async () => {
    const kv = fakeKv();
    const ids = Array.from({ length: 45 }, (_, i) => `share-${String(i).padStart(10, "0")}`);
    for (const [i, id] of ids.entries())
      // oxlint-disable-next-line no-await-in-loop -- in order, oldest first
      await put(kv, id, at(i - 100));
    const { live, recent, today } = await listShares(kv, PARENT, NOW);
    expect(live.map((s) => s.id)).toEqual(ids.toReversed());
    expect(live[0]?.f).toEqual(["p1", "p2", "p3"]);
    // The last hour holds the ones made from minute -59 on; none was made after minute -56.
    expect(recent).toBe(4);
    expect(today).toBe(45);
  });

  test("skips a key with no summary", async () => {
    const kv = fakeKv();
    await kv.put(`share:${PARENT}:x`, "{}");
    expect(await listShares(kv, PARENT, NOW)).toEqual({ live: [], recent: 0, today: 0 });
  });
});

describe("deleteShare", { tags: ["sanity"] }, () => {
  test("a deleted share never opens again, leaves the list, and counts for the hour and day it was made in", async () => {
    const kv = fakeKv();
    const old = newLinkId();
    await put(kv, old, at(-120));
    expect(await deleteShare(kv, PARENT, old, NOW)).toBe(true);
    expect((await liveRecord(kv, share(old))).live).toBe(false);
    expect(await listShares(kv, PARENT, NOW)).toEqual({ live: [], recent: 0, today: 1 });
    const id = newLinkId();
    await put(kv, id, at(-30));
    expect(await deleteShare(kv, PARENT, id, NOW)).toBe(true);
    expect(await listShares(kv, PARENT, NOW)).toEqual({ live: [], recent: 1, today: 2 });
    expect(await listShares(kv, PARENT, NOW + 31 * 60_000)).toEqual({
      live: [],
      recent: 0,
      today: 2,
    });
    // Deleting it again finds it gone, and writes nothing.
    const write = vi.spyOn(kv, "put");
    expect(await deleteShare(kv, PARENT, id, NOW + 2 * READ_TTL * 1000)).toBe(true);
    expect(write).not.toHaveBeenCalled();
  });

  test("a repeat while KV still reads the share as live writes nothing for a minute", async () => {
    const kv = fakeKv();
    const id = newLinkId();
    await put(kv, id, at(0));
    const live = kv.data.get(`share:${PARENT}:${id}`);
    expect(await deleteShare(kv, PARENT, id, NOW)).toBe(true);
    // Another location's read still sees the share as it was.
    if (live) kv.data.set(`share:${PARENT}:${id}`, live);
    const write = vi.spyOn(kv, "put");
    expect(await deleteShare(kv, PARENT, id, NOW + 1000)).toBe(true);
    expect(write).not.toHaveBeenCalled();
    // A minute on, KV has caught up everywhere, so its own read decides again.
    expect(await deleteShare(kv, PARENT, id, NOW + READ_TTL * 1000)).toBe(true);
    expect(write).toHaveBeenCalledOnce();
  });

  test("another client link's share is left alone", async () => {
    const kv = fakeKv();
    const id = newLinkId();
    await put(kv, id, at(0));
    expect(await deleteShare(kv, newLinkId(), id)).toBe(false);
    expect((await liveRecord(kv, share(id))).live).toBe(true);
  });
});

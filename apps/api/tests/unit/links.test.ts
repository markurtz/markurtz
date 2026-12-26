// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What the Worker keeps about links in KV: the revoked list, and shares as records that stop
// opening once deleted and are listed over as many pages as KV gives.
import { newLinkId } from "@markurtz/media-contract/token";
import { describe, expect, test, vi } from "vitest";
import { deleteShare, listShares, liveRecord, noteOpened, putShare } from "../../src/links";
import { DAY_S } from "@markurtz/media-contract/limits";
import { fakeKv, revoke } from "../helpers/fakes";

const PARENT = newLinkId();
const NOW = Date.parse("2026-06-30T12:00:00Z");
const at = (minutes: number): string => new Date(NOW + minutes * 60_000).toISOString();
const put = (kv: KVNamespace, id: string, made: string) =>
  putShare(kv, PARENT, id, { photos: null, download: false, made }, ["p1", "p2", "p3", "p4"]);
const share = (id: string) =>
  ({ id, gallery: "sample", kind: "share", download: false, parent: PARENT }) as const;

/** How long a location may answer a read from its cache: KV's minimum, a minute. */
const MINUTE_MS = 60_000;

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

  test("gives a live share its record, and a client link none", async () => {
    const kv = fakeKv();
    const id = newLinkId();
    await put(kv, id, at(0));
    expect(await liveRecord(kv, share(id))).toEqual({
      live: true,
      record: { photos: null, download: false, made: at(0) },
    });
    const client = { id: PARENT, gallery: "sample", kind: "client", download: true } as const;
    expect(await liveRecord(kv, client)).toEqual({ live: true, record: null });
    // A client link reads its own mark only: one key, never a share's record.
    const read = vi.spyOn(kv, "get");
    await liveRecord(kv, client);
    expect(read.mock.calls.map(([key]) => key)).toEqual([`revoked:${PARENT}`]);
  });

  test("a revoked client link stops itself and every share made from it", async () => {
    const kv = fakeKv();
    const id = newLinkId();
    await put(kv, id, at(0));
    await revoke(kv, PARENT);
    expect(await liveRecord(kv, share(id))).toEqual({ live: false, record: null });
    expect(
      await liveRecord(kv, { id: PARENT, gallery: "sample", kind: "client", download: true }),
    ).toEqual({ live: false, record: null });
    // A share of another client link is untouched.
    const other = newLinkId();
    const theirs = newLinkId();
    await putShare(kv, other, theirs, { photos: null, download: false, made: at(0) }, ["p1"]);
    expect((await liveRecord(kv, { ...share(theirs), parent: other })).live).toBe(true);
  });

  test("a share deleted here stops at once, while KV still reads it as live", async () => {
    const kv = fakeKv();
    const id = newLinkId();
    await put(kv, id, at(0));
    const live = kv.data.get(`share:${PARENT}:${id}`);
    expect(await deleteShare(kv, PARENT, id, NOW)).toBe(true);
    // Another location's read still sees the share as it was.
    if (live) kv.data.set(`share:${PARENT}:${id}`, live);
    expect((await liveRecord(kv, share(id), NOW + 1000)).live).toBe(false);
    expect((await listShares(kv, PARENT, NOW + 1000)).live).toEqual([]);
    // It still counts for the hour and day it was made in.
    expect(await listShares(kv, PARENT, NOW + 1000)).toMatchObject({ recent: 1, today: 1 });
    // A minute on, KV has caught up everywhere, so its own read decides again.
    expect((await liveRecord(kv, share(id), NOW + MINUTE_MS)).live).toBe(true);
  });

  test("what one store deleted says nothing about another with the same ids", async () => {
    const [one, other] = [fakeKv(), fakeKv()];
    const id = "share-0000000000";
    await put(one, id, at(0));
    await put(other, id, at(0));
    expect(await deleteShare(one, PARENT, id, NOW)).toBe(true);
    expect((await liveRecord(other, share(id), NOW)).live).toBe(true);
    expect((await listShares(other, PARENT, NOW)).live.map((s) => s.id)).toEqual([id]);
    // The other store's share is deleted by a write of its own, not taken as gone already.
    const write = vi.spyOn(other, "put");
    expect(await deleteShare(other, PARENT, id, NOW)).toBe(true);
    expect(write).toHaveBeenCalledOnce();
  });
});

describe("noteOpened", { tags: ["sanity"] }, () => {
  test("keeps the day only, one write a day, for about 13 months", async () => {
    const kv = fakeKv();
    const id = newLinkId();
    const write = vi.spyOn(kv, "put");
    await noteOpened(kv, id, "2026-06-30");
    await noteOpened(kv, id, "2026-06-30");
    expect(write.mock.calls).toEqual([
      [`seen:${id}`, "2026-06-30", { metadata: { t: "2026-06-30" }, expirationTtl: 400 * DAY_S }],
    ]);
    await noteOpened(kv, id, "2026-07-01");
    expect(write).toHaveBeenCalledTimes(2);
    expect(kv.data.get(`seen:${id}`)).toEqual({
      value: "2026-07-01",
      metadata: { t: "2026-07-01" },
      expirationTtl: 400 * DAY_S,
    });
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
    const write = vi.spyOn(kv, "put");
    expect(await deleteShare(kv, PARENT, old, NOW)).toBe(true);
    // Marked deleted, and kept a day for the day's count.
    expect(write.mock.calls[0]?.[2]).toMatchObject({
      expirationTtl: DAY_S,
      metadata: { x: at(0) },
    });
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
    write.mockClear();
    expect(await deleteShare(kv, PARENT, id, NOW + 2 * MINUTE_MS)).toBe(true);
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
    expect(await deleteShare(kv, PARENT, id, NOW + MINUTE_MS)).toBe(true);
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

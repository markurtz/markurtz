// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A client gallery's JSON files (gallery.json, its link ledger and runs) are changed only over the
// version read, so two writers never lose each other's change.
import { describe, expect, test } from "vitest";
import {
  readTaggedJson,
  updateJson,
  UPDATE_TRIES,
  writeJson,
  writeJsonIf,
} from "../../../src/shared/client.ts";
import { localStorage, type Storage } from "../../../src/storage.ts";
import { scratch } from "../../helpers/media.ts";

const KEY = "galleries/lee/links.json";

describe("guarded JSON writes", { tags: ["smoke"] }, () => {
  test("a change made from an old read is refused, and one from a fresh read goes", async () => {
    const s = localStorage(scratch());
    await writeJson(s, KEY, ["a"]);
    const read = await readTaggedJson<string[]>(s, KEY);
    expect(read.value).toEqual(["a"]);
    expect(read.tag).toBeTruthy();
    // Another writer gets in first.
    await writeJson(s, KEY, ["a", "b"]);
    expect(await writeJsonIf(s, KEY, ["a", "c"], read)).toBe(false);
    expect(await readTaggedJson(s, KEY)).toMatchObject({ value: ["a", "b"] });
    expect(await readTaggedJson(s, "galleries/none.json")).toEqual({ value: undefined });
  });

  test("an update tries again from a fresh read until it lands, and keeps both changes", async () => {
    const s = localStorage(scratch());
    await writeJson(s, KEY, ["a"]);
    let raced = 0;
    // The first two tries lose to another writer that adds its own entry just before them.
    const racing: Storage = {
      ...s,
      putIf: async (key, body, type, tag) => {
        if (raced < 2) {
          raced += 1;
          const now = (await readTaggedJson<string[]>(s, key)).value ?? [];
          await writeJson(s, key, [...now, `other-${raced}`]);
        }
        return (s.putIf as NonNullable<Storage["putIf"]>)(key, body, type, tag);
      },
    };
    const out = await updateJson<string[]>(racing, KEY, (now) => [...(now ?? []), "mine"]);
    expect(out).toEqual(["a", "other-1", "other-2", "mine"]);
    expect((await readTaggedJson<string[]>(s, KEY)).value).toEqual(out);
    // A file not there yet is made.
    expect(
      await updateJson<string[]>(s, "galleries/new.json", (now) => [...(now ?? []), "x"]),
    ).toEqual(["x"]);
  });

  test("a file that keeps changing is said so, after a few tries", async () => {
    const s = localStorage(scratch());
    let n = 0;
    const busy: Storage = { ...s, putIf: async () => false };
    await expect(
      updateJson<number>(busy, KEY, () => {
        n += 1;
        return n;
      }),
    ).rejects.toThrow(`${KEY} kept changing while it was written; try again`);
    expect(n).toBe(UPDATE_TRIES);
  });

  test("a driver that can't tell versions apart writes as it is", async () => {
    const s = localStorage(scratch());
    const { readTagged: _r, putIf: _p, ...plain } = s;
    expect(await readTaggedJson(plain, KEY)).toEqual({ value: undefined });
    expect(await updateJson<string[]>(plain, KEY, () => ["a"])).toEqual(["a"]);
    expect(await writeJsonIf(plain, KEY, ["b"], { value: ["x"] })).toBe(true);
    expect(await s.read(KEY)).toContain('"b"');
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A client gallery's JSON files (gallery.json, its link ledger and runs) are changed only over the
// version read, so two writers never lose each other's change; and where a gallery lives, by the
// environment.
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  clientFromEnv,
  LOCAL_SECRET,
  readTaggedJson,
  updateJson,
  writeJsonIf,
} from "../../../src/shared/client.ts";
import { localStorage, type Storage } from "../../../src/storage.ts";
import { scratch } from "../../helpers/media.ts";

const UPDATE_TRIES = 5;

const KEY = "galleries/lee/links.json";

/** The file as another writer leaves it. */
const put = (s: Storage, value: unknown): Promise<void> =>
  s.put(KEY, Buffer.from(JSON.stringify(value)), "application/json");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("guarded JSON writes", { tags: ["smoke"] }, () => {
  test("a change made from an old read is refused, and one from a fresh read goes", async () => {
    const s = localStorage(scratch());
    await put(s, ["a"]);
    const read = await readTaggedJson<string[]>(s, KEY);
    expect(read.value).toEqual(["a"]);
    expect(read.tag).toBeTruthy();
    // Another writer gets in first.
    await put(s, ["a", "b"]);
    expect(await writeJsonIf(s, KEY, ["a", "c"], read)).toBe(false);
    expect(await readTaggedJson(s, KEY)).toMatchObject({ value: ["a", "b"] });
    expect(await readTaggedJson(s, "galleries/none.json")).toEqual({ value: undefined });
  });

  test("an update tries again from a fresh read until it lands, and keeps both changes", async () => {
    const s = localStorage(scratch());
    await put(s, ["a"]);
    let raced = 0;
    // The first two tries lose to another writer that adds its own entry just before them.
    const racing: Storage = {
      ...s,
      putIf: async (key, body, type, tag) => {
        if (raced < 2) {
          raced += 1;
          const now = (await readTaggedJson<string[]>(s, key)).value ?? [];
          await put(s, [...now, `other-${raced}`]);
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

describe("where galleries live", { tags: ["smoke"] }, () => {
  test("locally by default, never in CI", () => {
    const bucket = scratch();
    const c = clientFromEnv(false, { MANAGE_CLIENT_DIR: bucket });
    expect(c).toMatchObject({ secret: LOCAL_SECRET, origin: "http://localhost:4321", dev: false });
    expect(clientFromEnv(false, {}).name).toMatch(/\.clients/);
    expect(() => clientFromEnv(false, { CI: "true" })).toThrow(/never in CI/);
  });

  test("the local KV answers like wrangler", () => {
    const { kv } = clientFromEnv(false, { MANAGE_CLIENT_DIR: join(scratch(), "bucket") });
    expect(kv(["get", "a"])).toBe("Value not found");
    expect(kv(["list", "--prefix", "a"])).toBe("[]");
    kv(["put", "a:1", "1"]);
    expect(kv(["get", "a:1"])).toBe("1");
    expect(JSON.parse(kv(["list", "--prefix", "a:"]) as string)).toEqual([{ name: "a:1" }]);
    // With no prefix it lists every key, not only those that start with the word "list".
    expect(JSON.parse(kv(["list"]) as string)).toEqual([{ name: "a:1" }]);
    expect(() => kv(["delete", "a"])).toThrow(/no "delete"/);
  });

  test("in R2 with the real driver: production's or dev's, each value it lacks named", async () => {
    const env = {
      MANAGE_DRIVER: "r2",
      R2_ACCOUNT_ID: "account",
      R2_ACCESS_KEY_ID: "id",
      R2_SECRET_ACCESS_KEY: "key",
      R2_CLIENT_BUCKET: "clients",
      R2_CLIENT_BUCKET_DEV: "clients-dev",
      CLIENT_SIGNING_SECRET: "live",
      CLIENT_SIGNING_SECRET_DEV: "try",
    };
    expect(clientFromEnv(false, env)).toMatchObject({
      name: "R2 (clients)",
      secret: "live",
      origin: "https://markurtz.com",
    });
    const dev = clientFromEnv(true, env);
    expect(dev).toMatchObject({
      name: "R2 (clients-dev)",
      secret: "try",
      origin: "https://dev.markurtz.com",
    });
    expect(() => clientFromEnv(false, { MANAGE_DRIVER: "r2" })).toThrow(
      "client galleries need R2_CLIENT_BUCKET in your .env",
    );

    // wrangler is asked for the right namespace, without the read-only token mise loads for infra,
    // which it would use over the sign-in on this machine.
    const bin = scratch();
    writeFileSync(
      join(bin, "pnpm"),
      `#!/bin/sh\nprintf '%s [%s]' "$*" "$CLOUDFLARE_API_TOKEN" > "${bin}/asked"\nprintf 'out'\n`,
    );
    chmodSync(join(bin, "pnpm"), 0o755);
    vi.stubEnv("PATH", `${bin}:${process.env["PATH"] ?? ""}`);
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "read-only");
    const asked = () => readFileSync(join(bin, "asked"), "utf8");
    expect(await dev.kv(["get", "revoked:a"])).toBe("out");
    expect(asked()).toMatch(
      /apps\/api exec wrangler kv key get revoked:a --binding LINKS --remote --env dev \[\]$/,
    );
    await clientFromEnv(false, env).kv(["list"]);
    expect(asked()).toMatch(/kv key list --binding LINKS --remote --env {2}\[\]$/);
  });
});

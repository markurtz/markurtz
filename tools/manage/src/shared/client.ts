// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where client galleries live: the private bucket, the signing secret their links are signed
 * with, the address the links open, and the client Worker's KV namespace (the revoked list and the
 * shares). Nothing about a client enters the repo.
 *
 * With `MANAGE_DRIVER=r2` it is the real bucket, secret and namespace (a dev job: the dev ones, which
 * only ever hold sample galleries); KV is reached through wrangler, so it needs `wrangler login`
 * once. Otherwise everything is local: the bucket is a folder (`MANAGE_CLIENT_DIR`, or
 * tools/manage/.clients), KV is a JSON file in it, links are signed with LOCAL_SECRET. The local
 * client Worker keeps its own bucket, so those links open nothing: they are for trying the app.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { localStorage, r2Storage, type Storage } from "../storage.ts";
import { writeWhole } from "./yaml.ts";
import { run } from "./program.ts";

/** Where each environment's links open. */
export const ORIGINS = {
  production: "https://markurtz.com",
  dev: "https://dev.markurtz.com",
  local: "http://localhost:4321",
} as const;

/** The secret local links are signed with: they only ever open on your own machine. */
export const LOCAL_SECRET = "local-galleries-only-never-a-real-secret";

/** The client galleries' place: bucket, secret, link address and KV. */
export interface Client {
  /** The driver's name, for messages. */
  readonly name: string;
  readonly dev: boolean;
  readonly storage: Storage;
  readonly secret: string;
  readonly origin: string;
  /** Runs a `wrangler kv key` command on the client Worker's namespace, giving its output. */
  readonly kv: (args: readonly string[]) => string | Promise<string>;
}

/** A client link as its gallery's ledger records it. */
export interface LedgerEntry {
  readonly id: string;
  readonly token: string;
  readonly download: boolean;
  /** When it was made, as an ISO time. */
  readonly made: string;
  /** When it stops working, in seconds since 1970. */
  readonly expires?: number;
  /** What it is for, in Mark's words. */
  readonly note?: string;
}

/** Where a gallery's client links are recorded, beside its photos. */
export const ledgerKey = (gallery: string): string => `galleries/${gallery}/links.json`;

/** Where a gallery's sync runs are recorded: what each run did. */
export const runsKey = (gallery: string): string => `galleries/${gallery}/runs.json`;

/**
 * The environment wrangler's KV commands run with: this one without CLOUDFLARE_API_TOKEN, which
 * mise loads from .env for the infra tasks. That token is read-only, and wrangler would use it
 * over your `wrangler login`, so writes such as a revoke failed with an authentication error.
 */
export const wranglerEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([name]) => name !== "CLOUDFLARE_API_TOKEN"));

/** How long one KV command may take: wrangler starts slowly, and a dead network never answers. */
const KV_MS = 60_000;

/* v8 ignore start -- the real wrangler, which the integration tests run on a local namespace */
/**
 * Runs `wrangler kv key` on the client Worker's LINKS namespace.
 *
 * @param dev The dev namespace instead of production's.
 * @param where Where the namespace is: Cloudflare's (the default), or a local one for tests,
 *   such as `["--local", "--persist-to", dir]`.
 */
export const wranglerKv =
  (dev: boolean, where: readonly string[] = ["--remote"]) =>
  async (args: readonly string[]): Promise<string> => {
    const { stdout } = await run(
      "pnpm",
      [
        "--dir",
        resolve(import.meta.dirname, "../../../../apps/api"),
        "exec",
        "wrangler",
        "kv",
        "key",
        ...args,
        "--binding",
        "LINKS",
        ...where,
        "--env",
        dev ? "dev" : "",
      ],
      { env: wranglerEnv(process.env), timeout: KV_MS },
    );
    return stdout;
  };
/* v8 ignore stop */

/** A KV entry in the local file: a value, and the metadata wrangler lists. */
interface LocalEntry {
  readonly value: string;
  readonly metadata?: unknown;
}

/**
 * KV in a JSON file, answering the `wrangler kv key` commands the tool runs the way wrangler
 * does: `get` prints the value or "Value not found", `list` prints a JSON list, `put` stores.
 */
export const fileKv =
  (file: string) =>
  (args: readonly string[]): string => {
    const all: Record<string, LocalEntry> = existsSync(file)
      ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, LocalEntry>)
      : {};
    const [verb, key = ""] = args;
    if (verb === "get") return all[key]?.value ?? "Value not found";
    if (verb === "list") {
      const at = args.indexOf("--prefix");
      const prefix = at === -1 ? "" : (args[at + 1] ?? "");
      return JSON.stringify(
        Object.entries(all)
          .filter(([name]) => name.startsWith(prefix))
          .map(([name, e]) =>
            Object.assign({ name }, e.metadata === undefined ? {} : { metadata: e.metadata }),
          ),
      );
    }
    if (verb !== "put") throw new Error(`the local KV has no "${verb}"`);
    all[key] = { value: args[2] ?? "" };
    writeWhole(file, `${JSON.stringify(all, null, 2)}\n`);
    return "";
  };

/** The local galleries' folder. */
const localClientDir = (env: NodeJS.ProcessEnv = process.env): string =>
  env["MANAGE_CLIENT_DIR"] ?? resolve(import.meta.dirname, "../../.clients");

/**
 * Where client galleries go, from the environment.
 *
 * @param dev The dev bucket, secret and namespace instead of production's (R2 only).
 * @throws In CI, and when a needed value is missing from .env.
 */
export const clientFromEnv = (dev: boolean, env: NodeJS.ProcessEnv = process.env): Client => {
  if (env["CI"]) throw new Error("Client galleries are made on your own machine, never in CI");
  if (env["MANAGE_DRIVER"] !== "r2") {
    const dir = localClientDir(env);
    return {
      name: `local (${dir})`,
      dev,
      storage: localStorage(dir),
      // Never a real secret: a local link signed with one would be a working link to nothing.
      secret: LOCAL_SECRET,
      origin: ORIGINS.local,
      kv: fileKv(join(dir, "kv.json")),
    };
  }
  /* v8 ignore start -- the real bucket and namespace, used only from Mark's machine */
  const need = (name: string): string => {
    const value = env[name];
    if (!value)
      throw new Error(
        `client galleries need ${name} in your .env; see "Client galleries" in DEVELOPING.md`,
      );
    return value;
  };
  const suffix = dev ? "_DEV" : "";
  const bucket = need(`R2_CLIENT_BUCKET${suffix}`);
  return {
    name: `R2 (${bucket})`,
    dev,
    secret: need(`CLIENT_SIGNING_SECRET${suffix}`),
    origin: dev ? ORIGINS.dev : ORIGINS.production,
    kv: wranglerKv(dev),
    storage: r2Storage({
      accountId: need("R2_ACCOUNT_ID"),
      bucket,
      accessKeyId: need("R2_ACCESS_KEY_ID"),
      secretAccessKey: need("R2_SECRET_ACCESS_KEY"),
      // Private: nothing in it has a public address; the Worker serves it.
      publicUrl: "https://invalid.example/",
      // gallery.json and runs.json are rewritten, and nothing in it is for a shared cache.
      cacheControl: "private, no-store",
    }),
  };
  /* v8 ignore stop */
};

/** A JSON file from the bucket; undefined when it is missing. */
export const readJson = async <T>(storage: Storage, key: string): Promise<T | undefined> => {
  const text = await storage.read(key);
  return text === undefined ? undefined : (JSON.parse(text) as T);
};

/** Writes a JSON file to the bucket. */
export const writeJson = (storage: Storage, key: string, value: unknown): Promise<void> =>
  storage.put(key, jsonBytes(value), "application/json");

/** A JSON file's bytes, as the bucket keeps them. */
const jsonBytes = (value: unknown): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(value, null, 2));

/** A JSON file from the bucket, with the tag of the version read; undefined when it is missing. */
export interface Tagged<T> {
  readonly value: T | undefined;
  /** None for a file that isn't there, or a driver that can't tell versions apart. */
  readonly tag?: string;
}

/** A JSON file from the bucket, with its version's tag where the driver keeps one. */
export const readTaggedJson = async <T>(storage: Storage, key: string): Promise<Tagged<T>> => {
  if (!storage.readTagged) return { value: await readJson<T>(storage, key) };
  const got = await storage.readTagged(key);
  return got ? { value: JSON.parse(got.text) as T, tag: got.tag } : { value: undefined };
};

/**
 * Writes a JSON file only if it is still the version read, so two writers (two tabs, a sync and a
 * link) never lose each other's change. A driver that can't tell versions apart writes it as it
 * is.
 *
 * @returns false when the file changed since it was read, writing nothing.
 */
export const writeJsonIf = async (
  storage: Storage,
  key: string,
  value: unknown,
  read: Tagged<unknown>,
): Promise<boolean> => {
  if (!storage.putIf || !storage.readTagged) {
    await writeJson(storage, key, value);
    return true;
  }
  return storage.putIf(key, jsonBytes(value), "application/json", read.tag);
};

/** How many times a JSON file's change is tried again when another writer changed it first. */
export const UPDATE_TRIES = 5;

/**
 * Changes a JSON file in the bucket: reads it, changes it, and writes it only if no one else
 * wrote it in between, trying again from a fresh read when someone did.
 *
 * @param change The file's new value from its value now (undefined when it is missing).
 * @returns The value written.
 * @throws When another writer won every try.
 */
export const updateJson = async <T>(
  storage: Storage,
  key: string,
  change: (now: T | undefined) => T,
  tries = UPDATE_TRIES,
): Promise<T> => {
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    /* oxlint-disable no-await-in-loop -- each try reads what the last one lost to */
    const read = await readTaggedJson<T>(storage, key);
    const next = change(read.value);
    if (await writeJsonIf(storage, key, next, read)) return next;
    /* oxlint-enable no-await-in-loop */
  }
  throw new Error(`${key} kept changing while it was written; try again`);
};

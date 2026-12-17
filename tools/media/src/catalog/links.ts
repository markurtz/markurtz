// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Client links: `media catalog link <gallery>` makes a signed link to a client gallery,
 * `links [gallery]` lists them with the shares each has made, and `revoke <id>` stops one for
 * good. The links are recorded beside the gallery's photos in the private bucket, never in the
 * repo; the revoked list and the shares are in the client Worker's KV.
 *
 * @module
 */

import { keys } from "@markurtz/media-contract/gallery";
import {
  importSecret,
  LINK_ID,
  newLinkId,
  signToken,
  type Claims,
} from "@markurtz/media-contract/token";
import { type Command, type Context, UsageError } from "../shared/args.ts";
import {
  type Client,
  clientFromEnv,
  devFlag,
  type LedgerEntry,
  ledgerKey,
  readJson,
  writeJson,
} from "../shared/client.ts";
import { EXIT } from "../shared/output.ts";
import { text } from "../shared/run.ts";
import { itemOf } from "./records.ts";

const SECONDS_PER_DAY = 86_400;

/** The gallery a word names, as `studio/clients/<name>`, and its name. */
export const galleryOf = (word: string | undefined, hint: string): { path: string; id: string } => {
  const item = itemOf(word, hint);
  if (item.kind !== "gallery")
    throw new UsageError(
      `${item.path} is not a client gallery: name one as studio/clients/<name>`,
      hint,
    );
  return { path: item.path, id: item.slug };
};

/** A link's address: the client page, with the token after the #, so it never reaches a server log. */
export const linkUrl = (client: Client, token: string): string =>
  `${client.origin}/studio/clients/#${token}`;

/**
 * Makes a client link and records it in the gallery's ledger.
 *
 * @returns The new link.
 */
export const makeLink = async (
  client: Client,
  gallery: string,
  opts: { readonly download: boolean; readonly days?: number; readonly note?: string },
  now = Date.now(),
): Promise<LedgerEntry> => {
  const claims: Claims = Object.assign(
    { id: newLinkId(), gallery, kind: "client" as const, download: opts.download },
    opts.days === undefined
      ? {}
      : { expires: Math.floor(now / 1000) + opts.days * SECONDS_PER_DAY },
  );
  const token = await signToken(claims, await importSecret(client.secret));
  const entry: LedgerEntry = Object.assign(
    { id: claims.id, token, download: claims.download, made: new Date(now).toISOString() },
    claims.expires === undefined ? {} : { expires: claims.expires },
    opts.note === undefined ? {} : { note: opts.note },
  );
  const ledger = (await readJson<LedgerEntry[]>(client.storage, ledgerKey(gallery))) ?? [];
  await writeJson(client.storage, ledgerKey(gallery), [...ledger, entry]);
  return entry;
};

/** Whether a link is on the revoked list (wrangler prints "Value not found" when it isn't). */
export const isRevoked = (client: Client, id: string): boolean => {
  try {
    return !/Value not found/i.test(client.kv(["get", `revoked:${id}`]));
  } catch {
    return false;
  }
};

/** A share a client made from a link, as KV lists it. */
interface ShareKey {
  readonly name: string;
  readonly metadata?: { n: number | null; d: boolean; m: string; x?: string };
}

/** One link in a list: its state, and for a live one its address and the shares it made. */
export interface LinkRow {
  readonly gallery: string;
  readonly id: string;
  readonly download: boolean;
  readonly made: string;
  readonly state: "live" | "expired" | "revoked";
  readonly note?: string;
  readonly url?: string;
  readonly shares: readonly {
    readonly id: string;
    readonly download: boolean;
    readonly photos: number | "all";
    readonly made: string;
  }[];
}

/** Every link of a gallery, oldest first. */
export const linksOf = async (
  client: Client,
  gallery: string,
  now = Date.now(),
): Promise<LinkRow[]> => {
  const ledger = (await readJson<LedgerEntry[]>(client.storage, ledgerKey(gallery))) ?? [];
  return ledger.map((link) => {
    const state = isRevoked(client, link.id)
      ? "revoked"
      : link.expires !== undefined && link.expires * 1000 < now
        ? "expired"
        : "live";
    const shares =
      state === "live"
        ? (JSON.parse(client.kv(["list", "--prefix", `share:${link.id}:`])) as ShareKey[])
            // A share the client deleted is gone within the hour.
            .filter((s) => s.metadata?.x === undefined)
            .map((s) => ({
              id: s.name.split(":")[2] as string,
              download: s.metadata?.d === true,
              photos: (s.metadata?.n ?? "all") as number | "all",
              made: s.metadata?.m.slice(0, 10) ?? "",
            }))
        : [];
    return Object.assign(
      { gallery, id: link.id, download: link.download, made: link.made.slice(0, 10), state },
      link.note === undefined ? {} : { note: link.note },
      state === "live" ? { url: linkUrl(client, link.token) } : {},
      { shares },
    ) as LinkRow;
  });
};

/** Every gallery in the bucket, by name. */
export const galleriesIn = async (client: Client): Promise<string[]> =>
  (await client.storage.list("galleries/"))
    .filter((k) => k.endsWith("/gallery.json"))
    .map((k) => k.split("/")[1] as string);

const linkRun = async (ctx: Context): Promise<number> => {
  const { output, flags, words } = ctx;
  const hint = "media catalog link --help";
  const { path, id } = galleryOf(words[0], hint);
  const expires = text(flags, "expires");
  const days = expires === undefined ? undefined : Number(expires);
  if (days !== undefined && !(Number.isInteger(days) && days > 0))
    throw new UsageError("--expires takes a whole number of days", hint);
  const client = clientFromEnv(flags["dev"] === true);
  if (!(await client.storage.has(keys.gallery(id))))
    throw new Error(
      `${path} has no gallery in ${client.name}: send its photos with media sync <folder> --to ${path}${devFlag(client)}`,
    );
  const note = text(flags, "note");
  if (flags["dry-run"] === true) {
    output.summary(`Dry run: no link made for ${path}.`);
    return EXIT.ok;
  }
  const entry = await makeLink(
    client,
    id,
    Object.assign(
      { download: flags["download"] === true },
      days === undefined ? {} : { days },
      note === undefined ? {} : { note },
    ),
  );
  const url = linkUrl(client, entry.token);
  output.line(url);
  output.summary(
    `Link ${entry.id} to ${path}: ${entry.download ? "view and download" : "view only"}${entry.expires === undefined ? "" : `, until ${new Date(entry.expires * 1000).toISOString().slice(0, 10)}`}. Stop it with: media catalog revoke ${entry.id}${devFlag(client)}`,
  );
  output.result({ path, id: entry.id, url, download: entry.download, expires: entry.expires });
  return EXIT.ok;
};

export const linkCommand: Command = {
  name: "link",
  summary: "Make a client link to a gallery",
  usage: "<gallery>",
  flags: {
    download: { help: "Let the client download the originals and the zip" },
    expires: { value: "days", help: "Stop working after this many days (never otherwise)" },
    note: { value: "text", help: "What the link is for, shown in media catalog links" },
  },
  more: ["Example:", "  media catalog link studio/clients/alex-and-sam --download --expires 90"],
  run: linkRun,
};

const linksRun = async (ctx: Context): Promise<number> => {
  const { output, flags, words } = ctx;
  const client = clientFromEnv(flags["dev"] === true);
  const ids =
    words[0] === undefined
      ? await galleriesIn(client)
      : [galleryOf(words[0], "media catalog links --help").id];
  const rows = (await Promise.all(ids.map((g) => linksOf(client, g)))).flat();
  for (const r of rows) {
    output.line(
      `${r.id}  studio/clients/${r.gallery}  ${r.download ? "download" : "view"}  ${r.made}  ${r.state}${r.note ? `  ${r.note}` : ""}`,
    );
    if (r.url) output.line(`  ${r.url}`);
    for (const s of r.shares)
      output.line(
        `  share ${s.id}  ${s.download ? "download" : "view"}  ${s.photos === "all" ? "whole gallery" : `${s.photos} photos`}  ${s.made}`,
      );
  }
  output.summary(
    rows.length
      ? `${rows.length} links, ${rows.filter((r) => r.state === "live").length} live.`
      : "No client links yet: make one with media catalog link studio/clients/<name>.",
  );
  output.result({ links: rows });
  return EXIT.ok;
};

export const linksCommand: Command = {
  name: "links",
  summary: "List client links, live or not, and the shares each made",
  usage: "[gallery]",
  flags: {},
  run: linksRun,
};

const revokeRun = async (ctx: Context): Promise<number> => {
  const { output, flags, words } = ctx;
  const id = words[0];
  if (id === undefined || !LINK_ID.test(id))
    throw new UsageError(
      `${id === undefined ? "name the link" : `"${id}" is not a link id`}: media catalog links lists them`,
      "media catalog revoke --help",
    );
  const client = clientFromEnv(flags["dev"] === true);
  if (flags["dry-run"] === true) {
    output.summary(`Dry run: ${id} was not revoked.`);
    return EXIT.ok;
  }
  // The value is never read, but wrangler refuses an empty one.
  client.kv(["put", `revoked:${id}`, "1"]);
  output.summary(`Revoked ${id}. It and its shares stop working within a minute.`);
  output.result({ revoked: id });
  return EXIT.ok;
};

export const revokeCommand: Command = {
  name: "revoke",
  summary: "Stop a client link, and the shares it made, for good",
  usage: "<link id>",
  flags: {},
  run: revokeRun,
};

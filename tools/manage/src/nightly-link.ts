// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A short-lived client link to dev's sample gallery, for the nightly browser test against
 * dev.markurtz.com. Dev only: it reads CLIENT_SIGNING_SECRET_DEV and never the production
 * secret, and the link expires in two hours. Nothing is stored: a client link is checked by its
 * signature, so a fresh one needs no ledger entry.
 *
 * Usage: node tools/manage/src/nightly-link.ts [gallery]
 * Prints the link, and nothing else. The workflow masks the token in its log.
 *
 * @module
 */

import { pathToFileURL } from "node:url";
import { GALLERY_ID, importSecret, newLinkId, signToken } from "@markurtz/media-contract/token";

/** Dev's address, and the sample gallery's id. */
export const DEV_ORIGIN = "https://dev.markurtz.com";
export const SAMPLE = "sample";
/** How long the link works, in seconds. */
export const LIFETIME_S = 2 * 60 * 60;

/** A view-only client link to a dev gallery that stops working after LIFETIME_S. */
export const nightlyLink = async (
  secret: string,
  gallery = SAMPLE,
  now = Date.now(),
): Promise<string> => {
  if (!GALLERY_ID.test(gallery)) throw new Error(`Not a gallery id: ${gallery}`);
  const token = await signToken(
    {
      id: newLinkId(),
      gallery,
      kind: "client",
      download: false,
      // As every client link did before links said what they share.
      shareOne: true,
      shareSets: true,
      expires: Math.floor(now / 1000) + LIFETIME_S,
    },
    await importSecret(secret),
  );
  return `${DEV_ORIGIN}/studio/clients/#${token}`;
};

/* v8 ignore if -- runs only as a command; the nightly workflow runs it that way */
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const secret = process.env["CLIENT_SIGNING_SECRET_DEV"];
  if (!secret) {
    console.error("nightly-link: set CLIENT_SIGNING_SECRET_DEV");
    process.exit(1);
  }
  console.log(await nightlyLink(secret, process.argv[2]));
}

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Shared setup for the portal's browser tests: the site's own `test`, with the portal running on
// this machine, a wedding of 36 real pictures in its bucket, and links minted for each test.
import { join } from "node:path";
import { keys, ZIPS, type Gallery } from "@markurtz/media-contract/gallery";
import type { Page } from "@playwright/test";
import sharp from "sharp";
import { test as base } from "../../apps/web/tests/helpers/e2e";
import { WEB_DIR } from "../../apps/web/tests/helpers/site";
import { startPortal, type Portal } from "./portal";

const PARTS = [
  { id: "ready", title: "Getting ready" },
  { id: "ceremony", title: "Ceremony" },
  { id: "party", title: "Party" },
];
/** How many photos each part of the day has. */
export const PER_PART = 12;
export const PHOTOS = PARTS.length * PER_PART;

/**
 * A wedding in three parts and two deliveries, every third photo a tall one. The second photo is
 * HDR, and the second and third have print files.
 */
const WEDDING: Gallery = {
  id: "wedding",
  title: "Alex and Sam",
  place: "Lakeside",
  date: "2026-06-14",
  cover: "p1",
  parts: PARTS,
  deliveries: [
    { id: "1", date: "2026-06-20" },
    { id: "2", date: "2026-06-28" },
  ],
  photos: Array.from({ length: PHOTOS }, (_, i) => ({
    id: `p${i + 1}`,
    taken: `2026-06-14T${14 + Math.floor(i / PER_PART)}:${String((i % PER_PART) * 5).padStart(2, "0")}:00`,
    w: i % 3 === 0 ? 2000 : 3000,
    h: i % 3 === 0 ? 3000 : 2000,
    part: (PARTS[Math.floor(i / PER_PART)] as { id: string }).id,
    delivery: i < PER_PART ? "1" : "2",
    file: `IMG_${i + 1}.jpg`,
    what: [i % 2 === 0 ? "Candid" : "Portrait"],
    ...(i === 1 ? { hdr: true as const, shareHdr: true as const } : {}),
    ...(i === 1 || i === 2 ? { print: { file: `IMG_${i + 1}.tif`, bytes: 9 } } : {}),
  })),
};

const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#2c7a78" } });

/** Puts the wedding in the bucket, and a second, smaller gallery of its first part beside it. */
const seed = async ({ env }: Portal): Promise<void> => {
  const wide = await picture(300, 200).webp().toBuffer();
  const tall = await picture(200, 300).webp().toBuffer();
  const crop = await picture(300, 157).jpeg().toBuffer();
  const jpeg = await picture(300, 200).jpeg().toBuffer();
  const galleries: Gallery[] = [
    WEDDING,
    {
      ...WEDDING,
      id: "engagement",
      title: "Alex and Sam's engagement",
      photos: WEDDING.photos.slice(0, PER_PART),
    },
  ];
  const files: [string, Buffer | string][] = [];
  for (const g of galleries) {
    files.push(
      [keys.gallery(g.id), JSON.stringify(g)],
      ...ZIPS.map((z): [string, string] => [keys.zip(g.id, z), `a ${z} zip`]),
    );
    for (const p of g.photos) {
      const body = p.w > p.h ? wide : tall;
      files.push(
        [keys.size(g.id, "thumb", p.id), body],
        [keys.size(g.id, "web", p.id), body],
        [keys.size(g.id, "crop", p.id), crop],
        [keys.original(g.id, p.id), body],
        [keys.share(g.id, p.id), jpeg],
        [keys.screen(g.id, p.id), jpeg],
      );
      if (p.hdr) files.push([keys.hdr(g.id, p.id), jpeg], [keys.hdrThumb(g.id, p.id), jpeg]);
      if (p.print) files.push([keys.print(g.id, p.id), "a print file"]);
    }
  }
  await Promise.all(files.map(([key, body]) => env.PHOTOS.put(key, body)));
};

/** Opens a client link to a gallery and waits for its photos. */
export type Open = (gallery?: string, options?: { download?: boolean }) => Promise<string>;

export const test = base.extend<{ open: Open }, { portal: Portal }>({
  portal: [
    // Playwright reads a fixture's needs from its first argument, so it must be a pattern.
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const portal = await startPortal(join(WEB_DIR, "dist"));
      await seed(portal);
      await use(portal);
      await portal.harness.close();
    },
    { scope: "worker", timeout: 60_000 },
  ],
  open: async ({ page, portal }, use) => {
    await use(async (gallery = "wedding", { download = true } = {}) => {
      const { href } = await portal.link(gallery, download);
      // A new fragment alone wouldn't load the page again.
      await page.goto("about:blank");
      await page.goto(href);
      await page.locator("li[data-photo] img").first().waitFor();
      return href;
    });
  },
});

/** Shares what the page is set to share, and gives the share's address from the Worker's answer. */
export const shareFrom = async (
  page: Page,
  button: string,
  { download = false }: { download?: boolean } = {},
): Promise<string> => {
  await page.locator(button).click();
  if (download) await page.locator("[data-sheet-check]").check();
  const answer = page.waitForResponse(
    (r) => r.url().endsWith("/shares") && r.request().method() === "POST",
  );
  await page.locator("[data-sheet-go]").click();
  const made = (await (await answer).json()) as { url: string };
  return new URL(made.url, page.url()).href;
};

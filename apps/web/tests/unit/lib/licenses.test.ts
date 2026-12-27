// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The footer's license line, page by page: code and writing always, photos, films and YouTube
// thumbnails only on a page that shows them, and never from the head or the footer itself.
import { describe, expect, test, vi } from "vitest";
import { withEnv } from "@markurtz/testing/env";
import { licenseLine, withLicenses } from "../../../src/lib/licenses";
import { MEDIA_BASE } from "../../../src/lib/config";
import {
  FILM_COPIES,
  downloadFile,
  filmFile,
  hdrFile,
  imageFile,
  posterFile,
} from "@markurtz/media-contract/files";

const page = (head: string, body: string, line = "Code Apache-2.0"): string =>
  `<html><head>${head}</head><body><main>${body}</main>` +
  `<footer class="site-foot"><p><a href="../colophon/#licenses" data-licenses>${line}</a></p></footer></body></html>`;

const photo = `<img src="${MEDIA_BASE}studio/a/1/2400-3fa9c2e1.webp" srcset="${MEDIA_BASE}studio/a/1/480-3fa9c2e1.webp 480w">`;
const hdr = `<a data-full-hdr="${MEDIA_BASE}studio/a/1/2400-3fa9c2e1-hdr.jpg">`;
const film = `<video poster="${MEDIA_BASE}studio/a/film/poster-0badc0de.jpg"><source src="${MEDIA_BASE}studio/a/film/video-1080p-0badc0de.mp4"></video>`;
const thumb = `<img src="https://i.ytimg.com/vi/abc/hqdefault.jpg">`;
const home = `<img src="${MEDIA_BASE}home/01/800-0badc0de.webp" alt="">`;

/** What the footer's line says a page holds, beyond code and writing. */
const heldBy = (html: string, write = withLicenses): string[] => {
  const line = /data-licenses>([^<]*)</.exec(write(html))?.[1] ?? "";
  return line.split(" · ").slice(1, -1);
};
const PHOTOS = ["Photos CC BY-NC"];
const FILMS = ["Films CC BY-NC"];

describe("what a page holds", { tags: ["sanity"] }, () => {
  test("every file name the media contract makes is found, whatever its size or version", () => {
    const key = "studio/albums/antarctica/01";
    for (const size of [480, 2400, 12_000]) {
      const names = [imageFile(key, "0123abcd", size), hdrFile(key, "ffffffff", size)];
      for (const name of names)
        expect(heldBy(page("", `<img src="${MEDIA_BASE}${name}">`))).toEqual(PHOTOS);
    }
    for (const name of [
      ...FILM_COPIES.map((c) => filmFile(key, "0badc0de", c)),
      posterFile(key, "0badc0de"),
    ])
      expect(heldBy(page("", `<video src="${MEDIA_BASE}${name}">`))).toEqual(FILMS);
    // A download on the media host is neither.
    const pdf = downloadFile("lab/projects/bench/03", "0123abcd", "Bench Plans.pdf");
    expect(heldBy(page("", `<a href="${MEDIA_BASE}${pdf}">`))).toEqual([]);
  });

  test("finds photos by their media-host address, HDR copies and the site's own included", () => {
    expect(heldBy(page("", photo))).toEqual(PHOTOS);
    expect(heldBy(page("", hdr))).toEqual(PHOTOS);
    expect(heldBy(page("", home))).toEqual(PHOTOS);
    // A mark alone, with no photo on the host, is nothing.
    expect(heldBy(page("", `<img src="/_astro/bench.Bx1.webp" data-photo alt="">`))).toEqual([]);
  });

  test("finds films by their MP4s or posters, and YouTube thumbnails by their host", () => {
    expect(heldBy(page("", film))).toEqual(FILMS);
    expect(heldBy(page("", `<img src="${MEDIA_BASE}studio/a/film/poster-0badc0de.jpg">`))).toEqual(
      FILMS,
    );
    expect(heldBy(page("", thumb))).toEqual(["Video thumbnails © their owners"]);
  });

  test("a page of words holds nothing: drawings, downloads and the head's preview image don't count", () => {
    const og = `<meta property="og:image" content="${MEDIA_BASE}studio/a/1/2400-3fa9c2e1.webp">`;
    const body =
      `<img src="/_astro/placeholder.svg" alt=""><a href="${MEDIA_BASE}workshop/bench/bench-plans.pdf">Plans</a>` +
      `<p>data-photos are a class of their own</p>`;
    expect(heldBy(page(og, body))).toEqual([]);
  });

  test("the footer below the page doesn't count", () => {
    const html = page("", "", "Code").replace("</footer>", `${thumb}</footer>`);
    expect(heldBy(html)).toEqual([]);
  });

  test("reads another media host when the build is given one", async () => {
    const other = page("", photo.replaceAll(MEDIA_BASE, "https://media.example.com/"));
    expect(heldBy(other)).toEqual([]);
    withEnv({ PUBLIC_MEDIA_BASE: "https://media.example.com/" });
    vi.resetModules();
    const elsewhere = await import("../../../src/lib/licenses");
    expect(heldBy(other, elsewhere.withLicenses)).toEqual(PHOTOS);
  });
});

describe("licenseLine", { tags: ["sanity"] }, () => {
  test("names code and writing on every page, and only what else the page holds", () => {
    expect(licenseLine(new Set())).toBe("Code Apache-2.0 · Writing and brand © Mark Kurtz");
    expect(licenseLine(new Set(["photos"]))).toBe(
      "Code Apache-2.0 · Photos CC BY-NC · Writing and brand © Mark Kurtz",
    );
    expect(licenseLine(new Set(["films"]))).toBe(
      "Code Apache-2.0 · Films CC BY-NC · Writing and brand © Mark Kurtz",
    );
    expect(licenseLine(new Set(["films", "photos", "thumbs"]))).toBe(
      "Code Apache-2.0 · Photos and films CC BY-NC · Video thumbnails © their owners · Writing and brand © Mark Kurtz",
    );
  });
});

describe("withLicenses", { tags: ["sanity"] }, () => {
  test("writes the footer's line for what the page holds, and leaves the rest alone", () => {
    const html = page("", photo + thumb);
    const out = withLicenses(html);
    expect(out).toContain(
      ">Code Apache-2.0 · Photos CC BY-NC · Video thumbnails © their owners · Writing and brand © Mark Kurtz</a>",
    );
    expect(out.replace(/data-licenses>[^<]*</, "")).toBe(html.replace(/data-licenses>[^<]*</, ""));
  });

  test("a page without the footer's line is unchanged", () => {
    const html = "<html><body><p>No footer</p></body></html>";
    expect(withLicenses(html)).toBe(html);
  });
});

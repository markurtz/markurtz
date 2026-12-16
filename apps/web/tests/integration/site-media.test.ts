// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What the built site says about media and held facts (8 and 12): the
// launch build holds no held mark; every media address in a page is a file a media record lists, on
// the media host; every photo sits over its blurred preview; the build made its link previews with
// the media host unreachable.
// @vitest-environment jsdom
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { hasHeld } from "../../src/lib/held";
import {
  PREVIEW_MAX_BYTES,
  downloadFile,
  filmFile,
  imageFile,
  posterFile,
  versionOf,
} from "@markurtz/media-contract/files";
import { fileKey } from "@markurtz/media-contract/records";
import { repoContent } from "../helpers/builders";
import { builtSite, OFFLINE_MEDIA } from "../helpers/site";

const site = builtSite();
const TEXT_FILES = site.files.filter((f) => /\.(html|xml|json|txt|webmanifest)$/.test(f));

describe("held facts", { tags: ["sanity"] }, () => {
  test("the launch build holds no held mark, in any page or file", () => {
    const found = TEXT_FILES.filter(
      (f) => hasHeld(site.text(f)) || site.text(f).includes('class="tbd'),
    );
    expect(found).toEqual([]);
  });
});

/** Every file the media host holds, by the media records. */
const listed = (): Set<string> => {
  const { media, records } = repoContent();
  const { images, films } = media;
  return new Set([
    ...[...records].flatMap(([path, r]) =>
      r.files.flatMap((f) =>
        f.kind === "pdf" || f.kind === "file"
          ? [downloadFile(fileKey(path, f.n), f.version, f.name)].concat(
              (f.widths ?? []).map((w) => imageFile(fileKey(path, f.n), f.version, w)),
            )
          : [],
      ),
    ),
    ...images.flatMap((i) =>
      !i.placeholder && i.version ? i.widths.map((w) => imageFile(i.key, versionOf(i), w)) : [],
    ),
    ...films.flatMap((f) =>
      !f.placeholder && f.version
        ? f.copies
            .map((c) => filmFile(f.key, versionOf(f), c))
            .concat(posterFile(f.key, versionOf(f)))
        : [],
    ),
  ]);
};

describe("media addresses", { tags: ["sanity"] }, () => {
  test("every media address in a page is a file a media record lists", () => {
    const files = listed();
    const used = new Set(
      [...site.pages.values()].flatMap((p) =>
        [
          ...p.html.matchAll(
            new RegExp(`${OFFLINE_MEDIA.replaceAll(".", "\\.")}([^"'\\s,)]+)`, "g"),
          ),
        ].map((m) => m[1] as string),
      ),
    );
    // Pages use the host once any record has a file there.
    expect(used.size > 0 || files.size === 0).toBe(true);
    expect([...used].filter((f) => !files.has(f))).toEqual([]);
  });
});

/** A photo, not art, a placeholder or a thumbnail: it has sizes, or it is a size on the media host. */
const isPhoto = (img: Element): boolean =>
  img.hasAttribute("srcset") || /\/\d+-[0-9a-f]{8}\.webp$/.test(img.getAttribute("src") ?? "");

describe("blurred previews", { tags: ["sanity"] }, () => {
  test("every photo on a built page renders its preview behind it", () => {
    const problems: string[] = [];
    let photos = 0;
    for (const [path, page] of site.pages) {
      const doc = new DOMParser().parseFromString(page.html, "text/html");
      for (const img of doc.querySelectorAll("img:not(.pic-blur)")) {
        if (!isPhoto(img)) continue;
        photos++;
        const blur = img.parentElement?.matches(".pic") ? img.previousElementSibling : null;
        const src = blur?.matches("img.pic-blur[alt='']:not([aria-hidden])")
          ? (blur.getAttribute("src") ?? "")
          : "";
        const bytes = Buffer.from(src.slice(src.indexOf(",") + 1), "base64").length;
        if (!src.startsWith("data:image/webp;base64,") || bytes > PREVIEW_MAX_BYTES)
          problems.push(`${path}: ${img.getAttribute("src")}`);
      }
    }
    expect(photos).toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });
});

describe("link previews made offline", { tags: ["sanity"] }, () => {
  const previews = site.files.filter((f) => f.startsWith("media/og/"));

  test("the build made every preview with the media host unreachable", () => {
    // The build's media host is a closed port: a build that fetched a photo would have failed.
    expect(site.text("index.html")).toContain(OFFLINE_MEDIA.replace(/\/$/, ""));
    expect(previews.length).toBeGreaterThan(5);
  });

  test.each(previews)("%s is a 1200 × 630 JPEG", async (file) => {
    const meta = await sharp(join(site.dir, file)).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 1200, 630]);
  });
});

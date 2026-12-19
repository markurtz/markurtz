// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Thumbnails of pictures only the cloud has: fetched once from the right bucket, then kept.
import { readFileSync } from "node:fs";
import { describe, expect, test, vi } from "vitest";
import { cloudThumb, type ThumbSources } from "../../../../src/app/albums/thumbs.ts";
import { recordSchema } from "@markurtz/media-contract/records";
import type { Storage } from "../../../../src/storage.ts";
import { scratch } from "../../../helpers/media.ts";
import { imageEntry } from "../../../helpers/site.ts";

const ANT = "studio/albums/antarctica";
const LEE = "studio/clients/lee-party";

/** A bucket holding these keys, counting what it is asked. */
const bucket = (name: string, have: readonly string[]) => {
  const bytes = vi.fn<(key: string) => Promise<Uint8Array | undefined>>((key) =>
    Promise.resolve(have.includes(key) ? new TextEncoder().encode(key) : undefined),
  );
  return { storage: { name, bytes } as unknown as Storage, bytes };
};

/** The sources, with one album holding a picture, a film and a download. */
const sources = (media: Storage, client: Storage): ThumbSources => ({
  records: [
    {
      path: ANT,
      record: recordSchema.parse({
        kind: "album",
        next: 4,
        files: [
          imageEntry(1, { widths: [960, 480] }),
          {
            n: 2,
            kind: "video",
            name: "v.mp4",
            fingerprint: "b".repeat(64),
            version: "89abcdef",
            draft: true,
          },
          imageEntry(3, { draft: true, widths: undefined }),
        ],
      }),
    },
  ],
  media: () => media,
  client: () => client,
  dir: scratch(),
});

describe("cloud thumbnails", { tags: ["smoke"] }, () => {
  test("come from the smallest web copy, a film's poster, or a gallery's grid size, once", async () => {
    const media = bucket("media", [`${ANT}/01/480-0123abcd.webp`, `${ANT}/02/poster-89abcdef.jpg`]);
    const client = bucket("client", ["galleries/lee-party/thumb/p1.webp"]);
    const from = sources(media.storage, client.storage);
    const one = await cloudThumb({ album: ANT, entry: "1" }, from);
    expect(one.type).toBe("image/webp");
    expect(readFileSync(one.file, "utf8")).toBe(`${ANT}/01/480-0123abcd.webp`);
    await cloudThumb({ album: ANT, entry: "1" }, from);
    expect(media.bytes).toHaveBeenCalledTimes(1);
    const film = await cloudThumb({ album: ANT, entry: "2" }, from);
    expect(film.type).toBe("image/jpeg");
    expect(film.file).toMatch(/\.jpg$/);
    const lee = await cloudThumb({ album: LEE, entry: "p1" }, from);
    expect(readFileSync(lee.file, "utf8")).toBe("galleries/lee-party/thumb/p1.webp");
  });

  test("say why there is none", async () => {
    const from = sources(bucket("media", []).storage, bucket("client", []).storage);
    await expect(cloudThumb({ album: ANT, entry: "9" }, from)).rejects.toThrow(
      `${ANT} has no file 9`,
    );
    await expect(cloudThumb({ album: ANT, entry: "3" }, from)).rejects.toThrow(
      "no picture to show",
    );
    await expect(cloudThumb({ album: ANT, entry: "1" }, from)).rejects.toThrow(
      "the site's storage has no copy at",
    );
    await expect(cloudThumb({ album: "studio/albums/none", entry: "1" }, from)).rejects.toThrow(
      "has no file 1",
    );
  });
});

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
const TABLE = "lab/projects/coffee-table";

/** A bucket holding these keys, counting what it is asked. */
const bucket = (name: string, have: readonly string[]) => {
  const bytes = vi.fn<(key: string) => Promise<Uint8Array | undefined>>((key) =>
    Promise.resolve(have.includes(key) ? new TextEncoder().encode(key) : undefined),
  );
  return { storage: { name, bytes } as unknown as Storage, bytes };
};

/** The sources, with one album holding a picture and a film. */
const sources = (media: Storage, client: Storage): ThumbSources => ({
  records: [
    {
      path: ANT,
      record: recordSchema.parse({
        kind: "album",
        next: 6,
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
          imageEntry(4, { widths: [480], preview: `data:image/webp;base64,${btoa("blur")}` }),
          // A draft with no preview yet: nothing stands in for it.
          { ...imageEntry(5, { draft: true, widths: [480] }), preview: undefined },
        ],
      }),
    },
    {
      path: TABLE,
      record: recordSchema.parse({
        kind: "project",
        next: 3,
        // A download and a PDF have no picture of their own.
        files: [
          {
            n: 1,
            kind: "file",
            name: "plans.zip",
            fingerprint: "c".repeat(64),
            version: "0123abcd",
            draft: true,
          },
          {
            n: 2,
            kind: "pdf",
            name: "plans.pdf",
            fingerprint: "d".repeat(64),
            version: "0123abcd",
            draft: true,
          },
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

  test("stand in with the record's blurred preview while the host has no copy, or can't be reached", async () => {
    const media = bucket("media", []);
    const from = sources(media.storage, bucket("client", []).storage);
    const blurred = await cloudThumb({ album: ANT, entry: "4" }, from);
    expect(blurred.file).toMatch(/\.preview\.webp$/);
    expect(readFileSync(blurred.file, "utf8")).toBe("blur");
    // Asked again, the host is tried again; one that throws is the same as one with no copy.
    media.bytes.mockRejectedValueOnce(new Error("offline"));
    expect((await cloudThumb({ album: ANT, entry: "4" }, from)).file).toBe(blurred.file);
    expect(media.bytes).toHaveBeenCalledTimes(2);
  });

  test("say why there is none", async () => {
    const from = sources(bucket("media", []).storage, bucket("client", []).storage);
    await expect(cloudThumb({ album: ANT, entry: "9" }, from)).rejects.toThrow(
      `${ANT} has no file 9`,
    );
    await expect(cloudThumb({ album: ANT, entry: "3" }, from)).rejects.toThrow(
      "no picture to show",
    );
    await expect(cloudThumb({ album: ANT, entry: "5" }, from)).rejects.toThrow(
      "no copy in storage at",
    );
    await expect(cloudThumb({ album: "studio/albums/none", entry: "1" }, from)).rejects.toThrow(
      "has no file 1",
    );
    await Promise.all(
      ["1", "2"].map((entry) =>
        expect(cloudThumb({ album: TABLE, entry }, from)).rejects.toThrow(
          `${TABLE}/${entry} has no picture to show`,
        ),
      ),
    );
    // An entry that is no number of the record's, and one that climbs out of its folder.
    await Promise.all(
      ["01", "1/../2", "../1"].map((entry) =>
        expect(cloudThumb({ album: ANT, entry }, from)).rejects.toThrow(
          `${ANT} has no file ${entry}`,
        ),
      ),
    );
  });

  test("a gallery's photo is asked for by its id alone: a name with a folder in it reads nothing", async () => {
    const client = bucket("client", [
      "galleries/lee-party/thumb/p1.webp",
      "galleries/other/thumb/p9.webp",
    ]);
    const from = sources(bucket("media", []).storage, client.storage);
    await Promise.all(
      ["../../other/thumb/p9", "p1/../p1", "..", "P1", "p 1"].map((entry) =>
        expect(cloudThumb({ album: LEE, entry }, from)).rejects.toThrow(
          `${LEE} has no photo ${entry}`,
        ),
      ),
    );
    expect(client.bytes).not.toHaveBeenCalled();
  });
});

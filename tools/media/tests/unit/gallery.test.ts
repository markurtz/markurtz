// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The gallery tool (media:gallery and its link commands). Fixture photos are made here with
// sharp and exiftool; the bucket is the local storage driver in a temporary folder, and KV is
// a function the test passes in.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { keys, type Gallery } from "@markurtz/media-contract/gallery";
import { importSecret, verifyToken } from "@markurtz/media-contract/token";
import {
  buildGallery,
  cli,
  gallerySchema,
  keyMatches,
  listLinks,
  makeGallery,
  mint,
  photoId,
  removeGallery,
  slug,
  targetFromEnv,
  wallTime,
  wranglerEnv,
  type Shot,
  type Target,
} from "../../src/gallery";
import { localStorage } from "../../src/storage";

const SECRET = "a-test-signing-secret-of-enough-length!";

const shot = (file: string, taken: string): Shot => ({ file, path: file, taken, w: 6000, h: 4000 });
const yaml = gallerySchema.parse({
  title: "Alex and Sam",
  date: "2026-06-14",
  parts: [
    { title: "Ceremony", from: "a1.jpg", where: "Garden" },
    { title: "Reception", from: "a3.jpg", where: "Hall", kind: "Candid" },
  ],
  photos: { "a3.jpg..a4.jpg": { who: ["Family"] }, "a4.jpg": { where: "Lakeside" } },
});

describe("buildGallery", { tags: ["smoke"] }, () => {
  const shots = [
    shot("a4.jpg", "2026-06-14T19:30:00"),
    shot("a1.jpg", "2026-06-14T15:00:00"),
    shot("a2.jpg", "2026-06-14T15:05:00"),
    shot("a3.jpg", "2026-06-14T19:00:00"),
  ];

  test("orders by capture time and splits into parts at each part's first photo", () => {
    const g = buildGallery("sample", yaml, shots, undefined, "2026-06-20");
    expect(g.photos.map((p) => [p.file, p.part])).toEqual([
      ["a1.jpg", "ceremony"],
      ["a2.jpg", "ceremony"],
      ["a3.jpg", "reception"],
      ["a4.jpg", "reception"],
    ]);
    expect(g.parts).toEqual([
      { id: "ceremony", title: "Ceremony" },
      { id: "reception", title: "Reception" },
    ]);
    expect(g.cover).toBe("a1");
  });

  test("tags by part, then range, then single photo", () => {
    const g = buildGallery("sample", yaml, shots, undefined, "2026-06-20");
    const by = Object.fromEntries(g.photos.map((p) => [p.file, p]));
    expect(by["a1.jpg"]).toMatchObject({ where: "Garden" });
    expect(by["a1.jpg"]?.who).toBeUndefined();
    expect(by["a3.jpg"]).toMatchObject({ where: "Hall", kind: "Candid", who: ["Family"] });
    expect(by["a4.jpg"]).toMatchObject({ where: "Lakeside", who: ["Family"] });
  });

  test("a single photo can set its kind, and the cover must be in the folder", () => {
    const tagged = gallerySchema.parse({ ...yaml, photos: { "a2.jpg": { kind: "Detail" } } });
    const g = buildGallery("sample", tagged, shots, undefined, "2026-06-20");
    expect(g.photos.find((p) => p.file === "a2.jpg")?.kind).toBe("Detail");
    const lost = gallerySchema.parse({ ...yaml, cover: "zz.jpg" });
    expect(() => buildGallery("sample", lost, shots, undefined, "2026-06-20")).toThrow(
      /the cover zz\.jpg isn't in the folder/,
    );
  });

  test("works with no tags at all", () => {
    const bare = gallerySchema.parse({
      title: "T",
      date: "2026-01-01",
      parts: [{ title: "All", from: "a1.jpg" }],
    });
    const g = buildGallery("bare", bare, shots, undefined, "2026-01-02");
    expect(
      g.photos.every((p) => p.who === undefined && p.where === undefined && p.kind === undefined),
    ).toBe(true);
  });

  test("keeps earlier photos in their delivery and adds new ones as a dated delivery", () => {
    const first = buildGallery("sample", yaml, shots.slice(1), undefined, "2026-06-20");
    expect(first.deliveries).toEqual([{ id: "1", date: "2026-06-20" }]);
    const second = buildGallery("sample", yaml, shots, first, "2026-06-28");
    expect(second.deliveries).toEqual([
      { id: "1", date: "2026-06-20" },
      { id: "2", date: "2026-06-28" },
    ]);
    expect(second.photos.filter((p) => p.delivery === "2").map((p) => p.file)).toEqual(["a4.jpg"]);
    expect(buildGallery("sample", yaml, shots, second, "2026-07-01").deliveries).toHaveLength(2);
  });

  test("photos taken in the same second go by name, and a tall photo keeps its shape", () => {
    const at = "2026-06-14T15:00:00";
    const burst = [
      shot("a10.jpg", at),
      { ...shot("a2.jpg", at), w: 4000, h: 6000 },
      shot("a1.jpg", at),
    ];
    const all = gallerySchema.parse({ ...yaml, parts: [yaml.parts[0]], place: "Lakeside" });
    const g = buildGallery("sample", all, burst, undefined, "2026-06-20");
    expect(g.photos.map((p) => p.file)).toEqual(["a1.jpg", "a2.jpg", "a10.jpg"]);
    expect(g.photos[1]).toMatchObject({ w: 4000, h: 6000 });
    expect(g.place).toBe("Lakeside");
  });

  test("refuses a part that starts at a missing photo, or parts out of order", () => {
    const missing = gallerySchema.parse({ ...yaml, parts: [{ title: "X", from: "zz.jpg" }] });
    expect(() => buildGallery("s", missing, shots, undefined, "2026-06-20")).toThrow(
      /isn't in the folder/,
    );
    const later = buildGallery("s", yaml, shots.slice(1, 3), undefined, "2026-06-20");
    expect(later.parts.map((p) => p.id)).toEqual(["ceremony"]);
    const backwards = gallerySchema.parse({ ...yaml, parts: yaml.parts.toReversed() });
    expect(() => buildGallery("s", backwards, shots, undefined, "2026-06-20")).toThrow(
      /capture order/,
    );
  });
});

describe("names and times", { tags: ["sanity"] }, () => {
  test("makes ids from names", () => {
    expect(slug("Smith Wedding 2026!")).toBe("smith-wedding-2026");
    expect(photoId("DSC_0001.JPG", new Set())).toBe("dsc-0001");
    expect(photoId("DSC_0001.JPG", new Set(["dsc-0001"]))).toBe("dsc-0001-2");
    expect(photoId("___.jpg", new Set())).toBe("photo");
    const long = "a".repeat(64);
    expect(() => photoId(`${long}.jpg`, new Set([long]))).toThrow(/Can't make a photo id/);
  });

  test("reads exiftool's times", () => {
    expect(wallTime("2026:06:14 15:00:01")).toBe("2026-06-14T15:00:01");
    expect(wallTime("nope")).toBeUndefined();
    expect(wallTime(3)).toBeUndefined();
  });

  test.each([
    ["a3.jpg", "a3.jpg", true],
    ["a3.jpg..a9.jpg", "a10.jpg", false],
    ["a3.jpg..a19.jpg", "a10.jpg", true],
    ["a3.jpg..a9.jpg", "a2.jpg", false],
  ])("%s matches %s: %s", (key, file, match) => {
    expect(keyMatches(key, file)).toBe(match);
  });
});

describe("targetFromEnv", { tags: ["smoke"] }, () => {
  test("refuses to run in CI", () => {
    expect(() => targetFromEnv(false, { CI: "true", CLIENT_SIGNING_SECRET: SECRET })).toThrow(
      /never in CI/,
    );
  });

  test("names what is missing", () => {
    expect(() => targetFromEnv(true, {})).toThrow(/CLIENT_SIGNING_SECRET_DEV/);
  });
});

/** A small JPEG with a capture time. */
const photo = async (folder: string, name: string, time: string): Promise<void> => {
  const path = join(folder, name);
  await sharp({ create: { width: 120, height: 80, channels: 3, background: "#88aacc" } })
    .jpeg()
    .toFile(path);
  execFileSync("exiftool", ["-q", "-overwrite_original", `-DateTimeOriginal=${time}`, path]);
};

describe("the task on a folder", { tags: ["sanity"] }, () => {
  let dir: string;
  let t: Target;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "gallery-test-"));
    t = targetFromEnv(false, { CLIENT_SIGNING_SECRET: SECRET }, localStorage(join(dir, "bucket")));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("uploads every size, the zip and gallery.json, then mints a link the Worker accepts", async () => {
    const folder = join(dir, "Smith Wedding");
    execFileSync("mkdir", ["-p", folder]);
    await photo(folder, "a1.jpg", "2026:06:14 15:00:00");
    await photo(folder, "a2.jpg", "2026:06:14 19:00:00");
    writeFileSync(
      join(folder, "gallery.yaml"),
      "title: Smith\ndate: 2026-06-14\nparts:\n  - title: Ceremony\n    from: a1.jpg\n  - title: Reception\n    from: a2.jpg\n",
    );
    const g = await makeGallery(t, folder, "2026-06-20");
    expect(g.id).toBe("smith-wedding");
    const files = await t.storage.list("galleries/smith-wedding/");
    expect(files).toEqual(
      expect.arrayContaining([
        "galleries/smith-wedding/gallery.json",
        "galleries/smith-wedding/all.zip",
        "galleries/smith-wedding/thumb/a1.webp",
        "galleries/smith-wedding/web/a2.webp",
        "galleries/smith-wedding/crop/a1.jpg",
        "galleries/smith-wedding/original/a2",
      ]),
    );
    const link = await mint(t, "smith-wedding", { download: true, days: 30 });
    expect(link).toMatch(/^https:\/\/markurtz\.com\/studio\/clients\/#/);
    const claims = await verifyToken(link.split("#")[1] ?? "", await importSecret(SECRET));
    expect(claims).toMatchObject({ gallery: "smith-wedding", kind: "client", download: true });

    const lines = await listLinks(
      t,
      "smith-wedding",
      () =>
        JSON.stringify([
          {
            name: `share:${claims?.id}:abcdefghijklmnop`,
            metadata: { n: 3, d: false, m: "2026-06-22T10:00:00Z" },
          },
        ]),
      () => false,
    );
    expect(lines[0]).toMatch(/client {2}download/);
    expect(lines.at(-1)).toMatch(/abcdefghijklmnop {2}share {2}view {2}3 photos/);

    const revoked: string[] = [];
    expect(await removeGallery(t, "smith-wedding", (id) => revoked.push(id))).toBeGreaterThan(5);
    expect(revoked).toEqual([claims?.id]);
    expect(await t.storage.list("galleries/smith-wedding/")).toEqual([]);
  });

  test("won't mint a link to a gallery that doesn't exist", async () => {
    await expect(mint(t, "nothing-here", { download: false })).rejects.toThrow(/No gallery/);
  });
});

/** What the command line printed. */
const printed = (): string[] => vi.mocked(console.log).mock.calls.map((c) => String(c[0]));

describe("the command line", { tags: ["regression"] }, () => {
  let dir: string;
  let kv: Map<string, string>;
  let t: Target;
  let kvDown = false;
  const all = async (): Promise<string[]> => t.storage.list("galleries/lee-party/");
  const run = (argv: string[], ask = async (): Promise<boolean> => false): Promise<number> =>
    cli(argv, () => t, ask);

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "gallery-cli-"));
    kv = new Map();
    // A stand-in for wrangler's KV commands: get, put and list on a Map.
    const wrangler = (args: readonly string[]): string => {
      const [verb, key = "", value = ""] = args;
      if (verb === "put") return (void kv.set(key, value), "");
      if (verb === "get") {
        if (kvDown) throw new Error("wrangler failed");
        return kv.has(key) ? (kv.get(key) ?? "") : "Value not found";
      }
      // A share's value here stands for its metadata.
      return JSON.stringify(
        [...kv.entries()]
          .filter(([k]) => k.startsWith(value))
          .map(([name, v]) => (v ? { name, metadata: JSON.parse(v) as unknown } : { name })),
      );
    };
    t = targetFromEnv(
      false,
      { CLIENT_SIGNING_SECRET: SECRET },
      localStorage(join(dir, "bucket")),
      wrangler,
    );
    const folder = join(dir, "Lee Party");
    execFileSync("mkdir", ["-p", folder]);
    await photo(folder, "b1.jpg", "2026:07:01 18:00:00");
    writeFileSync(
      join(folder, "gallery.yaml"),
      "title: Lee\ndate: 2026-07-01\nparts:\n  - title: Party\n    from: b1.jpg\n",
    );
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    if ((await run(["--make", folder])) !== 0) throw new Error("the gallery didn't upload");
  });
  afterEach(() => {
    kvDown = false;
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  test("a photo taken out of the folder leaves the gallery, its files and the zip", async () => {
    const folder = join(dir, "Lee Party");
    await photo(folder, "b2.jpg", "2026:07:01 18:05:00");
    await run(["--make", folder]);
    expect((await all()).filter((f) => f.includes("b2"))).toHaveLength(4);
    await run(["--mint", "lee-party"]);
    rmSync(join(folder, "b2.jpg"));
    expect(await run(["--make", folder])).toBe(0);
    expect((await all()).filter((f) => f.includes("b2"))).toEqual([]);
    expect(await all()).toContain("galleries/lee-party/links.json");
    const zip = join(dir, "bucket/galleries/lee-party/all.zip");
    expect(execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" })).toBe("b1.jpg\n");
  });

  test("a zip that won't upload leaves the gallery open, and the next run sends it", async () => {
    const folder = join(dir, "Lee Party");
    await photo(folder, "b2.jpg", "2026:07:01 18:05:00");
    const put = t.storage.put.bind(t.storage);
    const failing = vi.spyOn(t.storage, "put").mockImplementation(async (key, body, type) => {
      if (key.endsWith("all.zip")) throw new Error("the upload timed out");
      await put(key, body, type);
    });
    await expect(run(["--make", folder])).rejects.toThrow(/timed out/);
    const text = await t.storage.read(keys.gallery("lee-party"));
    expect((JSON.parse(text ?? "{}") as Gallery).photos).toHaveLength(2);
    expect(await t.storage.has(keys.zip("lee-party"))).toBe(false);
    failing.mockRestore();
    expect(await run(["--make", folder])).toBe(0);
    expect(await t.storage.has(keys.zip("lee-party"))).toBe(true);
  });

  test("refuses HEIC photos by name instead of leaving them out", async () => {
    const folder = join(dir, "Lee Party");
    writeFileSync(join(folder, "IMG_1.HEIC"), "");
    await expect(run(["--make", folder])).rejects.toThrow(/as JPEG first.*IMG_1\.HEIC/);
  });

  test("a photo taken with the camera on its side counts as tall", async () => {
    const folder = join(dir, "Lee Party");
    await photo(folder, "b2.jpg", "2026:07:01 18:05:00");
    execFileSync("exiftool", [
      "-q",
      "-n",
      "-overwrite_original",
      "-Orientation=6",
      join(folder, "b2.jpg"),
    ]);
    expect(await run(["--make", folder])).toBe(0);
    const text = await t.storage.read(keys.gallery("lee-party"));
    const [level, tall] = (JSON.parse(text ?? "{}") as Gallery).photos;
    expect([tall?.w, tall?.h]).toEqual([level?.h, level?.w]);
  });

  test("mints, lists and revokes a link, and removes a gallery only when asked twice", async () => {
    expect(await run(["--mint", "lee-party", "--download", "--expires", "7"])).toBe(0);
    const link = String(vi.mocked(console.log).mock.calls.at(-1)?.[0]);
    const claims = await verifyToken(link.split("#")[1] ?? "", await importSecret(SECRET));
    expect(claims).toMatchObject({ gallery: "lee-party", download: true });
    expect(await run(["--links", "lee-party"])).toBe(0);
    expect(await run(["--revoke", claims?.id ?? ""])).toBe(0);
    expect(kv.has(`revoked:${claims?.id}`)).toBe(true);

    expect(await run(["--remove", "lee-party"])).toBe(1);
    expect(await t.storage.list("galleries/lee-party/")).not.toEqual([]);
    expect(await run(["--remove", "lee-party", "--yes"])).toBe(0);
    expect(await t.storage.list("galleries/lee-party/")).toEqual([]);
  });

  test("refuses a bad expiry, a folder with no usable name, and no command", async () => {
    await expect(run(["--mint", "lee-party", "--expires", "1.5"])).rejects.toThrow(/whole number/);
    const bad = join(dir, "???");
    execFileSync("mkdir", ["-p", bad]);
    writeFileSync(
      join(bad, "gallery.yaml"),
      "title: X\ndate: 2026-07-01\nparts:\n  - title: P\n    from: x.jpg\n",
    );
    await expect(run(["--make", bad])).rejects.toThrow(/Can't make a gallery id/);
    await expect(run([])).rejects.toThrow(/Give one of/);
  });
  test("lists each link as live, expired or revoked, with the shares of the live ones", async () => {
    const idOf = async (): Promise<string> => {
      const link = printed().at(-1) ?? "";
      return (await verifyToken(link.split("#")[1] ?? "", await importSecret(SECRET)))?.id ?? "";
    };
    await run(["--mint", "lee-party"]);
    const view = await idOf();
    await run(["--mint", "lee-party", "--download", "--expires", "1"]);
    const soon = await idOf();
    await run(["--mint", "lee-party"]);
    const gone = await idOf();
    await run(["--revoke", gone]);
    kv.set(
      `share:${view}:abcdefghijklmnop`,
      JSON.stringify({ n: null, d: true, m: "2026-07-02T00:00:00Z" }),
    );
    kv.set(`share:${view}:qrstuvwxyzabcdef`, "");
    const deleted = { n: 1, d: false, m: "2026-07-02T00:00:00Z", x: "2026-07-02T01:00:00Z" };
    kv.set(`share:${view}:deletedbyaclient`, JSON.stringify(deleted));
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 3 * 86_400_000 });
    vi.mocked(console.log).mockClear();
    await run(["--links", "lee-party"]);
    const lines = printed().join("\n");
    expect(lines).toMatch(new RegExp(`${view} {2}client {2}view .* live`));
    expect(lines).toMatch(/abcdefghijklmnop {2}share {2}download {2}whole gallery {2}2026-07-02/);
    expect(lines).toMatch(/qrstuvwxyzabcdef {2}share {2}view {2}whole gallery/);
    expect(lines).not.toContain("deletedbyaclient");
    expect(lines).toMatch(new RegExp(`${soon} {2}client {2}download .* expired`));
    expect(lines).toMatch(new RegExp(`${gone} .* revoked`));
    // When wrangler can't answer, a link reads as not revoked.
    kvDown = true;
    vi.mocked(console.log).mockClear();
    await run(["--links", "lee-party"]);
    expect(printed().join("\n")).toMatch(new RegExp(`${gone} .* live`));
  });

  test("refuses a bad link id, a bad gallery name, an empty folder and a gallery with no links yet is no error", async () => {
    await expect(run(["--revoke", "short"])).rejects.toThrow(/isn't a link id/);
    await expect(run(["--remove", "Not A Name", "--yes"])).rejects.toThrow(/No gallery/);
    // Running a folder again keeps what was delivered.
    expect(await run(["--make", join(dir, "Lee Party")])).toBe(0);
    expect(await run(["--remove", "lee-party"], async () => true)).toBe(0);
    expect(await run(["--links", "lee-party"])).toBe(0);
    const empty = join(dir, "Empty");
    execFileSync("mkdir", ["-p", empty]);
    writeFileSync(
      join(empty, "gallery.yaml"),
      "title: E\ndate: 2026-07-01\nparts:\n  - title: P\n    from: x.jpg\n",
    );
    await expect(run(["--make", empty])).rejects.toThrow(/no photos/);
    await sharp({ create: { width: 20, height: 20, channels: 3, background: "#000" } })
      .jpeg()
      .toFile(join(empty, "x.jpg"));
    await expect(run(["--make", empty])).rejects.toThrow(/x\.jpg has no capture time/);
  });
});

describe("wranglerEnv", { tags: ["sanity"] }, () => {
  test("drops .env's read-only token, so wrangler uses your login, and keeps the rest", () => {
    expect(
      wranglerEnv({ CLOUDFLARE_API_TOKEN: "read-only", CLOUDFLARE_ACCOUNT_ID: "a", PATH: "/bin" }),
    ).toEqual({ CLOUDFLARE_ACCOUNT_ID: "a", PATH: "/bin" });
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The files a photo's address sends, asked of the client Worker directly in Node with in-memory
// bindings: each size and download, what a browser may keep, download names, and films in pieces.
import { keys } from "@markurtz/media-contract/gallery";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import app from "../../src/index";
import {
  call,
  clientLink,
  GALLERY,
  makeEnv,
  makeShare,
  photo,
  REFUSAL,
  refusal,
  revoke,
  sampleFiles,
} from "../helpers/fakes";

describe("photos", { tags: ["sanity"] }, () => {
  it("serves sizes to any live link, by cookie or header", async () => {
    const env = makeEnv();
    const link = await clientLink(false);
    const res = await call(env, ...photo(link.id, "p1", "web", link.token));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("web p1");
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
    const viaCookie = await call(env, `/clients/api/t/${link.id}/photo/p2/thumb`, {
      headers: { cookie: `l_${link.id}=${link.token}` },
    });
    expect(await viaCookie.text()).toBe("thumb p2");
  });

  it.each([
    ["web-hdr", "hdr p2"],
    ["thumb-hdr", "hdr thumb p2"],
  ])("serves an HDR photo's %s copy, and refuses it for an SDR photo", async (size, body) => {
    const env = makeEnv();
    const link = await clientLink(false);
    const res = await call(env, ...photo(link.id, "p2", size, link.token));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(body);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(await refusal(call(env, ...photo(link.id, "p1", size, link.token)))).toEqual(REFUSAL);
  });

  it("answers an HDR grid copy not made yet with the plain grid copy, so the tile still shows", async () => {
    const files = sampleFiles();
    delete files[keys.hdrThumb("sample", "p2")];
    delete files[keys.hdr("sample", "p2")];
    const env = makeEnv(files);
    const link = await clientLink(false);
    const res = await call(env, ...photo(link.id, "p2", "thumb-hdr", link.token));
    expect([res.status, res.headers.get("content-type"), await res.text()]).toEqual([
      200,
      "image/webp",
      "thumb p2",
    ]);
    // With neither copy there, it is refused like any missing file.
    const bare = sampleFiles();
    delete bare[keys.hdrThumb("sample", "p2")];
    delete bare[keys.size("sample", "thumb", "p2")];
    expect(
      await refusal(call(makeEnv(bare), ...photo(link.id, "p2", "thumb-hdr", link.token))),
    ).toEqual(REFUSAL);
    // The viewer's copy has no stand-in: every HDR photo has had one since it was sent.
    expect(await refusal(call(env, ...photo(link.id, "p2", "web-hdr", link.token)))).toEqual(
      REFUSAL,
    );
  });

  it("refuses a token for another link id, and photos that don't exist", async () => {
    const env = makeEnv();
    const a = await clientLink(true);
    const b = await clientLink(true);
    expect(await refusal(call(env, ...photo(b.id, "p1", "web", a.token)))).toEqual(REFUSAL);
    expect(await refusal(call(env, ...photo(a.id, "nope", "web", a.token)))).toEqual(REFUSAL);
    expect(await refusal(call(env, ...photo(a.id, "p1", "huge", a.token)))).toEqual(REFUSAL);
    expect(await refusal(call(env, ...photo(a.id, "p1", "web")))).toEqual(REFUSAL);
  });

  it("gives originals and the zip only to a link with Download", async () => {
    const env = makeEnv();
    const viewer = await clientLink(false);
    expect(await refusal(call(env, ...photo(viewer.id, "p1", "original", viewer.token)))).toEqual(
      REFUSAL,
    );
    expect(
      await refusal(call(env, `/clients/api/t/${viewer.id}/zip/screen`, { token: viewer.token })),
    ).toEqual(REFUSAL);
    const owner = await clientLink(true);
    const original = await call(env, ...photo(owner.id, "p1", "original", owner.token));
    expect(original.headers.get("content-disposition")).toBe(
      "attachment; filename=\"DSC_0001.jpg\"; filename*=UTF-8''DSC_0001.jpg",
    );
    // An original is sent as what it was stored as; one stored as nothing in particular, as bytes.
    expect(original.headers.get("content-type")).toBe("application/octet-stream");
    const typed = makeEnv(sampleFiles(), { [keys.original("sample", "p1")]: "image/x-canon-cr3" });
    for (const size of ["original", "screen"]) {
      // p1 has its original only, so its full-size download is that file too.
      // oxlint-disable-next-line no-await-in-loop -- one at a time
      const sent = await call(typed, ...photo(owner.id, "p1", size, owner.token));
      expect(sent.headers.get("content-type")).toBe("image/x-canon-cr3");
    }
    expect(
      (await call(env, `/clients/api/t/${owner.id}/zip/screen`, { token: owner.token })).status,
    ).toBe(200);
  });

  it("gives a whole gallery's Share zip and Screen zip by name, and nothing else as a zip", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const zip = async (kind: string) => {
      const res = await call(env, `/clients/api/t/${owner.id}/zip/${kind}`, { token: owner.token });
      return [
        res.status,
        res.headers.get("content-disposition")?.split(";")[1]?.trim(),
        await res.text(),
      ];
    };
    expect(await zip("share")).toEqual([200, 'filename="sample-2048.zip"', "share zip"]);
    expect(await zip("screen")).toEqual([200, 'filename="sample.zip"', "zip"]);
    // Print files never go in a zip, and the old address without a kind is gone.
    expect((await zip("print"))[0]).toBe(403);
    expect((await call(env, `/clients/api/t/${owner.id}/zip`, { token: owner.token })).status).toBe(
      404,
    );
  });

  it("gives a photo's downloads to a link with Download: small, full size, print file", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const get = async (id: string, size: string) => {
      const res = await call(env, ...photo(owner.id, id, size, owner.token));
      return [
        res.status,
        res.headers.get("content-type"),
        res.headers.get("content-disposition")?.split(";")[1]?.trim(),
        await res.text(),
      ];
    };
    expect(await get("p3", "share")).toEqual([
      200,
      "image/jpeg",
      'filename="DSC_0003-2048.jpg"',
      "share p3",
    ]);
    expect(await get("p3", "screen")).toEqual([
      200,
      "image/jpeg",
      'filename="DSC_0003.jpg"',
      "screen p3",
    ]);
    expect(await get("p3", "print")).toEqual([
      200,
      "image/tiff",
      'filename="DSC_0003.tif"',
      "print p3",
    ]);
    // No print file, no print download; a gallery sent before downloads gives its original.
    expect(await refusal(call(env, ...photo(owner.id, "p2", "print", owner.token)))).toEqual(
      REFUSAL,
    );
    expect((await get("p1", "screen"))[3]).toBe("original p1");
    expect(await refusal(call(env, ...photo(owner.id, "p1", "share", owner.token)))).toEqual(
      REFUSAL,
    );
    const viewer = await clientLink(false);
    expect(await refusal(call(env, ...photo(viewer.id, "p3", "screen", viewer.token)))).toEqual(
      REFUSAL,
    );
  });

  it("says how big a download is, and answers HEAD from the file's details alone", async () => {
    const env = makeEnv();
    const get = vi.spyOn(env.PHOTOS, "get");
    const owner = await clientLink(true);
    const zip = `/clients/api/t/${owner.id}/zip/screen`;
    const whole = await call(env, zip, { token: owner.token });
    const size = (await whole.clone().text()).length;
    expect(whole.headers.get("content-length")).toBe(String(size));
    get.mockClear();
    const head = await call(env, zip, { method: "HEAD", token: owner.token });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-length")).toBe(String(size));
    expect(head.headers.get("content-type")).toBe("application/zip");
    expect(await head.text()).toBe("");
    expect(get.mock.calls.map(([key]) => key)).not.toContain(keys.zip(GALLERY.id, "screen"));
    const original = await call(env, ...photo(owner.id, "p1", "original", owner.token));
    expect(original.headers.get("content-length")).toBe(String((await original.text()).length));
  });
});

describe("what browsers may keep", { tags: ["sanity"] }, () => {
  it("a thumbnail or web copy is kept but checked each time, and an unchanged one costs a 304", async () => {
    const env = makeEnv();
    const link = await clientLink(true);
    const first = await call(env, ...photo(link.id, "p1", "thumb", link.token));
    const etag = first.headers.get("etag") ?? "";
    expect(first.headers.get("cache-control")).toBe("private, no-cache");
    const [path, init] = photo(link.id, "p1", "thumb", link.token);
    const again = await call(env, path, { ...init, headers: { "if-none-match": etag } });
    expect(again.status).toBe(304);
    expect(again.headers.get("etag")).toBe(etag);
    expect(await again.text()).toBe("");
    const head = await call(env, path, {
      ...init,
      method: "HEAD",
      headers: { "if-none-match": etag },
    });
    expect([head.status, head.headers.get("etag")]).toEqual([304, etag]);
    // A copy that changed since is sent again.
    const stale = await call(env, path, { ...init, headers: { "if-none-match": '"old"' } });
    expect(stale.status).toBe(200);
    // A weak etag names the same copy; a list of etags or `*` names no one copy, so the file is sent.
    const asked = async (value: string, method = "GET") =>
      (await call(env, path, { ...init, method, headers: { "if-none-match": value } })).status;
    expect(await asked(`W/${etag}`)).toBe(304);
    expect(await asked(`W/${etag}`, "HEAD")).toBe(304);
    expect(await asked(` ${etag} `)).toBe(304);
    expect(await asked(`${etag}, "other"`)).toBe(200);
    expect(await asked("*")).toBe(200);
    expect(await asked("*", "HEAD")).toBe(200);
    // Revoked, the same question is refused: nothing kept outlives the link.
    await revoke(env.LINKS, link.id);
    expect((await call(env, path, { ...init, headers: { "if-none-match": etag } })).status).toBe(
      403,
    );
  });

  it("an original, the zip, a share's preview and a new share's link are never kept", async () => {
    const env = makeEnv();
    const owner = await clientLink(true);
    const share = await makeShare(env, owner, {});
    const made = await call(env, `/clients/api/t/${owner.id}/shares`, {
      method: "POST",
      token: owner.token,
      body: "{}",
    });
    for (const res of [
      await call(env, ...photo(owner.id, "p1", "original", owner.token)),
      await call(env, `/clients/api/t/${owner.id}/zip/screen`, { token: owner.token }),
      await call(env, `/s/${share.token}/preview.jpg`),
      made,
      await call(env, "/clients/api/session", { method: "POST", token: owner.token }),
      await call(env, "/clients/api/nope"),
    ])
      expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("every answer is kept out of search and frames, and over https says to stay on https", async () => {
    const env = makeEnv();
    const res = await call(env, "/clients/api/nope");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive, noimageindex");
    expect(res.headers.get("content-security-policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
    expect(res.headers.get("strict-transport-security")).toBe(
      "max-age=31536000; includeSubDomains",
    );
    const plain = await app.request("http://localhost:8787/clients/api/nope", {}, env);
    expect(plain.headers.get("strict-transport-security")).toBeNull();
  });
});

describe("download names", { tags: ["regression"] }, () => {
  it("keep their accents, with a plain name beside them", async () => {
    const files = sampleFiles();
    const photos = GALLERY.photos.map((p) =>
      p.id === "p1" ? { ...p, file: "Zo\u00eb (1).jpg" } : p,
    );
    files[keys.gallery("accents")] = JSON.stringify({ ...GALLERY, id: "accents", photos });
    files[keys.original("accents", "p1")] = "original";
    const env = makeEnv(files);
    const owner = await clientLink(true, { gallery: "accents" });
    const res = await call(env, ...photo(owner.id, "p1", "original", owner.token));
    expect(res.headers.get("content-disposition")).toBe(
      "attachment; filename=\"Zo___1_.jpg\"; filename*=UTF-8''Zo%C3%AB%20%281%29.jpg",
    );
  });
});

/** The sample gallery with its last photo a film, in a gallery of its own. */
const filmEnv = () => {
  const files = sampleFiles();
  const photos = GALLERY.photos.map((p) =>
    p.id === "p6"
      ? Object.assign({}, p, {
          file: "clip.mov",
          film: { copies: [1080, 2160], duration: "0:05" },
        })
      : p,
  );
  files[keys.gallery("films")] = JSON.stringify({ ...GALLERY, id: "films", photos });
  files[keys.film("films", "p6", 1080)] = "0123456789";
  files[keys.film("films", "p6", 2160)] = "big film";
  return makeEnv(files);
};

/** A viewer of the films gallery, and a request for a range of its first film. */
const filmViewer = async () => {
  const env = filmEnv();
  const viewer = await clientLink(false, { gallery: "films" });
  const [path, init] = photo(viewer.id, "p6", "film-1080", viewer.token);
  const ask = (range: string, method = "GET") =>
    call(env, path, { ...init, method, headers: { range } });
  return { env, viewer, path, init, ask };
};

describe("films", { tags: ["sanity"] }, () => {
  // Which bytes each range names is range.test.ts's table; here, what the route does with one.
  it("plays a film's copies, whole or the piece a player asks for", async () => {
    const { env, viewer, path, init, ask } = await filmViewer();
    const whole = await call(env, path, init);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("content-type")).toBe("video/mp4");
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect(whole.headers.get("cache-control")).toBe("private, no-cache");
    expect(await whole.text()).toBe("0123456789");
    const part = await ask("bytes=2-5");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(part.headers.get("content-length")).toBe("4");
    expect(await part.text()).toBe("2345");
    // One that can't be met says the size; one that can't be read is no range at all.
    const past = await ask("bytes=20-");
    expect([past.status, past.headers.get("content-range")]).toEqual([416, "bytes */10"]);
    const odd = await ask("bytes=5-2");
    expect([odd.status, await odd.text()]).toEqual([200, "0123456789"]);
    expect(
      await (await call(env, ...photo(viewer.id, "p6", "film-2160", viewer.token))).text(),
    ).toBe("big film");
  });

  it("a HEAD with a range reads no body, and a range held for another copy gets the whole film", async () => {
    const { env, path, init, ask } = await filmViewer();
    const etag = (await call(env, path, init)).headers.get("etag") ?? "";
    // HEAD with a range says what a GET would send.
    const get = vi.spyOn(env.PHOTOS, "get");
    const head = await ask("bytes=2-5", "HEAD");
    expect([head.status, head.headers.get("content-range")]).toEqual([206, "bytes 2-5/10"]);
    expect(get).not.toHaveBeenCalled();
    const resume = (ifRange: string) =>
      call(env, path, { ...init, headers: { range: "bytes=2-5", "if-range": ifRange } });
    expect((await resume('"another"')).status).toBe(200);
    expect((await resume(etag)).status).toBe(206);
  });

  it("a film that can't be read is the server's failure, and one deleted meanwhile is refused", async () => {
    const { env, ask } = await filmViewer();
    // The gallery is read and kept first, so the reads that fail below are the film's.
    expect((await ask("bytes=2-5")).status).toBe(206);
    const get = vi.spyOn(env.PHOTOS, "get");
    // A failure that isn't about the range stays the server's, says nothing more, and is logged.
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    onTestFinished(() => logged.mockRestore());
    get.mockRejectedValueOnce(new Error("R2 is down"));
    const down = await ask("bytes=2-5");
    expect(logged).toHaveBeenCalledWith(new Error("R2 is down"));
    expect(down.status).toBe(500);
    expect(down.headers.get("cache-control")).toBe("private, no-store");
    expect(await down.json()).toEqual({ error: "Something went wrong." });
    // A film deleted between the two reads is refused like any missing one.
    get.mockResolvedValueOnce(null);
    expect((await ask("bytes=2-5")).status).toBe(403);
  });

  it("a whole film is one read, and an unchanged one costs a 304", async () => {
    const env = filmEnv();
    const viewer = await clientLink(false, { gallery: "films" });
    const [path, init] = photo(viewer.id, "p6", "film-1080", viewer.token);
    // The gallery is read first, so only the film's own reads are counted after.
    const first = await call(env, path, init);
    const etag = first.headers.get("etag") ?? "";
    const head = vi.spyOn(env.PHOTOS, "head");
    const get = vi.spyOn(env.PHOTOS, "get");
    expect(await (await call(env, path, init)).text()).toBe("0123456789");
    expect([head.mock.calls.length, get.mock.calls.length]).toEqual([0, 1]);
    const again = await call(env, path, { ...init, headers: { "if-none-match": etag } });
    expect([again.status, again.headers.get("etag"), await again.text()]).toEqual([304, etag, ""]);
    expect(again.headers.get("cache-control")).toBe("private, no-cache");
    const asked = await call(env, path, {
      ...init,
      method: "HEAD",
      headers: { "if-none-match": etag },
    });
    expect(asked.status).toBe(304);
    const plain = await call(env, path, { ...init, method: "HEAD" });
    expect([plain.status, plain.headers.get("accept-ranges")]).toEqual([200, "bytes"]);
    expect(plain.headers.get("content-length")).toBe("10");
    // A copy that changed since is sent whole.
    const stale = await call(env, path, { ...init, headers: { "if-none-match": '"old"' } });
    expect([stale.status, await stale.text()]).toEqual([200, "0123456789"]);
  });

  it("reads an If-Range with spaces around it, and never sends a piece of a film replaced meanwhile", async () => {
    const env = filmEnv();
    const viewer = await clientLink(false, { gallery: "films" });
    const [path, init] = photo(viewer.id, "p6", "film-1080", viewer.token);
    const etag = (await call(env, path, init)).headers.get("etag") ?? "";
    const resume = await call(env, path, {
      ...init,
      headers: { range: "bytes=2-5", "if-range": ` ${etag} ` },
    });
    expect([resume.status, await resume.text()]).toEqual([206, "2345"]);
    // The film is described, then replaced before its piece is read: the piece asked of the old
    // copy isn't cut from the new one, which is sent whole.
    const head = vi.spyOn(env.PHOTOS, "head");
    head.mockResolvedValueOnce({ size: 4, etag: "old", httpEtag: '"old"' } as R2Object);
    const get = vi.spyOn(env.PHOTOS, "get");
    const swapped = await call(env, path, { ...init, headers: { range: "bytes=1-2" } });
    expect([swapped.status, swapped.headers.get("content-range")]).toEqual([200, null]);
    expect(swapped.headers.get("content-length")).toBe("10");
    expect(await swapped.text()).toBe("0123456789");
    expect(get.mock.calls[0]?.[1]).toEqual({
      range: { offset: 1, length: 2 },
      onlyIf: { etagMatches: "old" },
    });
    // One deleted before that second read is refused like any missing film.
    head.mockResolvedValueOnce({ size: 4, etag: "old", httpEtag: '"old"' } as R2Object);
    get.mockResolvedValueOnce({ size: 4, etag: "new", httpEtag: '"new"' } as R2ObjectBody);
    get.mockResolvedValueOnce(null);
    expect((await call(env, path, { ...init, headers: { range: "bytes=1-2" } })).status).toBe(403);
  });

  it("describes the whole film for a HEAD whose range is no range, and refuses a piece of a film that is gone", async () => {
    const env = filmEnv();
    const viewer = await clientLink(false, { gallery: "films" });
    const [path, init] = photo(viewer.id, "p6", "film-1080", viewer.token);
    expect((await call(env, path, init)).status).toBe(200);
    const get = vi.spyOn(env.PHOTOS, "get");
    const head = await call(env, path, {
      ...init,
      method: "HEAD",
      headers: { range: "bytes=5-2" },
    });
    expect([head.status, head.headers.get("content-range"), await head.text()]).toEqual([
      200,
      null,
      "",
    ]);
    expect(head.headers.get("accept-ranges")).toBe("bytes");
    expect(get).not.toHaveBeenCalled();
    // The gallery lists the film, but its file has left the bucket.
    vi.spyOn(env.PHOTOS, "head").mockResolvedValueOnce(null);
    const gone = await call(env, path, { ...init, headers: { range: "bytes=2-5" } });
    expect(gone.status).toBe(403);
    expect(get).not.toHaveBeenCalled();
  });

  it("refuses a copy the film doesn't have, and a film address for a photo", async () => {
    const env = filmEnv();
    const viewer = await clientLink(false, { gallery: "films" });
    expect((await call(env, ...photo(viewer.id, "p6", "film-720", viewer.token))).status).toBe(403);
    expect((await call(env, ...photo(viewer.id, "p1", "film-1080", viewer.token))).status).toBe(
      403,
    );
    const files = sampleFiles();
    const photos = GALLERY.photos.map((p) =>
      p.id === "p6" ? Object.assign({}, p, { film: { copies: [1080], duration: "0:05" } }) : p,
    );
    files[keys.gallery("gone")] = JSON.stringify({ ...GALLERY, id: "gone", photos });
    const missing = await clientLink(false, { gallery: "gone" });
    expect(
      (await call(makeEnv(files), ...photo(missing.id, "p6", "film-1080", missing.token))).status,
    ).toBe(403);
  });
});

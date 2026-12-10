// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
// A real file missing from the media host (media plan N-024, check N-091): the deploy build fails,
// and every other build shows the placeholder and warns.
import { describe, expect, test, vi } from "vitest";
import { DEPLOY_BUILD } from "../../src/lib/config";
import { checkMedia, loadSource, remoteMediaFiles } from "../../src/lib/og";

const answer =
  (status: number): typeof fetch =>
  async () =>
    new Response(status === 200 ? new Uint8Array([1, 2, 3]) : null, { status });
const offline: typeof fetch = async () => {
  throw new TypeError("fetch failed");
};
/** A media host with only a/480-00000000.webp on it. */
const there: typeof fetch = async (input) =>
  new Response(null, { status: String(input).endsWith("a/480-00000000.webp") ? 200 : 404 });
const PHOTO_URL = "https://media.test/studio/antarctica/02/2400-3fa9c2e1.webp";

describe("a missing media file", () => {
  test("a test build is not the deploy build", () => {
    expect(DEPLOY_BUILD).toBe(false);
  });

  test("the deploy build fails on a missing file, or on no answer", async () => {
    await expect(
      loadSource({ url: PHOTO_URL }, { strict: true, fetcher: answer(404) }),
    ).rejects.toThrow(/missing from the media host \(404\).*deploy build/);
    await expect(
      loadSource({ url: PHOTO_URL }, { strict: true, fetcher: offline }),
    ).rejects.toThrow(/no answer/);
  });

  test("any other build shows the placeholder and warns", async () => {
    const warn = vi.fn<(message: string) => void>();
    const placeholder = await loadSource(
      { url: PHOTO_URL },
      { strict: false, fetcher: answer(404), warn },
    );
    expect(placeholder.toString("utf8")).toContain("<svg");
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/missing.*showing the placeholder/));
    // With no media host set at all, too.
    await expect(
      loadSource({ url: "studio/antarctica/02/2400-3fa9c2e1.webp" }, { strict: false, warn }),
    ).resolves.toBeInstanceOf(Buffer);
    await expect(
      loadSource({ url: "studio/antarctica/02/2400-3fa9c2e1.webp" }, { strict: true }),
    ).rejects.toThrow(/PUBLIC_MEDIA_BASE/);
  });

  test("a file that is there is used", async () => {
    const body = await loadSource({ url: PHOTO_URL }, { strict: true, fetcher: answer(200) });
    expect([...body]).toEqual([1, 2, 3]);
  });

  test("the deploy check names every missing file", async () => {
    const files = ["a/480-00000000.webp", "a/960-00000000.webp", "f/video-00000000.mp4"];
    await expect(
      checkMedia({ strict: true, fetcher: there }, files, "https://media.test/"),
    ).rejects.toThrow("Missing from the media host: a/960-00000000.webp, f/video-00000000.mp4");
    const warn = vi.fn<(message: string) => void>();
    expect(
      await checkMedia({ strict: false, fetcher: there, warn }, files, "https://media.test/"),
    ).toEqual(["a/960-00000000.webp", "f/video-00000000.mp4"]);
    expect(warn).toHaveBeenCalledTimes(1);
    await expect(checkMedia({ strict: true }, files, "")).rejects.toThrow(
      /PUBLIC_MEDIA_BASE is not set/,
    );
  });

  test("placeholders and photos kept in the repo are never checked", () => {
    expect(
      remoteMediaFiles().filter((f) => /^(site\/avatar|studio\/antarctica\/02)\//.test(f)),
    ).toEqual([]);
  });
});

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// One link-preview image per photo or film page: a path per key with its folders as
// dashes, and a JPEG for each. A checked build looks at the media host first.
import { describe, expect, test, vi } from "vitest";
import { flatKey } from "@markurtz/media-contract/files";
import { ogKeys } from "../../../../../src/lib/og";

const page = async (check: boolean) => {
  vi.resetModules();
  const checkMedia = vi.fn<(options: { strict: boolean }) => Promise<undefined>>(
    async () => undefined,
  );
  vi.doMock("../../../../../src/lib/config", async (real) => ({
    ...(await real<object>()),
    MEDIA_CHECK: check,
  }));
  vi.doMock("../../../../../src/lib/og", async (real) => ({
    ...(await real<object>()),
    checkMedia,
  }));
  const mod = await import("../../../../../src/pages/media/og/[key].jpg");
  vi.doUnmock("../../../../../src/lib/config");
  vi.doUnmock("../../../../../src/lib/og");
  return { mod, checkMedia };
};

describe("getStaticPaths", { tags: ["sanity"] }, () => {
  test("gives each key a dashed path; a build that doesn't check the media host skips it", async () => {
    const { mod, checkMedia } = await page(false);
    const paths = await mod.getStaticPaths();
    expect(paths.map((p) => p.props.key)).toEqual(ogKeys());
    expect(paths.map((p) => p.params.key)).toEqual(ogKeys().map(flatKey));
    expect(checkMedia).not.toHaveBeenCalled();
  });

  test("a checked build (the deploy's, or CI's) checks every real file strictly first", async () => {
    const { mod, checkMedia } = await page(true);
    await mod.getStaticPaths();
    expect(checkMedia).toHaveBeenCalledWith({ strict: true });
  });

  test("a checked build with a file missing from the media host stops, with no path given", async () => {
    const { mod, checkMedia } = await page(true);
    checkMedia.mockRejectedValueOnce(new Error("2 files are not on the media host"));
    await expect(mod.getStaticPaths()).rejects.toThrow("2 files are not on the media host");
  });
});

describe("GET", { tags: ["sanity"] }, () => {
  test("serves a JPEG for a key", async () => {
    const { mod } = await page(false);
    const res = await mod.GET({ props: { key: ogKeys()[0] } } as never);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
  });
});

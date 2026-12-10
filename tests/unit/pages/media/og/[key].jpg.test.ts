// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// One link-preview image per photo or film page (N-145): a path per key with its folders as
// dashes, and a JPEG for each. The deploy build checks the media host first.
import { describe, expect, test, vi } from "vitest";
import { flatKey } from "../../../../../src/lib/media-files";
import { ogKeys } from "../../../../../src/lib/og";

const page = async (deploy: boolean) => {
  vi.resetModules();
  const checkMedia = vi.fn<(options: { strict: boolean }) => Promise<undefined>>(
    async () => undefined,
  );
  vi.doMock("../../../../../src/lib/config", async (real) => ({
    ...(await real<object>()),
    DEPLOY_BUILD: deploy,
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
  test("gives each key a dashed path; a preview build skips the media check", async () => {
    const { mod, checkMedia } = await page(false);
    const paths = await mod.getStaticPaths();
    expect(paths.map((p) => p.props.key)).toEqual(ogKeys());
    expect(paths.map((p) => p.params.key)).toEqual(ogKeys().map(flatKey));
    expect(checkMedia).not.toHaveBeenCalled();
  });

  test("a deploy build checks every photo and film strictly first", async () => {
    const { mod, checkMedia } = await page(true);
    await mod.getStaticPaths();
    expect(checkMedia).toHaveBeenCalledWith({ strict: true });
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

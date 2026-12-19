// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The integrations: the sprite is served everywhere, the gallery only under `astro dev`.
import { describe, expect, test, vi } from "vitest";
import { GALLERY_PATH, iconGallery, iconSprite } from "../../../src/astro/integration";
import { GET } from "../../../src/astro/sprite";
import { SPRITE_FILE } from "../../../src/astro/sprite-file";
import { sprite } from "../../../src/index";

type Setup = (options: { command: string; injectRoute: (route: unknown) => void }) => void;
const setup = iconGallery().hooks["astro:config:setup"] as unknown as Setup;

describe("iconGallery", { tags: ["sanity"] }, () => {
  test("adds the gallery page while astro dev runs", () => {
    const injectRoute = vi.fn<(route: unknown) => void>();
    setup({ command: "dev", injectRoute });
    expect(injectRoute).toHaveBeenCalledWith(
      expect.objectContaining({ pattern: GALLERY_PATH, prerender: false }),
    );
    expect(
      String((injectRoute.mock.calls[0]?.[0] as { entrypoint?: unknown } | undefined)?.entrypoint),
    ).toMatch(/Gallery\.astro$/);
  });

  test.each(["build", "preview"])("adds nothing for astro %s", (command) => {
    const injectRoute = vi.fn<(route: unknown) => void>();
    setup({ command, injectRoute });
    expect(injectRoute).not.toHaveBeenCalled();
  });
});

describe("iconSprite", { tags: ["sanity"] }, () => {
  test.each(["dev", "build"])("serves the sprite at its hashed name for astro %s", (command) => {
    const injectRoute = vi.fn<(route: unknown) => void>();
    const hook = iconSprite().hooks["astro:config:setup"] as unknown as Setup;
    hook({ command, injectRoute });
    expect(injectRoute).toHaveBeenCalledWith(
      expect.objectContaining({ pattern: `/${SPRITE_FILE}`, prerender: true }),
    );
    expect(SPRITE_FILE).toMatch(/^_astro\/icons\.[0-9a-f]{10}\.svg$/);
  });

  test("the route answers with the sprite as SVG", async () => {
    const res = await (GET as unknown as () => Response)();
    expect(res.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    // Its name changes with its content, so a copy is good for good (in dev; the site's own headers
    // file says so for the built file).
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(await res.text()).toBe(sprite());
  });
});

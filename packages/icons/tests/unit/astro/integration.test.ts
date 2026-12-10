// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The icon gallery integration (N-077): the page is added under `astro dev` and never in a build.
import { describe, expect, test, vi } from "vitest";
import { GALLERY_PATH, iconGallery } from "../../../src/astro/integration";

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

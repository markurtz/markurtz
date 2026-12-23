// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The dev toolbar app: Astro's calls wired to the mounted panel.
import { afterEach, describe, expect, test, vi } from "vitest";

const mounted = {
  toggled: vi.fn<(open: boolean) => void>(),
  start: vi.fn<() => void>(),
  closing: vi.fn<() => boolean>(() => false),
  holdReload: vi.fn<() => boolean>(() => true),
};
const mount = vi.fn<(canvas: unknown, host: unknown) => typeof mounted>(() => mounted);
vi.mock("../../../../src/site/panel/mount.tsx", () => ({ CHANGED_EVENT: "manage:changed", mount }));
vi.mock("astro/toolbar", () => ({ defineToolbarApp: (app: unknown) => app }));

afterEach(() => {
  vi.clearAllMocks();
});

interface App {
  init: (canvas: unknown, app: unknown, server: unknown) => void;
  beforeTogglingOff: () => boolean;
}

describe("the toolbar app", { tags: ["smoke"] }, () => {
  test("closes freely before it starts", async () => {
    vi.resetModules();
    const app = (await import("../../../../src/site/panel/toolbar.ts")).default as unknown as App;
    expect(app.beforeTogglingOff()).toBe(true);
  });

  test("mounts the panel, passes Astro's toggles and the channel's changes, and asks before closing", async () => {
    vi.resetModules();
    const app = (await import("../../../../src/site/panel/toolbar.ts")).default as unknown as App;
    const toggleState = vi.fn<(o: { state: boolean }) => void>();
    let toggled: ((e: { state: boolean }) => void) | undefined;
    let heard: ((data: { file: string }) => void) | undefined;
    const server = {
      on: vi.fn<(event: string, fn: typeof heard) => void>((_e, fn) => {
        heard = fn;
      }),
    };
    app.init("canvas", { toggleState, onToggled: (fn: typeof toggled) => (toggled = fn) }, server);
    expect(mount.mock.calls[0]?.[0]).toBe("canvas");
    expect(mounted.start).toHaveBeenCalled();
    const host = mount.mock.calls[0]?.[1] as {
      toggle: (s: boolean) => void;
      listen: (h: (f: string) => void) => void;
      reload: () => void;
    };
    const reload = vi.fn<() => void>();
    vi.stubGlobal("location", { reload });
    host.reload();
    expect(reload).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
    host.toggle(true);
    expect(toggleState).toHaveBeenCalledWith({ state: true });
    const files: string[] = [];
    host.listen((f) => files.push(f));
    expect(server.on.mock.calls[0]?.[0]).toBe("manage:changed");
    heard?.({ file: "a/page.yaml" });
    expect(files).toEqual(["a/page.yaml"]);
    toggled?.({ state: false });
    expect(mounted.toggled).toHaveBeenCalledWith(false);
    expect(app.beforeTogglingOff()).toBe(false);
  });
});

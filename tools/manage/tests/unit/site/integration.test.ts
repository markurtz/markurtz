// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Site manager's Astro integration: in a dev server, one toolbar app, the tool's own addresses
// ahead of the site's, the media base at the tool, and news of changed content; in a build, nothing.
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import {
  APP_ID,
  BASE,
  CHANGED,
  ICON,
  isOwn,
  PANEL_DIR,
  panelJsx,
  type Manager,
  siteManager,
} from "../../../src/site/integration.ts";

const CONTENT = "/repo/apps/web/src/content";

/** The integration's hooks, run as Astro runs them, with what each was handed. */
const run = (command: "dev" | "build") => {
  const handle = vi.fn<Manager["handle"]>();
  const integration = siteManager({
    handle,
    mediaBase: "http://127.0.0.1:5180/_manage/media/",
    content: CONTENT,
  });
  const addDevToolbarApp = vi.fn<(app: unknown) => void>();
  const updateConfig = vi.fn<(config: unknown) => void>();
  const setup = integration.hooks["astro:config:setup"] as (o: unknown) => void;
  setup({ command, addDevToolbarApp, updateConfig });
  return { integration, handle, addDevToolbarApp, updateConfig };
};

describe("the integration", { tags: ["smoke"] }, () => {
  test("adds one toolbar app and the panel's build settings in a dev server", () => {
    const { addDevToolbarApp, updateConfig } = run("dev");
    expect(addDevToolbarApp).toHaveBeenCalledWith({
      id: APP_ID,
      name: "Site manager",
      icon: ICON,
      entrypoint: new URL("../../../src/site/panel/toolbar.ts", import.meta.url),
    });
    const config = updateConfig.mock.calls[0]?.[0] as {
      devToolbar: unknown;
      vite: { define: unknown; optimizeDeps: { entries: unknown } };
    };
    expect(config.devToolbar).toEqual({ enabled: true });
    expect(config.vite.define).toEqual({
      "import.meta.env.PUBLIC_MEDIA_BASE": '"http://127.0.0.1:5180/_manage/media/"',
    });
    expect(config.vite.optimizeDeps.entries).toEqual([`${PANEL_DIR}toolbar.ts`]);
    expect(ICON).toContain("<svg");
  });

  test("does nothing in a build", () => {
    const { addDevToolbarApp, updateConfig } = run("build");
    expect(addDevToolbarApp).not.toHaveBeenCalled();
    expect(updateConfig).not.toHaveBeenCalled();
  });

  test("answers the tool's own addresses ahead of the site's, and tells the panel of changed content", async () => {
    const { integration, handle } = run("dev");
    type Use = (req: { url?: string }, res: object, next: () => void) => void;
    const uses: Use[] = [];
    const stack: { route: string; handle: Use }[] = [];
    const heard: Record<string, (file: string) => void> = {};
    const watcher = {
      on: (event: string, f: (file: string) => void) => {
        heard[event] = f;
        return watcher;
      },
    };
    const send = vi.fn<(event: string, data: unknown) => void>();
    const setup = integration.hooks["astro:server:setup"] as (o: unknown) => Promise<void>;
    await setup({
      server: { middlewares: { use: (f: Use) => uses.push(f), stack }, watcher },
      toolbar: { send },
    });
    const next = vi.fn<() => void>();
    const res = {};
    uses[0]?.({ url: `${BASE}/api/site/page` }, res, next);
    expect(handle).toHaveBeenCalledWith({ url: `${BASE}/api/site/page` }, res);
    uses[0]?.({ url: "/studio/" }, res, next);
    expect(next).toHaveBeenCalledOnce();
    // The client Worker's addresses go first of all, ahead of the site's.
    const workers = stack[0]?.handle;
    workers?.({ url: "/clients/api/session" }, res, next);
    expect(handle).toHaveBeenCalledWith({ url: "/clients/api/session" }, res);
    workers?.({ url: "/s/abc" }, res, next);
    expect(handle).toHaveBeenCalledWith({ url: "/s/abc" }, res);
    // The share page's shell is the site's own.
    workers?.({ url: "/s/" }, res, next);
    workers?.({ url: `${BASE}/api/site/page` }, res, next);
    expect(next).toHaveBeenCalledTimes(3);
    heard["change"]?.(join(CONTENT, "about/page.yaml"));
    heard["add"]?.(join(CONTENT, "lab/x/media.yaml"));
    heard["unlink"]?.("/repo/apps/web/src/pages/index.astro");
    heard["unlink"]?.(`${CONTENT}-old/x.yaml`);
    expect(send.mock.calls).toEqual([
      [CHANGED, { file: "about/page.yaml" }],
      [CHANGED, { file: "lab/x/media.yaml" }],
    ]);
  });

  test("a Cooklang file changed drops what the server ran and reloads the page", async () => {
    const { integration } = run("dev");
    const heard: Record<string, (file: string) => void> = {};
    const watcher = {
      on: (event: string, f: (file: string) => void) => {
        heard[event] = f;
        return watcher;
      },
    };
    const invalidateAll = vi.fn<() => void>();
    const ws = { send: vi.fn<(payload: unknown) => void>() };
    const setup = integration.hooks["astro:server:setup"] as (o: unknown) => Promise<void>;
    const server = {
      middlewares: { use: vi.fn<(f: unknown) => void>(), stack: [] },
      watcher,
      ws,
      environments: { ssr: { moduleGraph: { invalidateAll } } },
    };
    await setup({ server, toolbar: { send: vi.fn<(event: string, data: unknown) => void>() } });
    heard["change"]?.(join(CONTENT, "about/page.yaml"));
    expect(ws.send).not.toHaveBeenCalled();
    heard["change"]?.(join(CONTENT, "lab/recipes/biscuits/recipe.cook"));
    expect(invalidateAll).toHaveBeenCalledOnce();
    expect(ws.send).toHaveBeenCalledWith({ type: "full-reload", path: "*" });
    await setup({
      server: { ...server, environments: undefined },
      toolbar: { send: vi.fn<(event: string, data: unknown) => void>() },
    });
    heard["add"]?.(join(CONTENT, "lab/projects/bench/guide.cook"));
    expect(ws.send).toHaveBeenCalledTimes(2);
  });

  test("puts the client Worker's addresses first once the dev server listens", async () => {
    const integration = siteManager({
      handle: vi.fn<Manager["handle"]>(),
      mediaBase: "/m/",
      content: CONTENT,
    });
    const setup = integration.hooks["astro:server:setup"] as (o: unknown) => Promise<void>;
    const watcher = { on: () => watcher };
    const stack: unknown[] = ["astro"];
    const heard: Record<string, () => void> = {};
    const server = {
      middlewares: { use: vi.fn<(f: unknown) => void>(), stack },
      watcher,
      httpServer: {
        listening: true,
        once: (event: string, f: () => void) => {
          heard[event] = f;
        },
      },
    };
    await setup({ server, toolbar: { send: vi.fn<(event: string, data: unknown) => void>() } });
    // The Worker's addresses go in front only once Astro has put its own there.
    expect(stack).toEqual(["astro"]);
    heard["listening"]?.();
    expect(stack).toHaveLength(2);
    expect(stack[1]).toBe("astro");
    // With no HTTP server, they go first at once.
    const bare = {
      ...server,
      middlewares: { use: vi.fn<(f: unknown) => void>(), stack: ["astro"] },
    };
    await setup({
      server: { ...bare, httpServer: null },
      toolbar: { send: vi.fn<(event: string, data: unknown) => void>() },
    });
    expect(bare.middlewares.stack).toHaveLength(2);
    expect(bare.middlewares.stack[1]).toBe("astro");
  });

  test("knows its own addresses", () => {
    expect(isOwn(BASE)).toBe(true);
    expect(isOwn(`${BASE}/start?key=x`)).toBe(true);
    expect(isOwn(`${BASE}?key=x`)).toBe(true);
    expect(isOwn("/_managed/")).toBe(false);
    expect(isOwn("/")).toBe(false);
    expect(isOwn(undefined)).toBe(false);
  });

  test("compiles the panel's own TSX with React's runtime, and nothing else", async () => {
    const plugin = panelJsx("/panel/");
    const transform = plugin.transform as (
      code: string,
      id: string,
    ) => Promise<{ code: string; map?: unknown } | null>;
    expect(await transform("const a = <b />;", "/site/x.tsx")).toBeNull();
    expect(await transform("const a = 1;", "/panel/x.ts")).toBeNull();
    const out = await transform("export const a = <b>hi</b>;", "/panel/x.tsx");
    expect(out?.code).toContain('from "react/jsx-runtime"');
    expect(out?.map).toBeDefined();
    expect(plugin.enforce).toBe("pre");
  });
});

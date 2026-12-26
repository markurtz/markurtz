// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Site manager's Astro integration: in a dev server, one toolbar app, the tool's own addresses
// ahead of the site's, the media base at the tool, and news of changed content; in a build, nothing.
import type { Server } from "node:http";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { HOLD_SCRIPT } from "../../../src/site/keys.ts";
import {
  APP_ID,
  BASE,
  type Channel,
  CHANGED,
  catcherOf,
  checkerOf,
  CONTENT_CHANGED,
  CONTENT_MODULES,
  dockedCss,
  dropContent,
  ICON,
  isOwn,
  originOf,
  PANEL_DIR,
  pageUrl,
  panelJsx,
  problemOf,
  rereadsOf,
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
  const injectScript = vi.fn<(stage: string, code: string) => void>();
  const setup = integration.hooks["astro:config:setup"] as (o: unknown) => void;
  setup({ command, addDevToolbarApp, injectScript, updateConfig });
  return { integration, handle, addDevToolbarApp, injectScript, updateConfig };
};

describe("the integration", { tags: ["smoke"] }, () => {
  test("adds one toolbar app and the panel's build settings in a dev server", () => {
    const { addDevToolbarApp, injectScript, updateConfig } = run("dev");
    expect(injectScript).toHaveBeenCalledWith("head-inline", HOLD_SCRIPT);
    expect(addDevToolbarApp).toHaveBeenCalledWith({
      id: APP_ID,
      name: "Site manager",
      icon: ICON,
      entrypoint: new URL("../../../src/site/panel/toolbar.ts", import.meta.url),
    });
    const config = updateConfig.mock.calls[0]?.[0] as {
      devToolbar: unknown;
      vite: {
        define: unknown;
        optimizeDeps: { entries: unknown };
        server: { cors: unknown; fs: { deny: string[] } };
      };
    };
    expect(config.devToolbar).toEqual({ enabled: true });
    // No other site in the browser may read the dev server, nor it serve .env or the tool's own
    // settings and client store.
    expect(config.vite.server.cors).toBe(false);
    expect(config.vite.server.fs.deny).toEqual(
      expect.arrayContaining([".env", ".env.*", "**/.git/**", "**/.local/**", "**/.clients/**"]),
    );
    expect(config.vite.define).toEqual({
      "import.meta.env.PUBLIC_MEDIA_BASE": '"http://127.0.0.1:5180/_manage/media/"',
    });
    expect(config.vite.optimizeDeps.entries).toEqual([`${PANEL_DIR}toolbar.ts`]);
    expect(ICON).toContain("<svg");
  });

  test("does nothing in a build", () => {
    const { addDevToolbarApp, injectScript, updateConfig } = run("build");
    expect(injectScript).not.toHaveBeenCalled();
    expect(addDevToolbarApp).not.toHaveBeenCalled();
    expect(updateConfig).not.toHaveBeenCalled();
  });

  test("answers the tool's own addresses ahead of the site's, and tells the panel of changed content", async () => {
    const { integration, handle } = run("dev");
    type Use = (req: { url?: string }, res: object, next: () => void) => void;
    const uses: Use[] = [];
    const stack: { route: string; handle: Use }[] = [];
    const ws = { send: vi.fn<(p: unknown) => void>() };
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
      server: { middlewares: { use: (f: Use) => uses.push(f), stack }, watcher, ws },
      toolbar: { send },
    });
    const next = vi.fn<() => void>();
    const res = {};
    uses[0]?.({ url: `${BASE}/api/site/page` }, res, next);
    expect(handle).toHaveBeenCalledWith({ url: `${BASE}/api/site/page` }, res);
    uses[0]?.({ url: "/studio/" }, res, next);
    expect(next).toHaveBeenCalledOnce();
    // The client Worker's addresses go first of all, ahead of the site's.
    const workers = stack[1]?.handle;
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
    // What reaches the browser: the channel's own send, which the page check wraps.
    const send = vi.fn<(payload: unknown) => void>();
    const ws = { send };
    const setup = integration.hooks["astro:server:setup"] as (o: unknown) => Promise<void>;
    const server = {
      middlewares: { use: vi.fn<(f: unknown) => void>(), stack: [] },
      watcher,
      ws,
      environments: { ssr: { moduleGraph: { invalidateAll } } },
    };
    await setup({ server, toolbar: { send: vi.fn<(event: string, data: unknown) => void>() } });
    heard["change"]?.(join(CONTENT, "about/page.yaml"));
    expect(send).not.toHaveBeenCalled();
    heard["change"]?.(join(CONTENT, "lab/recipes/biscuits/recipe.cook"));
    expect(invalidateAll).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith({ type: "full-reload", path: "*" });
    // A recipe's page document too: the site reads the recipes' folders itself.
    heard["change"]?.(join(CONTENT, "lab/recipes/biscuits/page.yaml"));
    expect(invalidateAll).toHaveBeenCalledTimes(2);
    await setup({
      server: { ...server, environments: undefined },
      toolbar: { send: vi.fn<(event: string, data: unknown) => void>() },
    });
    heard["add"]?.(join(CONTENT, "lab/projects/bench/guide.cook"));
    expect(send).toHaveBeenCalledTimes(3);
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
      ws: { send: vi.fn<(p: unknown) => void>() },
    };
    await setup({ server, toolbar: { send: vi.fn<(event: string, data: unknown) => void>() } });
    // The Worker's addresses go in front only once Astro has put its own there.
    expect(stack).toEqual(["astro"]);
    heard["listening"]?.();
    // With them the count of pages being drawn, and the failing pages' toolbar (heads.ts), also
    // ahead of Astro's.
    expect(stack).toHaveLength(4);
    expect(stack[3]).toBe("astro");
    // With no HTTP server, they go first at once.
    const bare = {
      ...server,
      middlewares: { use: vi.fn<(f: unknown) => void>(), stack: ["astro"] },
    };
    await setup({
      server: { ...bare, httpServer: null },
      toolbar: { send: vi.fn<(event: string, data: unknown) => void>() },
    });
    expect(bare.middlewares.stack).toHaveLength(4);
    expect(bare.middlewares.stack[3]).toBe("astro");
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

  test("asks the page's root for the site's own width rules, in a dev server only", () => {
    const plugin = dockedCss("/panel/");
    const transform = plugin.transform as (
      code: string,
      id: string,
    ) => { code: string; map: null } | null;
    const css = "@media (min-width: 40rem) { a { width: 50vw; } }";
    expect(plugin.apply).toBe("serve");
    expect(transform(css, "/site/a.css")?.code).toContain("@container");
    expect(transform(css, "/site/a.astro?astro&type=style&lang.css")?.code).toContain("@container");
    for (const id of [
      "/site/a.ts",
      "/site/a.css?inline",
      "/panel/kit.css",
      "/repo/node_modules/pkg/a.css",
      `/repo${join("/", "node_modules", "pkg", "b.css")}`,
    ])
      expect(transform(css, id)).toBeNull();
    expect(transform("a { color: red; }", "/site/b.css")).toBeNull();
  });
});

/** A channel as Vite's, recording what reaches the browser. */
const channel = () => {
  const sent: unknown[][] = [];
  const ch: Channel = {
    send: (...args: unknown[]) => {
      sent.push(args);
    },
  };
  return { ch, sent };
};

/**
 * A dev server of four pages: one drawn, one failing with an error after, one failing quiet, one
 * failing with its problem on the page.
 */
const site = (ch: Channel): typeof fetch =>
  (async (url: URL) => {
    if (url.pathname === "/broken/") {
      setTimeout(
        () =>
          ch.send({
            type: "error",
            err: {
              message: "coffee-table: gear: &quot;No such saw&quot;\n  isn&#39;t in Toolkit",
            },
          }),
        20,
      );
      return new Response("<title>ContentError</title>", { status: 500 });
    }
    if (url.pathname === "/quiet/") return new Response(null, { status: 500 });
    if (url.pathname === "/told/")
      return new Response("<pre>gear: &quot;No such saw&quot; isn&#39;t in Toolkit</pre>", {
        status: 500,
      });
    if (url.pathname === "/down/") throw new TypeError("fetch failed");
    return new Response("<p>ok</p>");
  }) as typeof fetch;

/** An environment of the dev server, as far as the drop reads it: its modules by name. */
const environment = (has: readonly string[], runs: readonly string[] | undefined) => {
  const invalidated: unknown[][] = [];
  const ranDropped: string[] = [];
  const sent: unknown[][] = [];
  return {
    invalidated,
    ranDropped,
    sent,
    env: {
      moduleGraph: {
        getModuleById: (id: string) => (has.includes(id) ? { id } : undefined),
        invalidateModule: (...args: unknown[]) => invalidated.push(args),
      },
      hot: { send: (...args: unknown[]) => sent.push(args) },
      ...(runs && {
        runner: {
          evaluatedModules: {
            getModuleById: (id: string) => (runs.includes(id) ? { id } : undefined),
            invalidateModule: (mod: { id: string }) => ranDropped.push(mod.id),
          },
        },
      }),
    },
  };
};

describe("a change that reaches the dev server while it draws a page", { tags: ["smoke"] }, () => {
  const RELOAD = { type: "full-reload", path: "*" };

  test("is read again once the page is drawn, with one more reload", () => {
    const { ch, sent } = channel();
    const drop = vi.fn<() => void>();
    const rereads = rereadsOf(ch, drop);
    const ended = rereads.began();
    ch.send(RELOAD);
    // The page is still being drawn, on what the server read before.
    expect(drop).not.toHaveBeenCalled();
    expect(sent).toEqual([[RELOAD]]);
    ended();
    expect(drop).toHaveBeenCalledOnce();
    expect(sent).toEqual([[RELOAD], [RELOAD]]);
    // A page's end is heard once, and the reload it owed is paid once.
    ended();
    rereads.began()();
    expect(drop).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(2);
  });

  test("waits for every page being drawn, and a reload between pages owes nothing", () => {
    const { ch, sent } = channel();
    const drop = vi.fn<() => void>();
    const rereads = rereadsOf(ch, drop);
    // No page is being drawn: the server reads the content anew for the next one by itself.
    ch.send(RELOAD);
    rereads.began()();
    expect(drop).not.toHaveBeenCalled();
    const first = rereads.began();
    const second = rereads.began();
    // Only a reload is the server dropping what it read.
    ch.send({ type: "error", err: { message: "x" } });
    ch.send("manage:changed", { file: "a" });
    ch.send(null);
    first();
    second();
    expect(drop).not.toHaveBeenCalled();
    const third = rereads.began();
    const fourth = rereads.began();
    ch.send(RELOAD);
    third();
    expect(drop).not.toHaveBeenCalled();
    fourth();
    expect(drop).toHaveBeenCalledOnce();
    expect(
      sent.filter(([p]) => (p as { type?: string } | null)?.type === "full-reload"),
    ).toHaveLength(3);
  });

  test("drops only the content the server read: its modules, what ran them, and the paths", () => {
    const [store, metadata] = CONTENT_MODULES as [string, string];
    const ssr = environment([store, metadata], [store]);
    const client = environment([], undefined);
    dropContent({ ssr: ssr.env, client: client.env } as never);
    expect(ssr.invalidated.map(([mod, seen, , hmr]) => [mod, seen, hmr])).toEqual([
      [{ id: store }, undefined, true],
      [{ id: metadata }, undefined, true],
    ]);
    expect(ssr.ranDropped).toEqual([store]);
    expect(ssr.sent).toEqual([[CONTENT_CHANGED, {}]]);
    // An environment with none of them, which runs nothing here, is only told.
    expect(client.invalidated).toEqual([]);
    expect(client.sent).toEqual([[CONTENT_CHANGED, {}]]);
    // A dev server with no environments has nothing to drop.
    expect(() => dropContent(undefined)).not.toThrow();
  });

  test("counts the site's own pages, not the tool's addresses or the client Worker's", async () => {
    const { integration } = run("dev");
    type Res = { once: (event: string, f: () => void) => void };
    type Use = (req: { url?: string }, res: Res, next: () => void) => void;
    const stack: { route: string; handle: Use }[] = [];
    const send = vi.fn<(payload: unknown) => void>();
    const [store] = CONTENT_MODULES as [string];
    const ssr = environment([store], [store]);
    const watcher = { on: () => watcher };
    const setup = integration.hooks["astro:server:setup"] as (o: unknown) => Promise<void>;
    const server = {
      middlewares: { use: vi.fn<(f: unknown) => void>(), stack },
      watcher,
      ws: { send },
      environments: { ssr: ssr.env },
    };
    await setup({ server, toolbar: { send: vi.fn<(event: string, data: unknown) => void>() } });
    const drawn = stack[0]?.handle;
    const next = vi.fn<() => void>();
    const closes: (() => void)[] = [];
    const res: Res = { once: (event, f) => event === "close" && closes.push(f) };
    drawn?.({ url: `${BASE}/api/site/changes` }, res, next);
    drawn?.({ url: "/clients/api/session" }, res, next);
    expect(closes).toHaveLength(0);
    server.ws.send(RELOAD);
    drawn?.({ url: "/studio/albums/antarctica/" }, res, next);
    expect(next).toHaveBeenCalledTimes(3);
    expect(closes).toHaveLength(1);
    server.ws.send(RELOAD);
    expect(ssr.ranDropped).toEqual([]);
    closes[0]?.();
    // The content is dropped, not all the server ran: the next page is drawn as fast as before.
    expect(ssr.ranDropped).toEqual([store]);
    expect(ssr.invalidated).toHaveLength(1);
    expect(send.mock.calls).toEqual([[RELOAD], [RELOAD], [RELOAD]]);
  });
});

describe("the page check", { tags: ["smoke"] }, () => {
  test("holds the dev server's errors back from the browser only while it catches", () => {
    const { ch, sent } = channel();
    const catcher = catcherOf(ch);
    const heard: string[] = [];
    ch.send({ type: "error", err: { message: "before" } });
    const stop = catcher.catch((m) => heard.push(m));
    ch.send({ type: "error", err: { message: "during" } });
    ch.send({ type: "full-reload", path: "*" });
    ch.send({ type: "error", err: "no message" });
    ch.send("manage:changed", { file: "a" });
    ch.send(null);
    stop();
    ch.send({ type: "error", err: { message: "after" } });
    expect(heard).toEqual(["during"]);
    expect(sent).toEqual([
      [{ type: "error", err: { message: "before" } }],
      [{ type: "full-reload", path: "*" }],
      [{ type: "error", err: "no message" }],
      ["manage:changed", { file: "a" }],
      [null],
      [{ type: "error", err: { message: "after" } }],
    ]);
  });

  test("says whether the site draws a page, in the site's words when not, one page at a time", async () => {
    const { ch, sent } = channel();
    const check = checkerOf(catcherOf(ch), () => "http://127.0.0.1:5", 200, site(ch));
    const [ok, broken, quiet, told] = await Promise.all([
      check("/fine/"),
      check("/broken/"),
      check("/quiet/"),
      check("/told/"),
    ]);
    expect(ok).toEqual({ ok: true });
    expect(broken).toEqual({
      ok: false,
      problem: `coffee-table: gear: "No such saw" isn't in Toolkit`,
    });
    expect(quiet).toEqual({ ok: false, problem: "/quiet/ answered 500" });
    expect(told).toEqual({ ok: false, problem: `gear: "No such saw" isn't in Toolkit` });
    // The overlay's error never reached the browser.
    await new Promise((done) => setTimeout(done, 50));
    expect(sent).toEqual([]);
  });

  test("asks only the site's own pages", async () => {
    const { ch } = channel();
    const check = checkerOf(catcherOf(ch), () => "http://127.0.0.1:5", 200, site(ch));
    const away = ["//evil.example/", "/\\evil.example/", "https://evil.example/", "x"];
    expect(await Promise.all(away.map(check))).toEqual(
      away.map((address) => ({ ok: false, problem: `${address} is no page of the site` })),
    );
    expect(pageUrl("/a/?b=1", "http://127.0.0.1:5")?.href).toBe("http://127.0.0.1:5/a/?b=1");
    // A dev server that can't be reached fails the check's call, and the next check still runs.
    await expect(check("/down/")).rejects.toThrow("fetch failed");
    expect(await check("/b/")).toEqual({ ok: true });
  });

  test("knows the dev server's address, and reads the site's message as words", () => {
    expect(originOf(null)).toBe("http://127.0.0.1");
    expect(originOf({ address: () => "/tmp/pipe" } as unknown as Server)).toBe("http://127.0.0.1");
    expect(originOf({ address: () => ({ port: 4321 }) } as unknown as Server)).toBe(
      "http://127.0.0.1:4321",
    );
    expect(problemOf("  a &lt;b&gt; &amp; c\n\n d  ")).toBe("a <b> & c d");
    expect(problemOf("x".repeat(500))).toHaveLength(400);
  });

  test("is handed over once the dev server is up, its channel caught", async () => {
    const onCheck = vi.fn<NonNullable<Manager["onCheck"]>>();
    const integration = siteManager({
      handle: vi.fn<Manager["handle"]>(),
      mediaBase: "/m/",
      content: CONTENT,
      onCheck,
    });
    const setup = integration.hooks["astro:server:setup"] as (o: unknown) => Promise<void>;
    const watcher = { on: () => watcher };
    const browser = vi.fn<(p: unknown) => void>();
    const hot = { send: browser };
    await setup({
      server: {
        middlewares: { use: vi.fn<(f: unknown) => void>(), stack: [] },
        watcher,
        httpServer: null,
        ws: hot,
      },
      toolbar: { send: vi.fn<(event: string, data: unknown) => void>() },
    });
    expect(onCheck).toHaveBeenCalledOnce();
    expect(hot.send).not.toBe(browser);
    hot.send({ type: "full-reload" });
    expect(browser).toHaveBeenCalledWith({ type: "full-reload" });
    await expect(onCheck.mock.calls[0]?.[0]("//x/")).resolves.toEqual({
      ok: false,
      problem: "//x/ is no page of the site",
    });
  });
});

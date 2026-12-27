// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Site manager's Astro integration: in a dev server, one toolbar app, the tool's own addresses
// ahead of the site's, the media base at the tool, and news of changed content; in a build, nothing.
import type { Server } from "node:http";
import { join } from "node:path";
import type { Plugin } from "vite";
import { afterEach, describe, expect, test, vi } from "vitest";
import { HOLD_SCRIPT } from "../../../src/site/keys.ts";
import { BASE, type Check, type Manager, siteManager } from "../../../src/site/integration.ts";

const APP_ID = "site-manager";

/** The panel's folder, whose files the integration builds its own way. */
const PANEL_DIR = new URL("../../../src/site/panel/", import.meta.url).pathname;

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

/** One of the plugins the integration gives the site's Vite, by its name. */
const pluginOf = (name: string): Plugin => {
  const config = run("dev").updateConfig.mock.calls[0]?.[0] as { vite: { plugins: Plugin[] } };
  const found = config.vite.plugins.find((p) => p.name === `@markurtz/manage:${name}`);
  if (!found) throw new Error(`no plugin ${name}`);
  return found;
};

/** A dev server the integration has set up: its page check, and its channel to the browser. */
const served = async (http: Pick<Server, "address"> | null = null) => {
  const onCheck = vi.fn<NonNullable<Manager["onCheck"]>>();
  const handle = vi.fn<Manager["handle"]>();
  const integration = siteManager({ handle, mediaBase: "/m/", content: CONTENT, onCheck });
  const setup = integration.hooks["astro:server:setup"] as (o: unknown) => Promise<void>;
  const watcher = { on: () => watcher };
  const browser = vi.fn<(...args: unknown[]) => void>();
  const channel = { send: (...args: unknown[]): void => browser(...args) };
  const use = vi.fn<(f: (req: { url?: string }, res: object, next: () => void) => void) => void>();
  await setup({
    server: {
      middlewares: { use, stack: [] },
      watcher,
      httpServer: http && { ...http, once: () => undefined },
      ws: channel,
    },
    toolbar: { send: vi.fn<(event: string, data: unknown) => void>() },
  });
  const check = onCheck.mock.calls[0]?.[0] as Check;
  return { check, channel, browser, handle, use: use.mock.calls[0]?.[0] };
};

describe("the integration", { tags: ["smoke"] }, () => {
  test("adds one toolbar app and the panel's build settings in a dev server", () => {
    const { addDevToolbarApp, injectScript, updateConfig } = run("dev");
    expect(injectScript).toHaveBeenCalledWith("head-inline", HOLD_SCRIPT);
    expect(injectScript).toHaveBeenCalledWith(
      "page",
      `import { holdReloads } from "${PANEL_DIR}hold.ts";\nholdReloads(import.meta.hot);`,
    );
    expect(addDevToolbarApp).toHaveBeenCalledWith({
      id: APP_ID,
      name: "Site manager",
      icon: expect.stringContaining("<svg"),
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
      ["manage:changed", { file: "about/page.yaml" }],
      ["manage:changed", { file: "lab/x/media.yaml" }],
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

  test("knows its own addresses", async () => {
    const { handle, use } = await served();
    /** Whether an address goes to the tool, not on to the site. */
    const isOwn = (url: string | undefined): boolean => {
      const next = vi.fn<() => void>();
      use?.(url === undefined ? {} : { url }, {}, next);
      return next.mock.calls.length === 0;
    };
    expect(isOwn(BASE)).toBe(true);
    expect(isOwn(`${BASE}/start?key=x`)).toBe(true);
    expect(isOwn(`${BASE}?key=x`)).toBe(true);
    expect(isOwn("/_managed/")).toBe(false);
    expect(isOwn("/")).toBe(false);
    expect(isOwn(undefined)).toBe(false);
    expect(handle).toHaveBeenCalledTimes(3);
  });

  test("compiles the panel's own TSX with React's runtime, and nothing else", async () => {
    const plugin = pluginOf("panel-jsx");
    const transform = plugin.transform as (
      code: string,
      id: string,
    ) => Promise<{ code: string; map?: unknown } | null>;
    expect(await transform("const a = <b />;", "/site/x.tsx")).toBeNull();
    expect(await transform("const a = 1;", `${PANEL_DIR}x.ts`)).toBeNull();
    const out = await transform("export const a = <b>hi</b>;", `${PANEL_DIR}x.tsx`);
    expect(out?.code).toContain('from "react/jsx-runtime"');
    expect(out?.map).toBeDefined();
    expect(plugin.enforce).toBe("pre");
  });

  test("asks the page's root for the site's own width rules, in a dev server only", () => {
    const plugin = pluginOf("docked-css");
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
      `${PANEL_DIR}kit.css`,
      "/repo/node_modules/pkg/a.css",
      `/repo${join("/", "node_modules", "pkg", "b.css")}`,
    ])
      expect(transform(css, id)).toBeNull();
    expect(transform("a { color: red; }", "/site/b.css")).toBeNull();
  });
});

/** The site's answers, by path: drawn unless named here. `send` is the channel to the browser. */
const pages = (send: (payload: unknown) => void) => {
  const asked: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input as URL;
    asked.push(url.href);
    if (url.pathname === "/broken/") {
      // The error comes on the channel a moment after the page's answer.
      setTimeout(() => {
        send({
          type: "error",
          err: {
            message: "coffee-table: gear: &quot;No such saw&quot;\n  isn&#39;t &lt;b&gt; &amp; so",
          },
        });
        send({ type: "full-reload", path: "*" });
        send({ type: "error", err: "no message" });
        send(null);
      }, 200);
      return new Response("<title>ContentError</title>", { status: 500 });
    }
    if (url.pathname === "/quiet/") return new Response(null, { status: 500 });
    if (url.pathname === "/told/")
      return new Response("<pre>gear: &quot;No such saw&quot; isn&#39;t in Toolkit</pre>", {
        status: 500,
      });
    if (url.pathname === "/long/")
      return new Response(`<pre>${"x".repeat(500)}</pre>`, { status: 500 });
    if (url.pathname === "/down/") throw new TypeError("fetch failed");
    return new Response("<p>ok</p>");
  });
  return asked;
};

/** An error as Vite sends one for its overlay. */
const error = (message: string) => ({ type: "error", err: { message } });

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

/** The modules Astro keeps the collections' content in, as far as these tests name them. */
const STORE = "\0astro:data-layer-content";
const METADATA = "\0astro:collections-metadata";

/** A dev server the integration has set up, drawing pages: its environments and its browser. */
const drawing = async (environments?: Readonly<Record<string, unknown>>) => {
  type Res = { once: (event: string, f: () => void) => void };
  type Use = (req: { url?: string }, res: Res, next: () => void) => void;
  const stack: { route: string; handle: Use }[] = [];
  const browser = vi.fn<(...args: unknown[]) => void>();
  const ws = { send: (...args: unknown[]): void => browser(...args) };
  const watcher = { on: () => watcher };
  const setup = run("dev").integration.hooks["astro:server:setup"] as (o: unknown) => Promise<void>;
  await setup({
    server: {
      middlewares: { use: () => undefined, stack },
      watcher,
      ws,
      ...(environments && { environments }),
    },
    toolbar: { send: () => undefined },
  });
  const next = vi.fn<() => void>();
  /** Starts an answer; the call it gives back ends it, for whatever listens for that. */
  const begin = (url: string): (() => void) => {
    const closes: (() => void)[] = [];
    stack[0]?.handle({ url }, { once: (event, f) => event === "close" && closes.push(f) }, next);
    return () => {
      for (const close of closes) close();
    };
  };
  const reloads = (): number =>
    browser.mock.calls.filter(([p]) => (p as { type?: string } | null)?.type === "full-reload")
      .length;
  return { begin, next, ws, browser, reloads };
};

describe("a change that reaches the dev server while it draws a page", { tags: ["smoke"] }, () => {
  const RELOAD = { type: "full-reload", path: "*" };

  test("is read again once the page is drawn, with one more reload", async () => {
    const ssr = environment([STORE], [STORE]);
    const { begin, ws, browser } = await drawing({ ssr: ssr.env });
    const ended = begin("/studio/");
    ws.send(RELOAD);
    // The page is still being drawn, on what the server read before.
    expect(ssr.ranDropped).toEqual([]);
    expect(browser.mock.calls).toEqual([[RELOAD]]);
    ended();
    expect(ssr.ranDropped).toEqual([STORE]);
    expect(browser.mock.calls).toEqual([[RELOAD], [RELOAD]]);
    // A page's end is heard once, and the reload it owed is paid once.
    ended();
    begin("/studio/")();
    expect(ssr.ranDropped).toEqual([STORE]);
    expect(browser).toHaveBeenCalledTimes(2);
  });

  test("waits for every page being drawn, and a reload between pages owes nothing", async () => {
    const ssr = environment([STORE], [STORE]);
    const { begin, ws, reloads } = await drawing({ ssr: ssr.env });
    // No page is being drawn: the server reads the content anew for the next one by itself.
    ws.send(RELOAD);
    begin("/a/")();
    expect(ssr.ranDropped).toEqual([]);
    const first = begin("/a/");
    const second = begin("/b/");
    // Only a reload is the server dropping what it read.
    ws.send({ type: "error", err: { message: "x" } });
    ws.send("manage:changed", { file: "a" });
    ws.send(null);
    first();
    second();
    expect(ssr.ranDropped).toEqual([]);
    const third = begin("/a/");
    const fourth = begin("/b/");
    ws.send(RELOAD);
    third();
    expect(ssr.ranDropped).toEqual([]);
    fourth();
    expect(ssr.ranDropped).toEqual([STORE]);
    expect(reloads()).toBe(3);
  });

  test("drops only the content the server read: its modules, what ran them, and the paths", async () => {
    const ssr = environment([STORE, METADATA, "/src/pages/a.astro"], [STORE]);
    const client = environment([], undefined);
    const { begin, ws } = await drawing({ ssr: ssr.env, client: client.env });
    const ended = begin("/studio/");
    ws.send(RELOAD);
    ended();
    expect(ssr.invalidated.map(([mod, seen, , hmr]) => [mod, seen, hmr])).toEqual([
      [{ id: STORE }, undefined, true],
      [{ id: METADATA }, undefined, true],
    ]);
    expect(ssr.ranDropped).toEqual([STORE]);
    expect(ssr.sent).toEqual([["astro:content-changed", {}]]);
    // An environment with none of them, which runs nothing here, is only told.
    expect(client.invalidated).toEqual([]);
    expect(client.sent).toEqual([["astro:content-changed", {}]]);
    // A dev server with no environments has nothing to drop, and still reloads.
    const bare = await drawing();
    const over = bare.begin("/studio/");
    bare.ws.send(RELOAD);
    over();
    expect(bare.reloads()).toBe(2);
  });

  test("counts the site's own pages, not the tool's addresses or the client Worker's", async () => {
    const ssr = environment([STORE], [STORE]);
    const { begin, next, ws, reloads } = await drawing({ ssr: ssr.env });
    const tool = begin(`${BASE}/api/site/changes`);
    const worker = begin("/clients/api/session");
    ws.send(RELOAD);
    tool();
    worker();
    expect(ssr.ranDropped).toEqual([]);
    expect(reloads()).toBe(1);
    expect(next).toHaveBeenCalledTimes(2);
  });
});

describe("the page check", { tags: ["smoke"] }, () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  test("says whether the site draws a page, in the site's words when not, one page at a time", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    vi.setTimerTickMode("nextTimerAsync");
    const { check, channel, browser } = await served();
    pages((payload) => channel.send(payload));
    const [ok, broken, quiet, told, long] = await Promise.all(
      ["/fine/", "/broken/", "/quiet/", "/told/", "/long/"].map((address) => check(address)),
    );
    expect(ok).toEqual({ ok: true });
    expect(broken).toEqual({
      ok: false,
      problem: `coffee-table: gear: "No such saw" isn't <b> & so`,
    });
    expect(quiet).toEqual({ ok: false, problem: "/quiet/ answered 500" });
    expect(told).toEqual({ ok: false, problem: `gear: "No such saw" isn't in Toolkit` });
    expect(long).toEqual({ ok: false, problem: "x".repeat(400) });
    // The overlay's error never reached the browser; everything else did.
    expect(browser.mock.calls).toEqual([
      [{ type: "full-reload", path: "*" }],
      [{ type: "error", err: "no message" }],
      [null],
    ]);
  });

  test("holds the dev server's errors back from the browser only while it checks a page", async () => {
    const { check, channel, browser } = await served();
    pages((payload) => channel.send(payload));
    channel.send(error("before"));
    await check("/broken/");
    channel.send(error("after"));
    channel.send("manage:changed", { file: "a" });
    expect(browser.mock.calls).toEqual(
      expect.arrayContaining([
        [error("before")],
        [error("after")],
        ["manage:changed", { file: "a" }],
      ]),
    );
    expect(JSON.stringify(browser.mock.calls)).not.toContain("No such saw");
  });

  test("asks only the site's own pages, at the dev server's address", async () => {
    const { check } = await served({
      address: () => ({ port: 4321, address: "127.0.0.1", family: "IPv4" }),
    });
    const asked = pages(() => undefined);
    const away = ["//evil.example/", "/\\evil.example/", "https://evil.example/", "x"];
    expect(await Promise.all(away.map((address) => check(address)))).toEqual(
      away.map((address) => ({ ok: false, problem: `${address} is no page of the site` })),
    );
    // A dev server that can't be reached fails the check's call, and the next check still runs.
    await expect(check("/down/")).rejects.toThrow("fetch failed");
    expect(await check("/a/?b=1")).toEqual({ ok: true });
    expect(asked).toEqual(["http://127.0.0.1:4321/down/", "http://127.0.0.1:4321/a/?b=1"]);
    // One that listens on a socket, or not yet, has no port to name.
    const piped = await served({ address: () => "/tmp/pipe" });
    await piped.check("/a/");
    await (await served()).check("/b/");
    expect(asked.slice(2)).toEqual(["http://127.0.0.1/a/", "http://127.0.0.1/b/"]);
  });
});

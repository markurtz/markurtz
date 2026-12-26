// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Site manager's Astro integration. `manage` passes it to the site's own dev server at start,
 * over the site's astro.config, so the site's files never name the tool and the site's usual dev
 * command shows no Site manager. In a dev server it:
 *
 * - adds one dev toolbar app, Site manager, whose panel (panel/) runs in the toolbar's shadow root;
 * - answers the tool's own addresses, `/_manage/...` (its API and the staged media), ahead of the site's pages, and the client Worker's (`/clients/api/`, `/s/<token>`),
 *   so a client gallery shows on the dev site as a client sees it;
 * - points the site's media base at `/_manage/media/`, so staged pictures show at once;
 * - tells the panel when a content file changes, over the toolbar's channel to the dev server;
 * - checks for the panel that the site still draws a page, before the panel lets it reload, holding
 *   the dev server's error back from the browser meanwhile;
 * - holds the keys typed while a page reloads under the panel's typing (keys.ts);
 * - has the dev server read the content again when a change reached it while it drew a page.
 *
 * It does nothing in a build, so nothing of the tool can reach markurtz.com.
 *
 * @module
 */

import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { join, relative, sep } from "node:path";
import { icon } from "@markurtz/icons";
import type { AstroIntegration } from "astro";
import {
  type Plugin,
  type RunnableDevEnvironment,
  transformWithOxc,
  type ViteDevServer,
} from "vite";
import { isWorkers } from "./clients/preview.ts";
import { DOCKED_SCRIPT, toContainer } from "./docked.ts";
import { headsOf } from "./heads.ts";
import { HOLD_SCRIPT } from "./keys.ts";

/** The toolbar app's id, and the channel's event names. */
export const APP_ID = "site-manager";

/** Sent to the panel when a file in the content folder changes, adds or goes. */
export const CHANGED = "manage:changed";

/** Where the tool's own addresses start. */
export const BASE = "/_manage";

/** The toolbar button's icon: the brand's pen. */
export const ICON = icon("pen");

/** The panel's folder: the toolbar app and everything it draws. */
export const PANEL_DIR = new URL("./panel/", import.meta.url).pathname;

/** Whether the site draws a page, with the site's own words when it doesn't. */
export type PageCheck = { readonly ok: true } | { readonly ok: false; readonly problem: string };

/** Checks a page by its address. */
export type Check = (address: string) => Promise<PageCheck>;

/** How long a failed page's error may take to come, in ms (Astro sends it 200 ms after). */
const ERROR_WAIT_MS = 2000;

/** The most of the site's message the panel shows. */
const PROBLEM_CHARS = 400;

/** The site's message as words: Vite escapes it for its overlay's HTML; one line, cut short. */
export const problemOf = (message: string): string =>
  message
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
    .replaceAll(/\s+/g, " ")
    .trim()
    .slice(0, PROBLEM_CHARS);

/** What the integration is given by `manage`. */
export interface Manager {
  /** Answers one of the tool's own addresses. */
  readonly handle: (req: IncomingMessage, res: ServerResponse) => void;
  /** The media base the dev site's pages use: the tool's own address. */
  readonly mediaBase: string;
  /** The site's content folder, to tell the panel of changes in it. */
  readonly content: string;
  /** Takes the page check, once the dev server is up, for the tool's route. */
  readonly onCheck?: (check: Check) => void;
}

/** The dev server's channel to the browser: Vite's own, whose sends can be held. */
export interface Channel {
  send(...args: unknown[]): void;
}

/** An error Vite sends to the browser, for its overlay. */
const isError = (v: unknown): v is { type: "error"; err: { message: string } } => {
  if (typeof v !== "object" || v === null) return false;
  const { type, err } = v as { type?: unknown; err?: unknown };
  return (
    type === "error" &&
    typeof err === "object" &&
    err !== null &&
    typeof (err as { message?: unknown }).message === "string"
  );
};

/** Takes the errors the channel sends while it's catching, and sends the rest on. */
export interface Catcher {
  /** Hands each error to `heard` instead of the browser, until the call it gives back. */
  readonly catch: (heard: (message: string) => void) => () => void;
}

export const catcherOf = (channel: Channel): Catcher => {
  let heard: ((message: string) => void) | undefined;
  const send = channel.send.bind(channel);
  channel.send = (...args: unknown[]): void => {
    const [payload] = args;
    if (heard && isError(payload)) heard(payload.err.message);
    else send(...args);
  };
  return {
    catch: (h) => {
      heard = h;
      return () => {
        heard = undefined;
      };
    },
  };
};

/** The modules Astro keeps the collections' content in, as Vite names them once found. */
export const CONTENT_MODULES = [
  "\0astro:data-layer-content",
  "\0astro:collections-metadata",
  "\0astro:collection-storage",
];

/** What Astro's dev server listens for to forget the pages' paths it worked out from the content. */
export const CONTENT_CHANGED = "astro:content-changed";

/**
 * Drops the collections' content the dev server read, as Astro does itself when the content
 * changes: the modules that hold it, in the server and in what runs them, and the paths worked
 * out from it. Only these: the rest of what the server ran stays, so the next page is not slow.
 */
export const dropContent = (environments: ViteDevServer["environments"] | undefined): void => {
  const at = Date.now();
  for (const env of Object.values(environments ?? {})) {
    for (const id of CONTENT_MODULES) {
      const mod = env.moduleGraph.getModuleById(id);
      if (mod) env.moduleGraph.invalidateModule(mod, undefined, at, true);
      // Only an environment that runs its modules in this process has them to drop.
      if (!("runner" in env)) continue;
      const { evaluatedModules } = (env as RunnableDevEnvironment).runner;
      const ran = evaluatedModules.getModuleById(id);
      if (ran) evaluatedModules.invalidateModule(ran);
    }
    env.hot.send(CONTENT_CHANGED, {});
  }
};

/** Whether the dev server tells the browser to reload: it does once it dropped what it had read. */
const isReload = (v: unknown): boolean =>
  typeof v === "object" && v !== null && (v as { type?: unknown }).type === "full-reload";

/** Counts the pages the dev server is drawing, to read again after a change that came meanwhile. */
export interface Rereads {
  /** A page's drawing began; the call it gives back says it ended. */
  readonly began: () => () => void;
}

/**
 * Keeps the dev server on the latest content. The server drops what it read when a file changes,
 * and then tells the browser to reload. A page it is drawing at that moment was begun on what it
 * read before, and what that drawing loads stays with the server: every page after shows the
 * change before the last one, until another file changes. So a reload sent while a page is being
 * drawn is followed, once none is, by dropping what the server read and one more reload.
 *
 * @param channel The dev server's channel to the browser.
 * @param drop Drops what the server read.
 */
export const rereadsOf = (channel: Channel, drop: () => void): Rereads => {
  let drawing = 0;
  let owed = false;
  const send = channel.send.bind(channel);
  channel.send = (...args: unknown[]): void => {
    if (drawing > 0 && isReload(args[0])) owed = true;
    send(...args);
  };
  return {
    began: () => {
      drawing += 1;
      let over = false;
      return () => {
        if (over) return;
        over = true;
        drawing -= 1;
        if (drawing > 0 || !owed) return;
        owed = false;
        drop();
        send({ type: "full-reload", path: "*" });
      };
    },
  };
};

/** The address on the dev server, or none when it would lead anywhere else. */
export const pageUrl = (address: string, origin: string): URL | undefined => {
  if (!address.startsWith("/")) return undefined;
  const url = new URL(address, origin);
  return url.origin === new URL(origin).origin ? url : undefined;
};

/** Where a failing page shows its problem, when it does. */
const PROBLEM_SHOWN = /<pre[^>]*>([\s\S]*?)<\/pre>/u;

/**
 * The page check: draws the page in the dev server, as a browser would ask for it. A page the site
 * can't draw answers 500, and its error comes on the channel just after; it's caught, so no overlay
 * opens, and its words are the problem. One check at a time.
 */
export const checkerOf = (
  catcher: Catcher,
  origin: () => string,
  waitMs: number = ERROR_WAIT_MS,
  ask: typeof fetch = fetch,
): Check => {
  const one = async (address: string): Promise<PageCheck> => {
    let problem: string | undefined;
    const caught = Promise.withResolvers<void>();
    const stop = catcher.catch((message) => {
      problem ??= problemOf(message);
      caught.resolve();
    });
    try {
      const url = pageUrl(address, origin());
      if (!url) return { ok: false, problem: `${address} is no page of the site` };
      const res = await ask(url, { headers: { accept: "text/html" } });
      const body = await res.text();
      if (res.status < 500) return { ok: true };
      // A page that says its own problem, before the site's routes run.
      const shown = PROBLEM_SHOWN.exec(body)?.[1];
      if (shown) return { ok: false, problem: problemOf(shown) };
      await Promise.race([caught.promise, new Promise((done) => setTimeout(done, waitMs))]);
      return { ok: false, problem: problem ?? `${address} answered ${res.status}` };
    } finally {
      stop();
    }
  };
  let queue: Promise<unknown> = Promise.resolve();
  return (address) => {
    const run = queue.then(() => one(address));
    queue = run.catch(() => undefined);
    return run;
  };
};

/** The dev server's own address, for a check to ask it. */
export const originOf = (http: Server | null | undefined): string => {
  const at = http?.address();
  return typeof at === "object" && at ? `http://127.0.0.1:${at.port}` : "http://127.0.0.1";
};

/** Whether a request is for one of the tool's own addresses. */
export const isOwn = (url: string | undefined): boolean =>
  url === BASE || (url ?? "").startsWith(`${BASE}/`) || (url ?? "").startsWith(`${BASE}?`);

/**
 * Compiles the panel's TSX with React's automatic runtime. The repo's TypeScript settings keep JSX
 * as written (for Astro), so the site's Vite would otherwise refuse it; only the panel's own files
 * are touched.
 */
export const panelJsx = (dir: string = PANEL_DIR): Plugin => ({
  name: "@markurtz/manage:panel-jsx",
  enforce: "pre",
  async transform(code, id) {
    if (!id.startsWith(dir) || !id.endsWith(".tsx")) return null;
    const out = await transformWithOxc(code, id, {
      lang: "tsx",
      jsx: { runtime: "automatic", importSource: "react" },
    });
    return out.map ? { code: out.code, map: out.map } : { code: out.code };
  },
});

/**
 * The site's stylesheets as the docked panel needs them: their width rules ask the page's root,
 * which narrows beside the panel, rather than the window (docked.ts). The panel's own styles, and
 * any a package brings, are left as they are.
 */
export const dockedCss = (panel: string = PANEL_DIR): Plugin => ({
  name: "@markurtz/manage:docked-css",
  apply: "serve",
  transform(code, id) {
    const [path = "", query = ""] = id.split("?");
    const css = path.endsWith(".css") || /(?:^|&)lang\.css(?:&|$)/.test(query);
    if (!css || /(?:^|&)inline(?:&|$)/.test(query)) return null;
    if (
      path.startsWith(panel) ||
      path.includes(`${sep}node_modules${sep}`) ||
      path.includes("/node_modules/")
    )
      return null;
    const next = toContainer(code);
    return next === code ? null : { code: next, map: null };
  },
});

/** The page's own script that holds the site's reloads for the panel, from before it starts. */
const HOLD_RELOADS = `import ${JSON.stringify(`${PANEL_DIR}hold.ts`)};`;

/** The recipes' folders, under the content folder: the site reads them itself. */
const RECIPES = join("lab", "recipes");

/** The integration, for the site's dev server. */
export const siteManager = (manager: Manager): AstroIntegration => ({
  name: "@markurtz/manage",
  hooks: {
    "astro:config:setup": ({ command, addDevToolbarApp, injectScript, updateConfig }) => {
      if (command !== "dev") return;
      injectScript("head-inline", HOLD_SCRIPT);
      injectScript("head-inline", DOCKED_SCRIPT);
      injectScript("page", HOLD_RELOADS);
      addDevToolbarApp({
        id: APP_ID,
        name: "Site manager",
        icon: ICON,
        entrypoint: new URL("./panel/toolbar.ts", import.meta.url),
      });
      updateConfig({
        devToolbar: { enabled: true },
        vite: {
          plugins: [panelJsx(), dockedCss()],
          define: { "import.meta.env.PUBLIC_MEDIA_BASE": JSON.stringify(manager.mediaBase) },
          // The panel's packages are found at start, not on its first open (which would reload).
          optimizeDeps: { entries: [`${PANEL_DIR}toolbar.ts`] },
          server: {
            // No other site open in the browser may read the dev server's answers.
            cors: false,
            // Vite's own list, and the tool's settings and client store, which sit in the repo.
            fs: {
              deny: [
                ".env",
                ".env.*",
                "*.{crt,pem}",
                "**/.git/**",
                "**/.local/**",
                "**/.clients/**",
              ],
            },
          },
        },
      });
    },
    "astro:server:setup": async ({ server, toolbar }) => {
      // The browser's channel: the client environment's, which is this one.
      const catcher = catcherOf(server.ws);
      manager.onCheck?.(checkerOf(catcher, () => originOf(server.httpServer as Server | null)));
      server.middlewares.use((req, res, next) => {
        if (isOwn(req.url)) manager.handle(req, res);
        else next();
      });
      // The client Worker's addresses go first, ahead of Astro's own: with the site's
      // trailingSlash "always", Astro answers 404 to /clients/api/session itself. Astro puts its
      // own in front once the dev server is made, so these go in front of them as it starts
      // listening.
      const workers = {
        route: "",
        handle: (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
          if (isWorkers(req.url)) manager.handle(req, res);
          else next();
        },
      };
      // A page the site can't draw keeps the toolbar, and the panel with it.
      const heads = { route: "", handle: headsOf(HOLD_SCRIPT) };
      const dropAll = (): void => {
        for (const env of Object.values(server.environments ?? {})) env.moduleGraph.invalidateAll();
      };
      // What the site itself answers is counted while it is drawn; the tool's own addresses, which
      // read no content of the site's and can stay open, are not.
      const rereads = rereadsOf(server.ws, () => dropContent(server.environments));
      const drawn = {
        route: "",
        handle: (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
          if (!isOwn(req.url) && !isWorkers(req.url)) res.once("close", rereads.began());
          next();
        },
      };
      const first = (): void => {
        server.middlewares.stack.unshift(drawn, workers, heads);
      };
      if (server.httpServer) server.httpServer.once("listening", first);
      else first();
      const tell = (file: string): void => {
        if (!file.startsWith(manager.content + sep)) return;
        toolbar.send(CHANGED, { file: relative(manager.content, file).split(sep).join("/") });
        // The site reads Cooklang files and the recipes' folders itself, outside its collections,
        // so no module knows of them: drop what the server ran and reload, and the pages read the
        // files again.
        if (file.endsWith(".cook") || file.startsWith(join(manager.content, RECIPES, sep))) {
          dropAll();
          server.ws.send({ type: "full-reload", path: "*" });
        }
      };
      server.watcher.on("change", tell).on("add", tell).on("unlink", tell);
    },
  },
});

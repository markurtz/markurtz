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
 * - tells the panel when a content file changes, over the toolbar's channel to the dev server.
 *
 * It does nothing in a build, so nothing of the tool can reach markurtz.com.
 *
 * @module
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { relative, sep } from "node:path";
import { icon } from "@markurtz/icons";
import type { AstroIntegration } from "astro";
import { type Plugin, transformWithOxc } from "vite";
import { isWorkers } from "./clients/preview.ts";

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

/** What the integration is given by `manage`. */
export interface Manager {
  /** Answers one of the tool's own addresses. */
  readonly handle: (req: IncomingMessage, res: ServerResponse) => void;
  /** The media base the dev site's pages use: the tool's own address. */
  readonly mediaBase: string;
  /** The site's content folder, to tell the panel of changes in it. */
  readonly content: string;
}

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

/** The integration, for the site's dev server. */
export const siteManager = (manager: Manager): AstroIntegration => ({
  name: "@markurtz/manage",
  hooks: {
    "astro:config:setup": ({ command, addDevToolbarApp, updateConfig }) => {
      if (command !== "dev") return;
      addDevToolbarApp({
        id: APP_ID,
        name: "Site manager",
        icon: ICON,
        entrypoint: new URL("./panel/toolbar.ts", import.meta.url),
      });
      updateConfig({
        devToolbar: { enabled: true },
        vite: {
          plugins: [panelJsx()],
          define: { "import.meta.env.PUBLIC_MEDIA_BASE": JSON.stringify(manager.mediaBase) },
          // The panel's packages are found at start, not on its first open (which would reload).
          optimizeDeps: { entries: [`${PANEL_DIR}toolbar.ts`] },
        },
      });
    },
    "astro:server:setup": async ({ server, toolbar }) => {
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
      const first = (): void => {
        server.middlewares.stack.unshift(workers);
      };
      if (server.httpServer) server.httpServer.once("listening", first);
      else first();
      const tell = (file: string): void => {
        if (!file.startsWith(manager.content + sep)) return;
        toolbar.send(CHANGED, { file: relative(manager.content, file).split(sep).join("/") });
        // The site reads Cooklang files itself, outside its collections, so no module knows of
        // them: drop what the server ran and reload, and the pages read the file again.
        if (file.endsWith(".cook")) {
          for (const env of Object.values(server.environments ?? {}))
            env.moduleGraph.invalidateAll();
          server.ws.send({ type: "full-reload", path: "*" });
        }
      };
      server.watcher.on("change", tell).on("add", tell).on("unlink", tell);
    },
  },
});

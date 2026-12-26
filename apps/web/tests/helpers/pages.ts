// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every page the site builds, as Astro's container renders it: each page
// file with its routes' params and props, and the rendered HTML split into head and body.
import { type PageModule, renderPage } from "./render";

const MODULES = import.meta.glob<PageModule>("../../src/pages/**/*.astro");

/** One route: its page file (from src/pages), its params and props, and a short name. */
export interface Route {
  readonly file: string;
  readonly name: string;
  readonly params: Record<string, string | undefined>;
  readonly props: object;
  readonly mod: PageModule;
}

/** Every page file, from src/pages, such as `studio/[slug]/index.astro`. */
export const PAGE_FILES: readonly string[] = Object.keys(MODULES)
  .map((f) => f.replace(/^.*src\/pages\//, ""))
  .toSorted();

/** The routes of one page file, or of every file. */
export const routesOf = async (file?: string): Promise<Route[]> =>
  (
    await Promise.all(
      Object.entries(MODULES)
        .map(([path, load]) => [path.replace(/^.*src\/pages\//, ""), load] as const)
        .filter(([f]) => file === undefined || f === file)
        .map(async ([f, load]) => {
          const mod = await load();
          const paths = (await mod.getStaticPaths?.()) ?? [{ params: {} }];
          return paths.map(({ params, props = {} }) => ({
            file: f,
            name: `${f} ${Object.values(params).join("/")}`.trim(),
            params,
            props,
            mod,
          }));
        }),
    )
  ).flat();

/** A rendered page's head and body, and the whole document parsed. */
export interface Rendered {
  readonly html: string;
  readonly head: string;
  readonly body: string;
  readonly doc: Document;
}

/** Renders one route. */
export const render = async (route: Route): Promise<Rendered> => {
  const html = await renderPage(route.mod, route.params, route.props);
  const body = html.indexOf("<body");
  return {
    html,
    head: /<head>([\s\S]*)<\/head>/.exec(html)?.[1] ?? "",
    body: body < 0 ? "" : html.slice(body),
    doc: new DOMParser().parseFromString(html, "text/html"),
  };
};

/** Whether a route's params are the ones asked for, in any order; a param with no value is none. */
const sameParams = (
  own: Record<string, string | undefined>,
  asked: Record<string, string>,
): boolean => {
  const set = Object.entries(own).filter(([, v]) => v !== undefined);
  return (
    set.length === Object.keys(asked).length && set.every(([key, value]) => asked[key] === value)
  );
};

/**
 * Renders a page file's route by its params, such as `{ slug: "antarctica" }`.
 *
 * @throws When the file has no such route.
 */
export const renderRoute = async (
  file: string,
  params: Record<string, string> = {},
): Promise<Rendered> => {
  const route = (await routesOf(file)).find((r) => sameParams(r.params, params));
  if (!route) throw new Error(`${file} has no route ${JSON.stringify(params)}`);
  return render(route);
};

/** Whether a page file has a route with these params. */
export const hasRoute = async (file: string, params: Record<string, string>): Promise<boolean> =>
  (await routesOf(file)).some((r) => sameParams(r.params, params));

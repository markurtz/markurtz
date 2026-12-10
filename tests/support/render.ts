// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Components and pages rendered the way the build renders them (test pass N-035), with Astro's
// container API: as HTML, or put in the test's document so a page script can run on it.
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { pageContext } from "../../src/lib/html";

type Component = Parameters<AstroContainer["renderToString"]>[0];

let container: Promise<AstroContainer> | undefined;

/** One container for every render in a test file. */
const containerOf = (): Promise<AstroContainer> => (container ??= AstroContainer.create());

/**
 * A component's HTML.
 *
 * @param component The component, imported from src/components.
 * @param props Its props.
 * @param path The page it sits on, for its relative links (Home by default).
 * @param slots Its slots' HTML, by name.
 */
export const renderComponent = async (
  component: Component,
  props: Record<string, unknown> = {},
  path = "",
  slots: Record<string, string> = {},
): Promise<string> =>
  (await containerOf()).renderToString(component, {
    props,
    slots,
    locals: { ctx: pageContext(path) },
  });

/**
 * Renders a component into the test's document, in place of what was there.
 *
 * @returns The document's body.
 */
export const mount = async (
  component: Component,
  props: Record<string, unknown> = {},
  path = "",
  slots: Record<string, string> = {},
): Promise<HTMLElement> => {
  document.body.innerHTML = await renderComponent(component, props, path, slots);
  return document.body;
};

/** A page module: its component and, for a dynamic route, its paths. */
export interface PageModule {
  default: Component;
  getStaticPaths?: () =>
    | { params: Record<string, string | undefined>; props?: object }[]
    | Promise<{ params: Record<string, string | undefined>; props?: object }[]>;
}

/**
 * A page's whole HTML, as the build writes it.
 *
 * @param page The page module, imported from src/pages.
 * @param params Its route's params.
 * @param props Its route's props.
 */
export const renderPage = async (
  page: PageModule,
  params: Record<string, string | undefined> = {},
  props: object = {},
): Promise<string> =>
  (await containerOf()).renderToString(page.default, {
    params: params as Record<string, string>,
    props: props as Record<string, unknown>,
  });

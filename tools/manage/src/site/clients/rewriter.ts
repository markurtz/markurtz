// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Workers runtime's HTMLRewriter, for the client Worker's share page when the preview runs it
 * here: the same calls (`on(selector, { element })`, then `transform(response)`), over the page
 * parsed by parse5, so no text in it is mistaken for a tag. The page is the dev site's own empty
 * share page, so it is read whole instead of streamed. Each element goes to the handlers in the
 * page's order, and to its handlers in the order they were added, as the runtime does.
 *
 * Its selectors are the share page's kinds: `*`, a tag, and a tag with one attribute that is
 * there, equals or starts with a value (`meta[property^="og:"]`). Any other is refused, so a new
 * one can't quietly match nothing.
 *
 * @module
 */

import { parse, parseFragment, serialize, type DefaultTreeAdapterMap } from "parse5";

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];
type ParentNode = DefaultTreeAdapterMap["parentNode"];
type ChildNode = DefaultTreeAdapterMap["childNode"];

/** One element as a handler sees it. */
export interface RewrittenElement {
  readonly attributes: Iterable<[string, string]>;
  setAttribute(name: string, value: string): void;
  remove(): void;
  append(content: string, options?: { readonly html?: boolean }): void;
  prepend(content: string, options?: { readonly html?: boolean }): void;
}

/** What a handler does with each element its selector matches. */
export interface ElementHandler {
  element(el: RewrittenElement): void;
}

/** A selector read: the tag (or every tag), and the one attribute test. */
interface Selector {
  readonly tag: string | undefined;
  readonly attr?: { readonly name: string; readonly op?: "=" | "^="; readonly value?: string };
}

/** The selectors it reads; see the module's note. */
const SELECTOR = /^(\*|[a-z][a-z0-9-]*)(?:\[([a-z][a-z0-9:-]*)(?:(\^?=)"([^"]*)")?\])?$/;

/** Reads a selector, or refuses one it can't. */
export const selectorOf = (text: string): Selector => {
  const m = SELECTOR.exec(text.trim());
  if (!m) throw new Error(`The preview's HTML rewriter can't read the selector ${text}`);
  const [, tag, name, op, value] = m;
  return {
    tag: tag === "*" ? undefined : tag,
    ...(name === undefined
      ? {}
      : {
          attr:
            op === undefined ? { name } : { name, op: op as "=" | "^=", value: value as string },
        }),
  };
};

const isElement = (node: Node): node is Element => "tagName" in node;

/** Whether an element matches a selector. */
const matches = (el: Element, selector: Selector): boolean => {
  if (selector.tag !== undefined && el.tagName !== selector.tag) return false;
  const { attr } = selector;
  if (!attr) return true;
  const found = el.attrs.find((a) => a.name === attr.name);
  if (!found) return false;
  if (attr.op === "=") return found.value === attr.value;
  if (attr.op === "^=") return found.value.startsWith(attr.value as string);
  return true;
};

/** Every element of a tree, in the page's order. */
const elementsOf = (node: ParentNode): Element[] =>
  node.childNodes.flatMap((child) =>
    isElement(child)
      ? [child, ...elementsOf("content" in child ? (child.content as ParentNode) : child)]
      : [],
  );

/** Parses HTML, or wraps text, as nodes to put inside an element. */
const nodesOf = (el: Element, content: string, html: boolean): ChildNode[] => {
  const nodes: ChildNode[] = html
    ? parseFragment(content).childNodes
    : [{ nodeName: "#text", value: content, parentNode: null }];
  for (const node of nodes) node.parentNode = el;
  return nodes;
};

/** The runtime's HTMLRewriter, as far as the share page uses it. */
export class NodeRewriter {
  readonly #handlers: [Selector, ElementHandler][] = [];

  on(selector: string, handler: ElementHandler): this {
    this.#handlers.push([selectorOf(selector), handler]);
    return this;
  }

  transform(page: Response): Response {
    const handlers = this.#handlers;
    const rewritten = async () => {
      const doc = parse(await page.text());
      const gone = new Set<Element>();
      for (const el of elementsOf(doc))
        for (const [selector, handler] of handlers) {
          if (gone.has(el) || !matches(el, selector)) continue;
          handler.element({
            attributes: el.attrs.map((a): [string, string] => [a.name, a.value]),
            setAttribute: (name, value) => {
              const found = el.attrs.find((a) => a.name === name);
              if (found) found.value = value;
              else el.attrs.push({ name, value });
            },
            remove: () => {
              // Taken out once: asked again, it is no longer there to take.
              const parent = el.parentNode as ParentNode;
              const at = parent.childNodes.indexOf(el);
              if (at !== -1) parent.childNodes.splice(at, 1);
              gone.add(el);
              for (const inner of elementsOf(el)) gone.add(inner);
            },
            append: (content, options) => {
              el.childNodes.push(...nodesOf(el, content, !!options?.html));
            },
            prepend: (content, options) => {
              el.childNodes.unshift(...nodesOf(el, content, !!options?.html));
            },
          });
        }
      return doc;
    };
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          controller.enqueue(new TextEncoder().encode(serialize(await rewritten())));
          controller.close();
        } catch (error) {
          // A handler that fails ends the answer with its error, never leaves it hanging.
          controller.error(error);
        }
      },
    });
    // The body's length changes with it: the old one is not passed on.
    const headers = new Headers(page.headers);
    headers.delete("content-length");
    return new Response(body, { status: page.status, headers });
  }
}

/** Puts it where the Worker looks for the runtime's, unless the runtime's is there. */
export const installRewriter = (): void => {
  const global = globalThis as { HTMLRewriter?: unknown };
  global.HTMLRewriter ??= NodeRewriter;
};

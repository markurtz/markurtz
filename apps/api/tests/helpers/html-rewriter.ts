// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A stand-in for the Workers runtime's HTMLRewriter, over jsdom, with what the Worker uses of it:
// reading and setting attributes, removing an element and appending HTML. The integration tests
// run the real one.
import { JSDOM } from "jsdom";
import { onTestFinished, vi } from "vitest";

interface Handler {
  element(el: {
    attributes: Iterable<[string, string]>;
    setAttribute(name: string, value: string): void;
    remove(): void;
    append(html: string, options: { html: boolean }): void;
  }): void;
}

class FakeRewriter {
  readonly handlers: [string, Handler][] = [];

  on(selector: string, handler: Handler): this {
    this.handlers.push([selector, handler]);
    return this;
  }

  transform(page: Response): Response {
    const { handlers } = this;
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        const dom = new JSDOM(await page.text());
        for (const [selector, handler] of handlers)
          for (const el of dom.window.document.querySelectorAll(selector))
            handler.element({
              attributes: [...el.attributes].map((a) => [a.name, a.value]),
              setAttribute: (name, value) => el.setAttribute(name, value),
              remove: () => el.remove(),
              append: (html) => el.insertAdjacentHTML("beforeend", html),
            });
        controller.enqueue(new TextEncoder().encode(dom.serialize()));
        controller.close();
      },
    });
    return new Response(body, { status: page.status, headers: page.headers });
  }
}

/** Puts the stand-in where the Worker looks for the runtime's, until the test finishes. */
export const useFakeRewriter = (): void => {
  vi.stubGlobal("HTMLRewriter", FakeRewriter);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
};

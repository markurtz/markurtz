// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A stand-in IntersectionObserver for one test (jsdom has none): the test says which elements
// come into view and which leave.
import { onTestFinished, vi } from "vitest";

/** The observers a page made, and a way to move elements in or out of view. */
export interface FakeObservers {
  /** Every element observed. */
  readonly observed: Element[];
  /** Tells each observer that these elements came into view (true) or left it (false). */
  show(changes: readonly [Element, boolean][]): void;
}

/** Installs a fake IntersectionObserver until the test finishes. */
export const fakeIntersectionObserver = (): FakeObservers => {
  const callbacks: IntersectionObserverCallback[] = [];
  const observed: Element[] = [];
  class Fake {
    constructor(callback: IntersectionObserverCallback) {
      callbacks.push(callback);
    }
    observe(el: Element): void {
      observed.push(el);
    }
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }
  vi.stubGlobal("IntersectionObserver", Fake);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  return {
    observed,
    show(changes) {
      const entries = changes.map(
        ([target, isIntersecting]) => ({ target, isIntersecting }) as IntersectionObserverEntry,
      );
      for (const cb of callbacks) cb(entries, {} as IntersectionObserver);
    },
  };
};

// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Stand-ins for what jsdom leaves out or a test must watch: modal dialogs, the clipboard and
// scrolling an element into view. Each is written once here for the script tests.
import { vi, type Mock } from "vitest";

/** jsdom has no modal dialogs: opening and closing just set the open flag, and closing says so. */
export const fakeDialogs = (): void => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement): void {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement): void {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
};

/** What the clipboard's writeText is, for a test that watches or refuses a copy. */
export type WriteText = Mock<(text: string) => Promise<void>>;

/**
 * Gives the browser a clipboard that takes text.
 *
 * @param writeText What a copy does; it succeeds unless the test says otherwise.
 * @returns The same function, to see what was copied.
 */
export const fakeClipboard = <F extends (text: string) => Promise<unknown> = WriteText>(
  writeText: F = vi.fn<(text: string) => Promise<void>>(async () => undefined) as unknown as F,
): F => {
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  return writeText;
};

/**
 * jsdom scrolls nothing: every element's scrollIntoView becomes a function the test can watch.
 *
 * @returns That function; its `this` is the element asked to scroll.
 */
export const fakeScrollIntoView = (): Mock<(this: Element, arg?: unknown) => void> => {
  const scroll = vi.fn<(this: Element, arg?: unknown) => void>();
  Element.prototype.scrollIntoView = scroll;
  return scroll;
};

/**
 * Presses a key on an element, as a person at the keyboard does.
 *
 * @param target Where the key goes; a test that finds nothing there stops.
 * @param key The key's name.
 * @param init Its modifiers.
 * @returns The event, to see whether the page took it (`defaultPrevented`).
 */
export const pressKey = (
  target: EventTarget | null | undefined,
  key: string,
  init: KeyboardEventInit = {},
): KeyboardEvent => {
  if (!target) throw new Error(`nothing to press ${key} on`);
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

/**
 * Installs a ResizeObserver (jsdom has none), until the test takes its globals back.
 *
 * @returns A way to say that what it watches changed size, and its disconnect, to watch.
 */
export const fakeResizeObserver = (): {
  readonly resize: () => void;
  readonly disconnect: Mock<() => void>;
} => {
  const watching: (() => void)[] = [];
  const disconnect = vi.fn<() => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(changed: () => void) {
        watching.push(changed);
      }
      observe(): void {}
      disconnect = disconnect;
    },
  );
  return { resize: () => watching.forEach((changed) => changed()), disconnect };
};
